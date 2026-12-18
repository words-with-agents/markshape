// The first consumers: the `::diff`, `::chart` and `::screenshot` of comark-ui, whose readers were
// written by hand. Each schema here says what its reader checks, reads a fence from that package's
// docs to the data the reader takes from it, and names two mistakes its authors make.
import { expect, test } from "vite-plus/test";
import { comark, sourceOf } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { paragraph, strong, text } from "./fixtures/trail-card.ts";

const adapter = comark();

async function parse<S extends m.BlockSchema>(
  schema: S,
  ...lines: string[]
): Promise<m.Result<m.InferOutput<S>>> {
  const [block] = await adapter.read(lines.join("\n"));
  return m.safeParse(schema, block ?? { name: schema.name, props: {}, children: [] });
}

const messages = (result: { issues: m.Issue[] }): string[] =>
  result.issues.map((issue) => issue.message);

// comark-diff: a change to one file, as its old lines and its new lines.
const Diff = m.pipe(
  m.block("diff", {
    description:
      "A change to one file: the old lines in the first code block and the new lines in the second, both in the file's language.",
    props: {
      file: m.optional(m.string()),
      line: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1))),
      label: m.optional(m.string()),
    },
    fragments: { before: m.code(), after: m.code() },
  }),
  // No destructuring: `after` is read only when `before` is not a unified diff, so a lone ```diff
  // block is still named.
  m.custom(
    (diff) => diff.before.lang !== "diff" && diff.after.lang !== "diff",
    "A ```diff block is a unified diff, and the block draws the diff itself. Write the old lines in the first block and the new lines in the second, each in the file's language.",
    { id: "unified-diff" },
  ),
  m.custom(
    (diff) => (diff.file ?? diff.before.filename ?? diff.after.filename) !== undefined,
    ({ before }) =>
      `Name the file in the first block, as in \`\`\`${before.lang ?? "ts"} [src/a.ts], or with file="src/a.ts".`,
    { id: "missing-file", path: ["file"] },
  ),
  m.custom(
    ({ before, after }) => before.lang === after.lang,
    ({ before, after }) =>
      `The before block is ${before.lang ?? "plain"} and the after block is ${after.lang ?? "plain"}. Give both the same language.`,
    { id: "language-mismatch", path: ["after"] },
  ),
  m.custom(
    ({ before, after }) => before.value !== after.value,
    "Before and after are the same, so there is no change to show. Edit the after block, or remove the diff.",
    { id: "no-change" },
  ),
);

const diff = [
  '::diff{line=212 label="Suggested change"}',
  "```ts [packages/zoom/src/client.ts]",
  "function close() {",
  "  dialog.close();",
  "  history.back();",
  "}",
  "```",
  "```ts",
  "function close() {",
  "  dialog.close();",
  "  if (opened) history.back();",
  "}",
  "```",
  "::",
];

test("diff: reads the line, the label and both sides of the change", async () => {
  expect(await parse(Diff, ...diff)).toEqual({
    success: true,
    output: {
      line: 212,
      label: "Suggested change",
      before: {
        lang: "ts",
        meta: "[packages/zoom/src/client.ts]",
        filename: "packages/zoom/src/client.ts",
        value: "function close() {\n  dialog.close();\n  history.back();\n}",
      },
      after: {
        lang: "ts",
        value: "function close() {\n  dialog.close();\n  if (opened) history.back();\n}",
      },
    },
    issues: [],
    pending: [],
  });
});

