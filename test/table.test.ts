import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { propsOf } from "../src/vue.ts";

const Chart = m.block("chart", {
  props: { title: m.optional(m.string()) },
  fragments: {
    data: m.pipe(
      m.table({ day: m.text(), note: m.optional(m.richText()) }, { rest: m.number() }),
      m.check((t) => t.rows.length > 0, "Add one row."),
    ),
  },
});
const adapter = comark();
const parse = async (...lines: string[]) =>
  m.safeParse(Chart, (await adapter.read(["::chart", ...lines, "::"].join("\n")))[0]!);

test("free tables keep extra columns under rest, validate headers/cells, round-trip, and describe", async () => {
  const ok = await parse(
    "| Day | Before (ms) | after |",
    "| --- | --: | --: |",
    "| Mon | 3 | 4.5 |",
    "| Tue | | 5 |",
  );
  expect(ok.output).toEqual({
    data: {
      headers: ["Day", "Before (ms)", "after"],
      rows: [
        { day: "Mon", rest: { "Before (ms)": 3, after: 4.5 } },
        { day: "Tue", rest: { after: 5 } },
      ],
    },
  });

  const badCell = await parse("| Day | before |", "| --- | --- |", "| Mon | 3 |", "| Tue | soon |");
  expect(badCell.issues[0]).toMatchObject({
    code: "fragment-invalid",
    path: ["data", 1, "before"],
    received: "soon",
  });
  expect(badCell.output.data?.rows).toHaveLength(1);

  const badHeaders = await parse(
    "| Day | a | a | |",
    "| --- | --- | --- | --- |",
    "| Mon | 1 | 2 | 3 |",
  );
  expect(badHeaders.issues.map((i) => i.path)).toEqual([
    ["data", "headers", 2],
    ["data", "headers", 3],
  ]);
  expect((await parse("| a | b |", "| --- | --- |", "| 1 | 2 |")).issues[0]?.path).toEqual([
    "data",
    "day",
  ]);
  expect((await parse("| Day | a |", "| --- | --- |")).issues[0]?.code).toBe("check");

  const data: m.InferInput<typeof Chart>["data"] = {
    headers: ["Day", "before", "Note", "after"],
    rows: [{ day: "Mon", note: ["Fog"], rest: { before: 3, after: 4 } }],
  };
  const written = m.write(Chart, { title: "Pigeons", data });
  expect(m.safeParse(Chart, (await adapter.read(written))[0]!).output).toEqual({
    title: "Pigeons",
    data,
  });
  expect(m.prompt([Chart])).toContain("any other columns as a number (`data`)");
  expect(propsOf(Chart).data).toEqual({ type: Object, required: true });
  expect(() => m.table({ rest: m.text() }, { rest: m.number() })).toThrow(TypeError);
});

test("a rule on an item gives one issue per bad one", () => {
  const Steps = m.block("data", {
    fragments: { steps: m.list(m.pipe(m.text(), m.maxLength(4))) },
  });
  const item = (value: string): m.Node => ["li", {}, ["p", {}, value]];
  const told = m.safeParse(Steps, {
    name: "data",
    props: {},
    children: [["ul", {}, item("one"), item("three"), item("eleven")]],
  });

  expect(told.issues.map(({ code, path, message }) => [code, path, message])).toEqual([
    [
      "too-long",
      ["steps", 1],
      "data, steps item 2: it has 5 characters and the limit is 4. Remove 1.",
    ],
    [
      "too-long",
      ["steps", 2],
      "data, steps item 3: it has 6 characters and the limit is 4. Remove 2.",
    ],
  ]);
  expect(told.output.steps).toEqual(["one"]);
});

test("parsing ignores rows nested below a table section", () => {
  const result = m.safeParse(Chart, {
    name: "chart",
    props: {},
    children: [
      [
        "table",
        {},
        ["tr", {}, ["th", {}, "day"]],
        ["tbody", {}, ["tr", {}, ["td", {}, "Mon"]], ["div", {}, ["tr", {}, ["td", {}, "Tue"]]]],
      ],
    ],
  });
  expect(result.output.data?.rows).toEqual([{ day: "Mon", rest: {} }]);
});
