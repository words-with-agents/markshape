// A table whose columns the schema does not all name: `table(columns, { rest })`, read through the
// Comark adapter as a chart reads its data.
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { propsOf } from "../src/vue.ts";

const Chart = m.block("chart", {
  props: { title: m.optional(m.string()) },
  fragments: {
    data: m.pipe(
      m.table({ day: m.text(), note: m.optional(m.richText()) }, { rest: m.number() }),
      m.check((table) => table.rows.length > 0, "Add one row per point."),
    ),
  },
});
const adapter = comark();

async function parse(...lines: string[]): Promise<m.Result<m.InferOutput<typeof Chart>>> {
  const [block] = await adapter.read(["::chart", ...lines, "::"].join("\n"));
  return m.safeParse(Chart, block ?? { name: "chart", props: {}, children: [] });
}

const messages = (result: { issues: m.Issue[] }): string[] =>
  result.issues.map((issue) => issue.message);

test("keeps the columns no key names under `rest`, by the header as written", async () => {
  const result = await parse(
    "| Day | Before (ms) | after |",
    "| --- | --: | --: |",
    "| Mon | 3 | 4.5 |",
    "| Tue | | 5 |",
  );

  expect(result).toEqual({
    success: true,
    output: {
      data: {
        headers: ["Day", "Before (ms)", "after"],
        rows: [
          { day: "Mon", rest: { "Before (ms)": 3, after: 4.5 } },
          // An empty cell is a value left out.
          { day: "Tue", rest: { after: 5 } },
        ],
      },
    },
    issues: [],
    pending: [],
  });
});

test("names the row and the column of a cell its part refuses, and keeps the other rows", async () => {
  const result = await parse("| Day | before |", "| --- | --- |", "| Mon | 3 |", "| Tue | soon |");

  expect(result.issues).toEqual([
    {
      code: "fragment-invalid",
      message: 'chart, data row 2, before: "soon" is not a number. Write a number such as 8.',
      path: ["data", 1, "before"],
      block: "chart",
      where: "data row 2, before",
      problem: '"soon" is not a number.',
      fix: "Write a number such as 8.",
      received: "soon",
    },
  ]);
  expect(result.output).toEqual({
    data: { headers: ["Day", "before"], rows: [{ day: "Mon", rest: { before: 3 } }] },
  });
});

test("asks for one header per free column, since a row keeps them by header", async () => {
  expect(
    messages(await parse("| Day | a | a | |", "| --- | --- | --- | --- |", "| Mon | 1 | 2 | 3 |")),
  ).toEqual([
    'chart, data, column 3: the table has two columns named "a". Give each column its own header.',
    "chart, data, column 4: the column has no header. Name it in the first row.",
  ]);
  expect(messages(await parse("| a | b |", "| --- | --- |", "| 1 | 2 |"))).toEqual([
    'chart, data, column day: the table has no "day" column. Add a column with that header.',
  ]);
  expect(messages(await parse("| Day | a |", "| --- | --- |"))).toEqual([
    "chart, data: Add one row per point.",
  ]);
});

test("writes the columns in the order of `headers` and reads the same data back", async () => {
  const data: m.InferInput<typeof Chart>["data"] = {
    headers: ["Day", "before", "Note", "after"],
    rows: [
      { day: "Mon", note: [{ type: "text", value: "Fog" }], rest: { before: 3, after: 4 } },
      { day: "Tue", rest: { after: 5 } },
    ],
  };
  const written = m.write(Chart, { title: "Pigeons", data });

  expect(written).toBe(
    [
      '::chart{title="Pigeons"}',
      "| Day | before | Note | after |",
      "| --- | --- | --- | --- |",
      "| Mon | 3 | Fog | 4 |",
      "| Tue |  |  | 5 |",
      "::",
    ].join("\n"),
  );
  const [block] = await adapter.read(written);
  expect(m.safeParse(Chart, block!).output).toEqual({ title: "Pigeons", data });
});

test("describes the free columns, and gives Vue an object", () => {
  expect(m.prompt([Chart])).toBe(
    [
      "### `::chart`",
      "Props: `title` (optional text).",
      "Fragments: table with the columns `day`, `note` and any other columns as a number (`data`).",
      "```md",
      "::chart",
      "| day | note |",
      "| --- | --- |",
      "| Day | Note |",
      "::",
      "```",
    ].join("\n"),
  );
  expect(
    m.prompt([m.block("grid", { fragments: { cells: m.table({}, { rest: m.text() }) } })]),
  ).toBe(
    "### `::grid`\nFragments: table with any columns (`cells`).\n```md\n::grid\n| Column |\n| --- |\n| Text |\n::\n```",
  );
  expect(propsOf(Chart).data).toEqual({ type: Object, required: true });
  expect(() => m.table({ rest: m.text() }, { rest: m.number() })).toThrow(
    'A table with free columns keeps them under "rest". Rename the column "rest".',
  );
});

test("a rule on a cell or an item gives one issue per bad one, with its row and column", () => {
  const cell = (value: string): m.Node => ({ type: "cell", children: [{ type: "text", value }] });
  const row = (...cells: string[]): m.Node => ({ type: "row", children: cells.map(cell) });
  const Data = m.block("data", {
    fragments: {
      data: m.table({ day: m.text() }, { rest: m.number() }),
      steps: m.list(m.pipe(m.text(), m.maxLength(4))),
    },
  });
  const item = (value: string): m.Node => ({ type: "item", children: [{ type: "text", value }] });
  const steps: m.Node = {
    type: "list",
    attrs: { ordered: false },
    children: [item("one"), item("three"), item("eleven")],
  };
  const table = (...rows: m.Node[]): m.Node => ({ type: "table", children: rows });
  const read = (...children: m.Node[]): m.Result<m.InferOutput<typeof Data>> =>
    m.safeParse(Data, { name: "data", props: {}, children });

  const told = read(
    table(
      row("day", "a", "b"),
      row("Mon", "1", "x"),
      row("Tue", "0x10", "2"),
      row("Wed", "3", "4"),
    ),
    steps,
  );
  expect(told.issues.map(({ code, path, message }) => [code, path, message])).toEqual([
    [
      "fragment-invalid",
      ["data", 0, "b"],
      'data, data row 1, b: "x" is not a number. Write a number such as 8.',
    ],
    [
      "fragment-invalid",
      ["data", 1, "a"],
      'data, data row 2, a: "0x10" is not a number. Write a number such as 8.',
    ],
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
  expect(told.output.data?.rows).toEqual([{ day: "Wed", rest: { a: 3, b: 4 } }]);

  expect(
    read(table(row("day", "a", "a", ""), row("Mon", "1", "2", "3")), steps).issues.map(
      ({ path }) => path,
    ),
  ).toEqual([
    ["data", "headers", 2],
    ["data", "headers", 3],
    ["steps", 1],
    ["steps", 2],
  ]);
});