test("diff: names a missing second block, a file nobody named and a change that changes nothing", async () => {
  expect(messages(await parse(Diff, ...diff.slice(0, 7), "::"))).toEqual([
    "diff, after: the code block is missing. Add another code block after the code block.",
  ]);
  expect(
    messages(
      await parse(Diff, "::diff{line=0}", "```ts", "a();", "```", "```ts", "a();", "```", "::"),
    ),
  ).toEqual([
    "diff, line: 0 is below 1. Write 1 or more.",
    'diff, file: Name the file in the first block, as in ```ts [src/a.ts], or with file="src/a.ts".',
    "diff: Before and after are the same, so there is no change to show. Edit the after block, or remove the diff.",
  ]);
  expect(
    messages(await parse(Diff, "::diff", "```ts", "a();", "```", "```js", "a();", "```", "::")),
  ).toEqual([
    'diff, file: Name the file in the first block, as in ```ts [src/a.ts], or with file="src/a.ts".',
    "diff, after: The before block is ts and the after block is js. Give both the same language.",
    "diff: Before and after are the same, so there is no change to show. Edit the after block, or remove the diff.",
  ]);
});

test("diff: checks the blocks beside a prop it does not have, and each issue names its rule", async () => {
  const same = ["```ts [src/a.ts]", "a();", "```", "```ts", "a();", "```"];
  const told = await parse(Diff, '::diff{title="Close"}', ...same, "::");

  expect(told.issues.map((issue) => [issue.code, issue.rule])).toEqual([
    ["prop-unknown", undefined],
    ["custom", "no-change"],
  ]);
  // The reader's own rule code, without reading the sentence.
  expect(told.issues.map((issue) => `comark/diff/${issue.rule ?? issue.code}`)).toEqual([
    "comark/diff/prop-unknown",
    "comark/diff/no-change",
  ]);

  // One block: the missing one is named, and so is what the block that is there gets wrong.
  const lone = await parse(Diff, "::diff{line=0}", "```diff", "-a();", "+b();", "```", "::");
  expect(lone.issues.map((issue) => [issue.code, issue.rule, issue.path])).toEqual([
    ["too-small", undefined, ["line"]],
    ["fragment-missing", undefined, ["after"]],
    ["custom", "unified-diff", []],
  ]);
});

test("diff: leads from a code block to its Comark element, and names the node that does not belong", async () => {
  const { output, issues } = await parse(
    Diff,
    "::diff",
    ...diff.slice(1, -1),
    "",
    "- Guard the back step.",
    "::",
  );

  // The `pre` holds the highlighter's lines, which the renderer draws.
  expect(m.nodesOf(output, "before").map((node) => sourceOf(node)?.[0])).toEqual(["pre"]);
  expect(m.nodesOf(output, "after")).toHaveLength(1);
  expect(m.write(Diff, { ...output, before: output.before!, after: output.after! })).toContain(
    "```ts [packages/zoom/src/client.ts]",
  );
  // The reader's own sentence, with the node in its own words.
  expect(
    issues.map(
      (issue) =>
        `only two code blocks can go inside a diff (found \`${issue.node?.tag ?? issue.node?.type}\`).`,
    ),
  ).toEqual(["only two code blocks can go inside a diff (found `ul`)."]);
  expect(issues[0]?.node).toEqual({ type: "list", tag: "ul" });
});

