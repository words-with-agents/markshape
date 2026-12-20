// A table whose columns the schema does not all name: `table(columns, { rest })`, read through the
// Comark adapter as a chart reads its data.
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";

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
  const dup = await parse("| Day | a | a | |", "| --- | --- | --- | --- |", "| Mon | 1 | 2 | 3 |");
  expect(dup.issues.map(({ path, message }) => [path, message])).toEqual([
    [
      ["data", "headers", 2],
      'chart, data, column 3: the table has two columns named "a". Give each column its own header.',
    ],
    [
      ["data", "headers", 3],
      "chart, data, column 4: the column has no header. Name it in the first row.",
    ],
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
      { day: "Mon", note: ["Fog"], rest: { before: 3, after: 4 } },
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
