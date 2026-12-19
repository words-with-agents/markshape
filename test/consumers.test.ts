// The first consumers: the `::diff`, `::chart` and `::screenshot` of comark-ui, whose readers were
// written by hand. Each schema here says what its reader checks, reads a fence from that package's
// docs to the data the reader takes from it, and names two mistakes its authors make.
import { expect, test } from "vite-plus/test";
import { createMarkdownParser } from "comark";
import { comark, sourceOf, sourcesOf, type ComarkNode } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { paragraph, strong, text } from "./fixtures/trail-card.ts";

const adapter = comark();

async function parse<S extends m.BlockSchema>(
  schema: S,
  ...lines: string[]
): Promise<m.Result<m.InferOutput<S>, m.InferFailed<S>>> {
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
  m.check(
    (diff) => diff.before.lang !== "diff" && diff.after.lang !== "diff",
    "A ```diff block is a unified diff, and the block draws the diff itself. Write the old lines in the first block and the new lines in the second, each in the file's language.",
    { id: "unified-diff" },
  ),
  m.check(
    (diff) => (diff.file ?? diff.before.filename ?? diff.after.filename) !== undefined,
    ({ before }) =>
      `Name the file in the first block, as in \`\`\`${before.lang ?? "ts"} [src/a.ts], or with file="src/a.ts".`,
    { id: "missing-file", path: ["file"] },
  ),
  m.check(
    ({ before, after }) => before.lang === after.lang,
    ({ before, after }) =>
      `The before block is ${before.lang ?? "plain"} and the after block is ${after.lang ?? "plain"}. Give both the same language.`,
    { id: "language-mismatch", path: ["after"] },
  ),
  m.check(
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
    ["check", "no-change"],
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
    ["check", "unified-diff", []],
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
  fragments: { note: m.pipe(m.richText(), m.minLength(1)) },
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
const data = m.pipe(
  m.table({}, { rest: m.text() }),
  m.check(
    (table) => table.headers.length >= 2,
    "Write at least two columns, the x values first and then the numbers.",
  ),
  m.check((table) => table.rows.length > 0, "Add one row per point."),
);
const isObject = (source: string): boolean => {
  try {
    const value: unknown = JSON.parse(source);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
};
// One block, two shapes: a `vega-lite` code block makes it the chart its spec draws, which takes a
// title and no annotation. Each shape has its own checks, so none asks which chart it reads.
const Chart = m.block(
  "chart",
  m.variant("spec", [
    m.pipe(
      {
        description:
          "A chart drawn from a Vega-Lite spec: a table, then the spec in a `vega-lite` code block.",
        props: { title: m.optional(m.string()), description: m.optional(m.string()) },
        fragments: { data, spec: m.code({ lang: "vega-lite" }) },
      },
      m.check(
        ({ spec }) => isObject(spec.value),
        'Write the spec as one JSON object, such as {"mark": "bar"}, or remove the block to let the chart choose.',
        { id: "invalid-spec-json", path: ["spec"] },
      ),
    ),
    m.pipe(
      {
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
        fragments: { data, marks: m.array(Mark) },
      },
      m.check(
        (chart) => chart.data.headers.includes(columnsOf(chart).x),
        (chart) =>
          `The table has no column "${chart.x ?? ""}". Write one of ${chart.data.headers.join(", ")}.`,
        { path: ["x"] },
      ),
      m.check(
        (chart) => columnsOf(chart).series.every((name) => chart.data.headers.includes(name)),
        (chart) =>
          `The table has ${chart.data.headers.join(", ")}. Name its columns, with a comma between two, as in y="before, after".`,
        { path: ["y"] },
      ),
      // `y` says which columns hold numbers, so the rule is the block's: one issue per cell.
      m.check((chart) => {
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
      m.check(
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
    ),
  ]),
);
type Drawn = Exclude<m.InferOutput<typeof Chart>, { spec: unknown }>;
/** The keys of the chart the package lays out, when that is the shape that was read. */
const drawn = (output: Partial<m.InferOutput<typeof Chart>>): Partial<Drawn> =>
  "marks" in output ? output : {};

/** What the reader hands the renderer: the x column, the series, and one number per series and row. */
function chartOf(chart: Drawn): unknown {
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
  expect(drawn(result.output).labels).toBe(true);
  expect(result.success && "marks" in result.output && chartOf(result.output)).toEqual({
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
    ["check", ["data", 0, "pigeons (average)"], "n/a"],
    ["check", ["data", 1, "pigeons (average)"], "6.5 avg"],
    ["check", ["marks", 1, "at"], "Sunday"],
    ["check", ["marks", 2, "at"], "Someday"],
  ]);
  expect(drawn(many.output).marks).toHaveLength(3);
  expect(
    drawn((await parse(Chart, ...chart.map((line) => line.replace("labels", 'log="both"')))).output)
      .log,
  ).toBe("both");
  expect(
    drawn((await parse(Chart, ...chart.map((line) => line.replace("labels", "log")))).output).log,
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

test("chart: `y` says which columns hold numbers, so a cell is checked by the prop", async () => {
  const words = chart.map((line) => line.replace("| 3.2 | 1 |", "| a few | 1 |"));

  expect(messages(await parse(Chart, ...words))).toHaveLength(1);
  // The same table with `y="crows"`: the pigeons are a label now, and no cell is refused.
  const crows = await parse(Chart, ...words.map((line) => line.replace("labels", 'y="crows"')));
  expect(crows.issues).toEqual([]);
  expect(crows.success && "marks" in crows.output && chartOf(crows.output)).toMatchObject({
    series: ["crows"],
    rows: [{ values: [1] }, { values: [undefined] }, { values: [2] }],
  });
});

test("chart: a `vega-lite` code block is the other shape, with its own props and its own check", async () => {
  // The spec draws the table, so a cell the other shape would refuse as a number is fine here.
  const table = chart.slice(1, 6).map((line) => line.replace("| 3.2 |", "| a few |"));
  const spec = (
    json: string,
    props = 'title="Pigeons"',
    ...more: string[]
  ): Promise<m.Result<m.InferOutput<typeof Chart>>> =>
    parse(Chart, `::chart{${props}}`, ...table, "", "```vega-lite", json, "```", ...more, "::");

  const read = await spec('{"mark": "bar"}');
  expect(read.issues).toEqual([]);
  expect(read.output).toMatchObject({
    title: "Pigeons",
    data: { headers: ["weekday", "pigeons (average)", "crows"] },
    spec: { lang: "vega-lite", value: '{"mark": "bar"}' },
  });
  expect((await spec("[1, 2]")).issues.map(({ rule, path }) => [rule, path])).toEqual([
    ["invalid-spec-json", ["spec"]],
  ]);
  // The props and the annotations of the chart the package lays out are not this shape's.
  expect(
    (
      await spec('{"mark": "bar"}', 'type="bar"', "", ':::annotation{at="Friday"}', "Busy.", ":::")
    ).issues.map(({ code, path, node }) => [code, path, node?.tag]),
  ).toEqual([
    ["prop-unknown", ["type"], undefined],
    ["content-unexpected", [], "annotation"],
  ]);
});

// comark-annotate: a screenshot, the marks on it and the note of each, alone or in a before and after.
// `number()` reads decimal digits alone, so `4.5%`, `1e2` and `0x10` are refused as written.
const percent = m.pipe(m.number(), m.minValue(0), m.maxValue(100));
const size = m.pipe(
  m.number(),
  m.check((value) => value > 0, "Write a width or a height above 0."),
  m.maxValue(100),
);
const COLOR = /^(?:red|amber|green|blue|violet|gray|#(?:[\da-f]{3}|[\da-f]{6}))$/i;
const color = m.optional(
  m.pipe(
    m.string(),
    m.regex(
      COLOR,
      "Write red, amber, green, blue, violet or gray, or a hex color such as #e5484d.",
    ),
  ),
);
const Annotation = m.pipe(
  m.block("annotation", {
    description: "A mark on the screenshot and the note that explains it.",
    props: {
      x: percent,
      y: percent,
      w: size,
      h: size,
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
      at: m.optional(percent),
    },
    fragments: { note: m.pipe(m.richText(), m.minLength(1)) },
  }),
  m.check(
    (box) => box.x + box.w <= 100.5 && box.y + box.h <= 100.5,
    "The box runs past the image edge. Keep x + w and y + h within 100.",
  ),
  m.check(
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
        m.regex(/^https?:\/\/[^/]/, "Link the page you captured, with http:// or https://."),
      ),
    ),
    viewport: m.optional(
      m.pipe(
        m.string(),
        m.regex(/^\d+\s*[x×]\s*\d+$/i, "Write the capture size in pixels, as in 1440x900."),
      ),
    ),
    ink: color,
  },
  fragments: { annotations: m.array(Annotation), caption: m.richText() },
});
// A screenshot with an issue of its own is still in `shots`, so the pair is compared as written.
const Compare = m.pipe(
  m.block("compare", {
    description: "Two screenshots of one screen, before and after.",
    props: {
      title: m.optional(m.string()),
      mode: m.optional(m.picklist(["columns", "slider"]), "columns"),
      ink: color,
    },
    fragments: { shots: m.pipe(m.array(Screenshot), m.minLength(2), m.maxLength(2)) },
  }),
  m.check(
    ({ shots: [before, after] }) => before?.src !== after?.src,
    "Both screenshots show the same image, so there is no change to see. Point the second one at the new capture.",
    { id: "compare-same-image", path: ["shots", 1, "src"] },
  ),
  m.check(
    ({ shots: [before, after] }) =>
      before?.viewport?.replaceAll(" ", "") === after?.viewport?.replaceAll(" ", ""),
    ({ shots: [before, after] }) =>
      `The first was captured at ${before?.viewport ?? "no size"} and the second at ${after?.viewport ?? "no size"}. Capture both at the same size.`,
    { id: "compare-viewport-mismatch", path: ["shots", 1, "viewport"] },
  ),
);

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
  const wrong = (from: string, to: string): ReturnType<typeof parse<typeof Compare>> =>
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

test("annotate: refuses a number that is not written as one, and keeps the rest of the mark", async () => {
  const wrong = (from: string, to: string): ReturnType<typeof parse<typeof Compare>> =>
    parse(Compare, ...compare.map((line) => line.replace(from, to)));

  expect(messages(await wrong("x=4.5", "x=1e2"))).toEqual([
    'compare, screenshot 1, annotation 1, x: "1e2" is not a number. Write a number such as 8.',
  ]);
  const flat = await wrong("w=90.9", "w=0");
  expect(messages(flat)).toEqual([
    "compare, screenshot 1, annotation 1, w: Write a width or a height above 0.",
  ]);
  // The check returns only true or false, and the issue still says what it was given.
  expect(flat.issues[0]?.received).toBe(0);
  const far = await wrong("x=4.5", "x=104.5");
  expect(messages(far)).toEqual([
    "compare, screenshot 1, annotation 1, x: 104.5 is above 100. Write 100 or less.",
  ]);
  // One read: the mark is still under its screenshot with every key that is sound, note included.
  // The type says the same: the mark is kept without the `x` that was refused.
  const [mark] = far.output.shots?.[0]?.annotations ?? [];
  expect(mark).toMatchObject({ y: 28.7, w: 90.9, color: "red" });
  expect(mark?.x).toBeUndefined();
  expect(mark?.note).toHaveLength(1);
  expect(far.output.shots?.[0]?.annotations).toHaveLength(2);
});

// The reader of `::compare` told its two mistakes apart by rule, from one pass over the pair.
const Pair = m.pipe(
  m.block("compare", {
    fragments: { shots: m.pipe(m.array(Screenshot), m.minLength(2), m.maxLength(2)) },
  }),
  m.check(
    ({ shots: [before, after] }) => [
      ...(before?.viewport === after?.viewport
        ? []
        : [{ id: "compare-viewport-mismatch", path: ["shots", 1, "viewport"] }]),
      ...(before?.src === after?.src ? [{ path: ["shots", 1, "src"] }] : []),
    ],
    "Capture the same screen twice, at one size.",
    { id: "compare-same-image" },
  ),
);

test("annotate: one check names a rule per mistake, in the order it found them", async () => {
  const told = await parse(
    Pair,
    ...compare.map((line) =>
      line
        .replace('src="/after.png"', 'src="/before.png"')
        .replace('one row" viewport="640x250"', 'one row" viewport="1280x500"'),
    ),
  );

  expect(told.issues.map(({ rule, path }) => [rule, path])).toEqual([
    ["compare-viewport-mismatch", ["shots", 1, "viewport"]],
    ["compare-same-image", ["shots", 1, "src"]],
  ]);
});

test("annotate: a note is the children Comark holds, and an unsafe bound link is an issue", async () => {
  // A renderer holds the tree of Comark's own parser, where a lone line has no paragraph.
  const [node] = (
    await createMarkdownParser()(
      [
        '::screenshot{src="/after.png" alt="Filter toolbar on one row"}',
        ':::annotation{x=82.5 y=33.1 w=10.9 h=16 mark="check"}',
        "**Apply** lines up with the chips.",
        ":::",
        "::",
      ].join("\n"),
    )
  ).nodes;
  const read = m.safeParse(Screenshot, adapter.from(node as ComarkNode));
  const [mark] = read.output.annotations ?? [];

  expect(read.issues).toEqual([]);
  expect(sourcesOf(mark?.note ?? [])).toEqual([
    ["strong", {}, "Apply"],
    " lines up with the chips.",
  ]);

  const linked = await parse(
    Screenshot,
    `::screenshot{src="/after.png" alt="A" href="https://safe.example" :href='"javascript:alert(1)"'}`,
    "::",
  );
  expect(linked.output.href).toBe("https://safe.example");
  expect(linked.issues.map(({ code, path, received }) => [code, path, received])).toEqual([
    ["prop-unsafe", ["href"], "javascript:alert(1)"],
  ]);
});

test("annotate: compares the pair beside an issue inside one of the two", async () => {
  const told = await parse(
    Compare,
    ...compare.map((line) =>
      line
        .replace('src="/after.png"', 'src="/before.png"')
        .replace("x=82.5", "x=182.5")
        .replace(
          'alt="Filter toolbar on one row" viewport="640x250"',
          'alt="Filter toolbar on one row" viewport="1280x500"',
        ),
    ),
  );

  expect(told.issues.map(({ code, rule, path }) => [code, rule, path])).toEqual([
    ["too-large", undefined, ["shots", 1, "annotations", 0, "x"]],
    ["check", "compare-same-image", ["shots", 1, "src"]],
    ["check", "compare-viewport-mismatch", ["shots", 1, "viewport"]],
  ]);
  expect(told.issues[2]?.message).toBe(
    "compare, screenshot 2, viewport: The first was captured at 640x250 and the second at 1280x500. Capture both at the same size.",
  );
});

// What the two ports still wrote by hand beside their schemas, each said in the schema here.
const unsigned = m.check<number>(
  (_, { raw }) => !raw?.trim().startsWith("+"),
  "Write the number without a plus sign.",
  { id: "number-format" },
);
const Pin = m.block("annotation", {
  props: { x: m.pipe(m.number(), unsigned), y: m.pipe(m.number(), unsigned) },
  fragments: { note: m.pipe(m.richText({ blocks: [] }), m.minLength(1)) },
});
const Shot = m.block("screenshot", {
  props: {
    src: m.pipe(m.string(), m.url(), m.missing('Name the image, as in src="/shot.png".')),
    alt: m.string(),
    href: m.optional(m.string()),
    // comark-blocks: `":author": { format: "reference" }`.
    author: m.optional(m.bound(m.string())),
    log: m.optional(m.flag(m.picklist(["x", "y"]))),
  },
  fragments: {
    annotations: m.array(Pin),
    title: m.optional(m.heading(m.text(), { depth: 2 })),
    credit: m.optional(m.heading(m.text(), { depth: 2 })),
    sample: m.optional(m.code()),
    caption: m.richText({ blocks: ["badge"] }),
  },
});
const Recipe = m.block("recipe", {
  fragments: {
    title: m.heading(),
    command: m.pipe(
      m.code({ lang: "sh" }),
      m.missing("Show the command to run in a ```sh block.", { id: "recipe-command" }),
    ),
  },
});

test("ports: the schema alone refuses what the hand-written readers refused", async () => {
  const shot = [
    "---",
    "author: Ada",
    "---",
    "",
    '::screenshot{src="/shot.png" alt="The toolbar" :author="frontmatter.author" log="false"}',
    ":::annotation{x=4.5 y=28.7}",
    "The toolbar wraps.",
    ":::",
    "## The toolbar",
    "## Captured on a phone",
    "A caption.",
    ":::badge",
    "New",
    ":::",
    "::",
  ];
  const good = await parse(Shot, ...shot);
  expect(good.success).toBe(true);
  // The second `##` is the second fragment of its kind, and a flag written off is off.
  expect(good.output).toMatchObject({
    author: "Ada",
    log: false,
    title: "The toolbar",
    credit: "Captured on a phone",
  });
  expect(good.output.caption).toHaveLength(2);

  const wrong = await parse(
    Shot,
    ...shot.map((line) =>
      line
        .replace('src="/shot.png" alt="The toolbar"', 'href="javascript:alert(1)" colour="red"')
        .replace(':author="frontmatter.author"', 'author="Ada"')
        .replace("x=4.5", "x=+4.5")
        .replace(":::badge", ":::tabs")
        .replace("The toolbar wraps.", "::::badge\nNew\n::::"),
    ),
  );
  expect(wrong.issues.map(({ code, rule, message }) => [code, rule, message])).toEqual([
    [
      "prop-unsafe",
      undefined,
      'screenshot "The toolbar", href: `href` is "javascript:alert(1)", which Comark leaves out as unsafe. Write an http or https URL, or a path.',
    ],
    [
      "prop-unknown",
      undefined,
      'screenshot "The toolbar", colour: the block has no such prop. Remove it, or use one of src, alt, href, author, log.',
    ],
    [
      "prop-literal",
      undefined,
      'screenshot "The toolbar", author: "Ada" is written as a value, and the prop takes a binding. Write :author="…" with a path into the data, such as frontmatter.author.',
    ],
    [
      "prop-missing",
      undefined,
      'screenshot "The toolbar", src: the prop is missing. Name the image, as in src="/shot.png".',
    ],
    [
      "prop-missing",
      undefined,
      'screenshot "The toolbar", alt: the prop is missing. Add it to the block.',
    ],
    [
      "check",
      "number-format",
      'screenshot "The toolbar", annotation 1, x: Write the number without a plus sign.',
    ],
    [
      "block-unknown",
      undefined,
      'screenshot "The toolbar", annotation 1, note: the badge block is not one this block takes. Remove it: this block takes no nested block.',
    ],
    [
      "too-short",
      undefined,
      'screenshot "The toolbar", annotation 1, note: it has 0 items and needs at least 1. Add 1 more.',
    ],
    [
      "block-unknown",
      undefined,
      'screenshot "The toolbar", caption: the tabs block is not one this block takes. Remove it, or use one of the blocks annotation, badge.',
    ],
  ]);
  const unknown = wrong.issues.at(-1);
  expect(unknown).toMatchObject({ received: "tabs", node: { type: "block", tag: "tabs" } });
  expect(wrong.output.caption).toHaveLength(1);

  const recipe = await parse(Recipe, "::recipe", "## Deploy", "::");
  expect(recipe.issues).toMatchObject([
    {
      code: "fragment-missing",
      rule: "recipe-command",
      fix: "Show the command to run in a ```sh block.",
      message:
        'recipe "Deploy", command: the code block is missing. Show the command to run in a ```sh block.',
    },
  ]);
});

test("the three schemas write the instructions their packages keep by hand", () => {
  expect(m.prompt([Diff, Chart, Compare], { only: ["diff"] })).toBe(
    [
      "### `::diff`",
      "A change to one file: the old lines in the first code block and the new lines in the second, both in the file's language.",
      "Props: `file` (optional text), `line` (optional whole number of at least 1), `label` (optional text).",
      "Fragments, in this order: code block (`before`), code block (`after`).",
      "````md",
      "::diff",
      "```",
      "code",
      "```",
      "",
      "```",
      "code",
      "```",
      "::",
      "````",
    ].join("\n"),
  );
});