// comark-charts: a table, the props that say how to draw it, and the annotations that mark a row.
const TYPES = [
  "bar",
  "stacked",
  "line",
  "area",
  "scatter",
  "dumbbell",
  "waterfall",
  "pie",
] as const;
// Commas only as thousands separators, so `1,200` is 1200 and `1,5` is refused.
const NUMBER = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
const Mark = m.block("annotation", {
  props: {
    at: m.string(),
    series: m.optional(m.string()),
    mark: m.optional(m.picklist(["box", "circle", "underline", "highlight"]), "box"),
  },
  fragments: { note: m.pipe(m.rest(), m.minLength(1)) },
});
type Table = { headers: string[]; rows: { rest: Record<string, string> }[] };
const columnsOf = (chart: {
  x?: string;
  y?: string;
  data: Table;
}): { x: string; series: string[] } => {
  const x = chart.x ?? chart.data.headers[0] ?? "";
  const named = chart.y?.split(",").map((part) => part.trim());
  return { x, series: named ?? chart.data.headers.filter((header) => header !== x) };
};
// Every check of a block runs, so one that needs the columns passes when `x` or `y` names none.
const named = (chart: { x?: string; y?: string; data: Table }): boolean => {
  const { x, series } = columnsOf(chart);
  return [x, ...series].every((name) => chart.data.headers.includes(name));
};
const Chart = m.pipe(
  m.block("chart", {
    description:
      "A chart of the table inside it: the x values in one column, numbers in the others.",
    props: {
      type: m.optional(m.picklist(TYPES)),
      x: m.optional(m.string()),
      y: m.optional(m.string()),
      title: m.optional(m.string()),
      description: m.optional(m.string()),
      unit: m.optional(m.string()),
      // `log` alone is the numbers' axis.
      log: m.optional(m.flag(m.picklist(["x", "y", "both"]))),
      better: m.optional(m.picklist(["higher", "lower"])),
      labels: m.optional(m.boolean()),
      horizontal: m.optional(m.boolean()),
    },
    fragments: {
      data: m.pipe(
        m.table({}, { rest: m.text() }),
        m.custom(
          (table) => table.headers.length >= 2,
          "Write at least two columns, the x values first and then the numbers.",
        ),
        m.custom((table) => table.rows.length > 0, "Add one row per point."),
      ),
      marks: m.children(Mark),
    },
  }),
  m.custom(
    (chart) => chart.data.headers.includes(columnsOf(chart).x),
    (chart) =>
      `The table has no column "${chart.x ?? ""}". Write one of ${chart.data.headers.join(", ")}.`,
    { path: ["x"] },
  ),
  m.custom(
    (chart) => columnsOf(chart).series.every((name) => chart.data.headers.includes(name)),
    (chart) =>
      `The table has ${chart.data.headers.join(", ")}. Name its columns, with a comma between two, as in y="before, after".`,
    { path: ["y"] },
  ),
  // `y` says which columns hold numbers, so the rule is the block's: one issue per cell.
  m.custom((chart) => {
    if (!named(chart)) return true;
    return chart.data.rows.flatMap((row, index) =>
      columnsOf(chart)
        .series.filter((name) => !NUMBER.test(row.rest[name] ?? "0"))
        .map((name) => ({
          path: ["data", index, name],
          received: row.rest[name],
          fix: `"${row.rest[name] ?? ""}" is not a number. Write the number alone, such as 1200 or 1,200, and put the unit in the header, as in "${name} (ms)".`,
        })),
    );
  }, "Write a number."),
  // A mark with an issue of its own is still here, so every `at` is checked against the rows.
  m.custom(
    (chart) => {
      if (!named(chart)) return true;
      const { x } = columnsOf(chart);
      return chart.marks.flatMap((mark, index) =>
        chart.data.rows.some((row) => row.rest[x] === mark.at)
          ? []
          : [{ path: ["marks", index, "at"], received: mark.at }],
      );
    },
    (chart) => `Copy \`at\` from the ${columnsOf(chart).x} column of the row it marks.`,
  ),
);

/** What the reader hands the renderer: the x column, the series, and one number per series and row. */
function chartOf(chart: m.InferOutput<typeof Chart>): unknown {
  const { x, series } = columnsOf(chart);
  return {
    title: chart.title,
    x,
    series,
    rows: chart.data.rows.map((row) => ({
      x: row.rest[x],
      values: series.map((name) =>
        row.rest[name] === undefined ? undefined : Number(row.rest[name].replaceAll(",", "")),
      ),
    })),
    marks: chart.marks.map((mark) => ({
      row: chart.data.rows.findIndex((row) => row.rest[x] === mark.at),
      mark: mark.mark,
      note: mark.note,
    })),
  };
}

const chart = [
  '::chart{title="Pigeons on the roof, by weekday" labels}',
  "| weekday | pigeons (average) | crows |",
  "| --- | --: | --: |",
  "| Monday | 3.2 | 1 |",
  "| Thursday | 6.5 | |",
  "| Friday | 1,204 | 2 |",
  "",
  ':::annotation{at="Friday" mark="circle"}',
  "The bakery **closes** early.",
  ":::",
  "::",
];

test("chart: reads the table by its headers, the props and the annotations", async () => {
  const result = await parse(Chart, ...chart);

  expect(result.issues).toEqual([]);
  expect(result.success && result.output.labels).toBe(true);
  expect(result.success && chartOf(result.output)).toEqual({
    title: "Pigeons on the roof, by weekday",
    x: "weekday",
    series: ["pigeons (average)", "crows"],
    rows: [
      { x: "Monday", values: [3.2, 1] },
      { x: "Thursday", values: [6.5, undefined] },
      { x: "Friday", values: [1204, 2] },
    ],
    marks: [
      { row: 2, mark: "circle", note: [paragraph("The bakery ", strong("closes"), " early.")] },
    ],
  });
});

test("chart: names a cell that is not a number, a column that is not there and a mistyped type", async () => {
  const wrong = (from: string, to: string): Promise<m.Result<m.InferOutput<typeof Chart>>> =>
    parse(Chart, ...chart.map((line) => line.replace(from, to)));
  const title = 'chart "Pigeons on the roof, by weekday"';

  expect(messages(await wrong("| 6.5 |", "| 6.5 avg |"))).toEqual([
    `${title}, data row 2, pigeons (average): "6.5 avg" is not a number. Write the number alone, such as 1200 or 1,200, and put the unit in the header, as in "pigeons (average) (ms)".`,
  ]);
  // Two cells and two marks: one issue each, and the mark with a stray prop is still checked.
  const many = await parse(
    Chart,
    ...chart
      .map((line) => line.replace("| 3.2 |", "| n/a |").replace("| 6.5 |", "| 6.5 avg |"))
      .slice(0, -1),
    ':::annotation{at="Sunday" colour="red"}',
    "Closed.",
    ":::",
    ':::annotation{at="Someday" log}',
    "Never.",
    ":::",
    "::",
  );
  expect(many.issues.map(({ code, path, received }) => [code, path, received])).toEqual([
    ["prop-unknown", ["marks", 1, "colour"], undefined],
    ["prop-unknown", ["marks", 2, "log"], undefined],
    ["custom", ["data", 0, "pigeons (average)"], "n/a"],
    ["custom", ["data", 1, "pigeons (average)"], "6.5 avg"],
    ["custom", ["marks", 1, "at"], "Sunday"],
    ["custom", ["marks", 2, "at"], "Someday"],
  ]);
  expect(many.output.marks).toHaveLength(3);
  expect(
    (await parse(Chart, ...chart.map((line) => line.replace("labels", 'log="both"')))).output.log,
  ).toBe("both");
  expect(
    (await parse(Chart, ...chart.map((line) => line.replace("labels", "log")))).output.log,
  ).toBe(true);
  expect(messages(await wrong("labels}", 'x="day" typ="line"}'))).toEqual([
    `${title}, typ: the block has no such prop. Did you mean \`type\`?`,
    `${title}, x: The table has no column "day". Write one of weekday, pigeons (average), crows.`,
  ]);
  expect(messages(await wrong("labels}", 'x="day" type="lines"}'))).toEqual([
    `${title}, type: "lines" is not an option. Did you mean "line"?`,
    `${title}, x: The table has no column "day". Write one of weekday, pigeons (average), crows.`,
  ]);
  expect(messages(await wrong("labels}", 'x="day"}'))).toEqual([
    `${title}, x: The table has no column "day". Write one of weekday, pigeons (average), crows.`,
  ]);
  expect(messages(await wrong('at="Friday"', 'at="Sunday"'))).toEqual([
    `${title}, annotation 1, at: Copy \`at\` from the weekday column of the row it marks.`,
  ]);
  expect(messages(await parse(Chart, "::chart", "Pigeons like Fridays.", "::"))).toEqual([
    "chart, data: the table is missing. Add a table.",
    'chart: the paragraph "Pigeons like Fridays." fits no fragment. Remove it.',
  ]);
});

// comark-annotate: a screenshot, the marks on it and the note of each, alone or in a before and after.
const percent = (range: "from 0 to 100" | "above 0 and up to 100") =>
  m.pipe(
    m.number(),
    m.custom(
      (value) => value <= 100 && (range === "from 0 to 100" ? value >= 0 : value > 0),
      `Write a percentage of the image, a number without % ${range}.`,
    ),
  );
const COLOR = /^(?:red|amber|green|blue|violet|gray|#(?:[\da-f]{3}|[\da-f]{6}))$/i;
const color = m.optional(
  m.pipe(
    m.string(),
    m.pattern(
      COLOR,
      "Write red, amber, green, blue, violet or gray, or a hex color such as #e5484d.",
    ),
  ),
);
const Annotation = m.pipe(
  m.block("annotation", {
    description: "A mark on the screenshot and the note that explains it.",
    props: {
      x: percent("from 0 to 100"),
      y: percent("from 0 to 100"),
      w: percent("above 0 and up to 100"),
      h: percent("above 0 and up to 100"),
      mark: m.optional(
        m.picklist([
          "none",
          "box",
          "circle",
          "underline",
          "line",
          "highlight",
          "bracket",
          "cross",
          "check",
        ]),
        "box",
      ),
      color,
      side: m.optional(m.picklist(["left", "right", "top", "bottom"])),
      at: m.optional(percent("from 0 to 100")),
    },
    fragments: { note: m.pipe(m.rest(), m.minLength(1)) },
  }),
  m.custom(
    (box) => box.x + box.w <= 100.5 && box.y + box.h <= 100.5,
    "The box runs past the image edge. Keep x + w and y + h within 100.",
  ),
  m.custom(
    (box) => box.mark !== "none" || box.side !== undefined,
    'mark="none" draws nothing. Add a side, as in side="top", or write a mark such as box.',
    { path: ["mark"] },
  ),
);
const Screenshot = m.block("screenshot", {
  description: "A screenshot with numbered marks and a note for each.",
  props: {
    src: m.pipe(m.string(), m.url()),
    alt: m.string(),
    title: m.optional(m.string()),
    href: m.optional(
      m.pipe(
        m.string(),
        m.pattern(/^https?:\/\/[^/]/, "Link the page you captured, with http:// or https://."),
      ),
    ),
    viewport: m.optional(
      m.pipe(
        m.string(),
        m.pattern(/^\d+\s*[x×]\s*\d+$/i, "Write the capture size in pixels, as in 1440x900."),
      ),
    ),
    ink: color,
  },
  fragments: { annotations: m.children(Annotation), caption: m.rest() },
});
const Compare = m.block("compare", {
  description: "Two screenshots of one screen, before and after.",
  props: {
    title: m.optional(m.string()),
    mode: m.optional(m.picklist(["columns", "slider"]), "columns"),
    ink: color,
  },
  fragments: { shots: m.pipe(m.children(Screenshot), m.minLength(2), m.maxLength(2)) },
});

const compare = [
  "::compare",
  ':::screenshot{src="/before.png" alt="Filter toolbar wrapping onto a second row" viewport="640x250"}',
  '::::annotation{x=4.5 y=28.7 w=90.9 h=44.4 color="red"}',
  "Moon phase and vibes don't fit, so the toolbar wraps and pushes the table down.",
  "::::",
  "",
  '::::annotation{x=22.4 y=50.4 w=13.3 h=20.6 mark="none" side="top"}',
  "**Apply** sits 6px lower than the chips.",
  "::::",
  ":::",
  "",
  ':::screenshot{#after src="/after.png" alt="Filter toolbar on one row" viewport="640x250"}',
  '::::annotation{x=82.5 y=33.1 w=10.9 h=16 mark="check" color="green"}',
  "**Apply** lines up with the chips.",
  "::::",
  "",
  "The toolbar after the fix.",
  ":::",
  "::",
];

test("annotate: reads a compare, its two screenshots and the marks of each", async () => {
  const note = (...children: (m.Node | string)[]): m.Node[] => [paragraph(...children)];

  expect(await parse(Compare, ...compare)).toEqual({
    success: true,
    output: {
      mode: "columns",
      shots: [
        {
          src: "/before.png",
          alt: "Filter toolbar wrapping onto a second row",
          viewport: "640x250",
          annotations: [
            {
              x: 4.5,
              y: 28.7,
              w: 90.9,
              h: 44.4,
              mark: "box",
              color: "red",
              note: note(
                "Moon phase and vibes don't fit, so the toolbar wraps and pushes the table down.",
              ),
            },
            {
              x: 22.4,
              y: 50.4,
              w: 13.3,
              h: 20.6,
              mark: "none",
              side: "top",
              note: note(strong("Apply"), text(" sits 6px lower than the chips.")),
            },
          ],
          caption: [],
        },
        {
          src: "/after.png",
          alt: "Filter toolbar on one row",
          viewport: "640x250",
          annotations: [
            {
              x: 82.5,
              y: 33.1,
              w: 10.9,
              h: 16,
              mark: "check",
              color: "green",
              note: note(strong("Apply"), text(" lines up with the chips.")),
            },
          ],
          caption: note("The toolbar after the fix."),
        },
      ],
    },
    issues: [],
    pending: [],
  });
});

test("annotate: names a percent sign, a mistyped mark, a box off the image and a lone screenshot", async () => {
  const wrong = (from: string, to: string): Promise<m.Result<m.InferOutput<typeof Compare>>> =>
    parse(Compare, ...compare.map((line) => line.replace(from, to)));

  expect(messages(await wrong("x=4.5", 'x="4.5%"'))).toEqual([
    'compare, screenshot 1, annotation 1, x: "4.5%" is not a number. Write a number such as 8.',
  ]);
  expect(messages(await wrong('mark="check"', 'mark="chek" colour="green"'))).toEqual([
    'compare, screenshot 2, annotation 1, mark: "chek" is not an option. Did you mean "check"?',
    "compare, screenshot 2, annotation 1, colour: the block has no such prop. Did you mean `color`?",
  ]);
  expect(messages(await wrong("w=90.9", "w=99"))).toEqual([
    "compare, screenshot 1, annotation 1: The box runs past the image edge. Keep x + w and y + h within 100.",
  ]);
  expect(messages(await wrong(' side="top"', ""))).toEqual([
    'compare, screenshot 1, annotation 2, mark: mark="none" draws nothing. Add a side, as in side="top", or write a mark such as box.',
  ]);
  expect(messages(await wrong(' alt="Filter toolbar on one row"', ""))).toEqual([
    "compare, screenshot 2, alt: the prop is missing. Add it to the block.",
  ]);
  expect(messages(await parse(Compare, ...compare.slice(0, 10), "::"))).toEqual([
    "compare, shots: it has 1 item and needs at least 2. Add 1 more.",
  ]);
  expect(
    messages(
      await parse(
        Screenshot,
        '::screenshot{src="/a.png" alt="A" viewport="wide"}',
        ":::annotation{x=1 y=1 w=5 h=5}",
        ":::",
        "::",
      ),
    ),
  ).toEqual([
    'screenshot, viewport: "wide" does not match. Write the capture size in pixels, as in 1440x900.',
    "screenshot, annotation 1, note: it has 0 items and needs at least 1. Add 1 more.",
  ]);
});

test("the three schemas write the instructions their packages keep by hand", () => {
  expect(m.library([Diff, Chart, Compare]).prompt({ only: ["diff"] })).toBe(
    [
      "### `::diff`",
      "A change to one file: the old lines in the first code block and the new lines in the second, both in the file's language.",
      "Props: `file` (optional text), `line` (optional whole number of at least 1), `label` (optional text).",
      "Fragments: code block (`before`), code block (`after`).",
    ].join("\n"),
  );
});
