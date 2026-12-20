// Consumer schemas for comark-ui's `diff`, `chart` and `screenshot`/`compare`, plus port checks.
import { createMarkdownParser } from "comark";
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { paragraph, strong } from "./fixtures/trail-card.ts";

const adapter = comark();

async function parse<S extends m.BlockSchema>(
  schema: S,
  source: string,
): Promise<m.Result<m.InferOutput<S>, m.InferFailed<S>>> {
  const [block] = await adapter.read(source);
  return m.safeParse(schema, block ?? { name: schema.name, props: {}, children: [] });
}

const messages = (result: { issues: m.Issue[] }): string[] => result.issues.map((i) => i.message);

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
  // No destructuring: `after` is read only when `before` is not a unified diff.
  m.check(
    (d) => d.before.lang !== "diff" && d.after.lang !== "diff",
    "A ```diff block is a unified diff, and the block draws the diff itself. Write the old lines in the first block and the new lines in the second, each in the file's language.",
    { id: "unified-diff" },
  ),
  m.check(
    (d) => (d.file ?? d.before.filename ?? d.after.filename) !== undefined,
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

const diffBody = [
  "```ts [packages/zoom/src/client.ts]",
  "function close() {\n  dialog.close();\n  history.back();\n}",
  "```",
  "```ts",
  "function close() {\n  dialog.close();\n  if (opened) history.back();\n}",
  "```",
].join("\n");
const diff = `::diff{line=212 label="Suggested change"}\n${diffBody}\n::`;

test("diff: reads both sides, maps check rules, reaches `pre`, and names unexpected nodes", async () => {
  expect(await parse(Diff, diff)).toEqual({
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

  expect(
    messages(await parse(Diff, "::diff{line=0}\n```ts\na();\n```\n```js\na();\n```\n::")),
  ).toEqual([
    "diff, line: 0 is below 1. Write 1 or more.",
    'diff, file: Name the file in the first block, as in ```ts [src/a.ts], or with file="src/a.ts".',
    "diff, after: The before block is ts and the after block is js. Give both the same language.",
    "diff: Before and after are the same, so there is no change to show. Edit the after block, or remove the diff.",
  ]);

  const told = await parse(
    Diff,
    '::diff{title="Close"}\n```ts [src/a.ts]\na();\n```\n```ts\na();\n```\n::',
  );
  expect(told.issues.map((i) => `comark/diff/${i.rule ?? i.code}`)).toEqual([
    "comark/diff/prop-unknown",
    "comark/diff/no-change",
  ]);

  const lone = await parse(Diff, "::diff{line=0}\n```diff\n-a();\n+b();\n```\n::");
  expect(lone.issues.map((i) => [i.code, i.rule, i.path])).toEqual([
    ["too-small", undefined, ["line"]],
    ["fragment-missing", undefined, ["after"]],
    ["check", "unified-diff", []],
  ]);

  const extra = await parse(Diff, `::diff\n${diffBody}\n\n- Guard the back step.\n::`);
  expect(m.nodesOf(extra.output, "before").map((n) => (typeof n === "string" ? n : n[0]))).toEqual([
    "pre",
  ]);
  expect(m.nodesOf(extra.output, "after")).toHaveLength(1);
  expect(
    m.write(Diff, { ...extra.output, before: extra.output.before!, after: extra.output.after! }),
  ).toContain("```ts [packages/zoom/src/client.ts]");
  expect(extra.issues[0]?.node).toEqual({ type: "list", tag: "ul" });
});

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
const columnsOf = (chart: { x?: string; y?: string; data: Table }) => {
  const x = chart.x ?? chart.data.headers[0] ?? "";
  const series =
    chart.y?.split(",").map((p) => p.trim()) ?? chart.data.headers.filter((h) => h !== x);
  return { x, series };
};
const named = (chart: { x?: string; y?: string; data: Table }) => {
  const { x, series } = columnsOf(chart);
  return [x, ...series].every((name) => chart.data.headers.includes(name));
};
const data = m.pipe(
  m.table({}, { rest: m.text() }),
  m.check((t) => t.headers.length >= 2, "Write at least two columns."),
  m.check((t) => t.rows.length > 0, "Add one row per point."),
);
const isObject = (source: string) => {
  try {
    const v: unknown = JSON.parse(source);
    return typeof v === "object" && v !== null && !Array.isArray(v);
  } catch {
    return false;
  }
};
const Chart = m.block(
  "chart",
  m.variant("spec", [
    m.pipe(
      {
        props: { title: m.optional(m.string()), description: m.optional(m.string()) },
        fragments: { data, spec: m.code({ lang: "vega-lite" }) },
      },
      m.check(({ spec }) => isObject(spec.value), "Write the spec as one JSON object.", {
        id: "invalid-spec-json",
        path: ["spec"],
      }),
    ),
    m.pipe(
      {
        props: {
          type: m.optional(
            m.picklist([
              "bar",
              "stacked",
              "line",
              "area",
              "scatter",
              "dumbbell",
              "waterfall",
              "pie",
            ]),
          ),
          x: m.optional(m.string()),
          y: m.optional(m.string()),
          title: m.optional(m.string()),
          log: m.optional(m.flag(m.picklist(["x", "y", "both"]))),
          labels: m.optional(m.boolean()),
        },
        fragments: { data, marks: m.array(Mark) },
      },
      m.check(
        (c) => c.data.headers.includes(columnsOf(c).x),
        (c) => `The table has no column "${c.x ?? ""}". Write one of ${c.data.headers.join(", ")}.`,
        { path: ["x"] },
      ),
      m.check(
        (c) => columnsOf(c).series.every((n) => c.data.headers.includes(n)),
        (c) => `The table has ${c.data.headers.join(", ")}.`,
        { path: ["y"] },
      ),
      m.check((c) => {
        if (!named(c)) return true;
        return c.data.rows.flatMap((row, index) =>
          columnsOf(c)
            .series.filter((n) => !NUMBER.test(row.rest[n] ?? "0"))
            .map((n) => ({
              path: ["data", index, n],
              received: row.rest[n],
              fix: `"${row.rest[n] ?? ""}" is not a number. Write the number alone, such as 1200 or 1,200, and put the unit in the header, as in "${n} (ms)".`,
            })),
        );
      }, "Write a number."),
      m.check(
        (c) => {
          if (!named(c)) return true;
          const { x } = columnsOf(c);
          return c.marks.flatMap((mark, index) =>
            c.data.rows.some((row) => row.rest[x] === mark.at)
              ? []
              : [{ path: ["marks", index, "at"], received: mark.at }],
          );
        },
        (c) => `Copy \`at\` from the ${columnsOf(c).x} column of the row it marks.`,
      ),
    ),
  ]),
);

const chartTable = [
  "| weekday | pigeons (average) | crows |",
  "| --- | --: | --: |",
  "| Monday | 3.2 | 1 |",
  "| Thursday | 6.5 | |",
  "| Friday | 1,204 | 2 |",
].join("\n");
const chart = `::chart{title="Pigeons on the roof, by weekday" labels}\n${chartTable}\n\n:::annotation{at="Friday" mark="circle"}\nThe bakery **closes** early.\n:::\n::`;

test("chart: reads table and annotations, checks `y` series cells, and switches to `vega-lite` variant", async () => {
  const ok = await parse(Chart, chart);
  expect(ok.issues).toEqual([]);
  expect(ok.success && "marks" in ok.output && ok.output).toMatchObject({
    title: "Pigeons on the roof, by weekday",
    labels: true,
    data: { headers: ["weekday", "pigeons (average)", "crows"] },
    marks: [
      {
        at: "Friday",
        mark: "circle",
        note: [paragraph("The bakery ", strong("closes"), " early.")],
      },
    ],
  });

  // Two bad cells and two bad marks with stray props: all reported in one pass, marks kept.
  const many = await parse(
    Chart,
    `${chart.replace("| 3.2 |", "| n/a |").replace("| 6.5 |", "| 6.5 avg |").slice(0, -2)}:::annotation{at="Sunday" colour="red"}\nClosed.\n:::\n:::annotation{at="Someday" log}\nNever.\n:::\n::`,
  );
  expect(many.issues.map(({ code, path, received }) => [code, path, received])).toEqual([
    ["prop-unknown", ["marks", 1, "colour"], undefined],
    ["prop-unknown", ["marks", 2, "log"], undefined],
    ["check", ["data", 0, "pigeons (average)"], "n/a"],
    ["check", ["data", 1, "pigeons (average)"], "6.5 avg"],
    ["check", ["marks", 1, "at"], "Sunday"],
    ["check", ["marks", 2, "at"], "Someday"],
  ]);
  expect("marks" in many.output ? many.output.marks : []).toHaveLength(3);

  const title = 'chart "Pigeons on the roof, by weekday"';
  expect(
    messages(await parse(Chart, chart.replace("labels}", 'x="day" typ="line" type="lines"}'))),
  ).toEqual([
    `${title}, typ: the block has no such prop. Did you mean \`type\`?`,
    `${title}, type: "lines" is not an option. Did you mean "line"?`,
    `${title}, x: The table has no column "day". Write one of weekday, pigeons (average), crows.`,
  ]);

  // `y="crows"` makes pigeons non-numeric and checks only `crows`.
  const words = chart.replace("| 3.2 | 1 |", "| a few | 1 |");
  expect(messages(await parse(Chart, words))).toHaveLength(1);
  expect((await parse(Chart, words.replace("labels", 'y="crows"'))).issues).toEqual([]);

  // `vega-lite` variant accepts non-numeric table cells, checks JSON, and refuses layout props/annotations.
  const spec = (json: string, props = 'title="Pigeons"', extra = "") =>
    parse(
      Chart,
      `::chart{${props}}\n${chartTable.replace("| 3.2 |", "| a few |")}\n\n\`\`\`vega-lite\n${json}\n\`\`\`${extra}\n::`,
    );
  expect((await spec('{"mark": "bar"}')).issues).toEqual([]);
  expect((await spec("[1, 2]")).issues.map(({ rule, path }) => [rule, path])).toEqual([
    ["invalid-spec-json", ["spec"]],
  ]);
  expect(
    (
      await spec('{"mark": "bar"}', 'type="bar"', '\n:::annotation{at="Friday"}\nBusy.\n:::')
    ).issues.map(({ code, path, node }) => [code, path, node?.tag]),
  ).toEqual([
    ["prop-unknown", ["type"], undefined],
    ["content-unexpected", [], "annotation"],
  ]);
});

const percent = m.pipe(m.number(), m.minValue(0), m.maxValue(100));
const size = m.pipe(
  m.number(),
  m.check((v) => v > 0, "Write a width or a height above 0."),
  m.maxValue(100),
);
const color = m.optional(
  m.pipe(
    m.string(),
    m.regex(
      /^(?:red|amber|green|blue|violet|gray|#(?:[\da-f]{3}|[\da-f]{6}))$/i,
      "Write a colour name or hex.",
    ),
  ),
);
const Annotation = m.pipe(
  m.block("annotation", {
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
    },
    fragments: { note: m.pipe(m.richText(), m.minLength(1)) },
  }),
  m.check(
    (b) => b.x + b.w <= 100.5 && b.y + b.h <= 100.5,
    "The box runs past the image edge. Keep x + w and y + h within 100.",
  ),
  m.check(
    (b) => b.mark !== "none" || b.side !== undefined,
    'mark="none" draws nothing. Add a side, as in side="top", or write a mark such as box.',
    { path: ["mark"] },
  ),
);
const Screenshot = m.block("screenshot", {
  props: {
    src: m.pipe(m.string(), m.url()),
    alt: m.string(),
    href: m.optional(m.string()),
    viewport: m.optional(
      m.pipe(
        m.string(),
        m.regex(/^\d+\s*[x×]\s*\d+$/i, "Write the capture size in pixels, as in 1440x900."),
      ),
    ),
  },
  fragments: { annotations: m.array(Annotation), caption: m.richText() },
});
const Compare = m.pipe(
  m.block("compare", {
    props: { mode: m.optional(m.picklist(["columns", "slider"]), "columns") },
    fragments: { shots: m.pipe(m.array(Screenshot), m.minLength(2), m.maxLength(2)) },
  }),
  m.check(
    ({ shots: [before, after] }) => [
      ...(before?.src === after?.src ? [{ path: ["shots", 1, "src"] }] : []),
      ...(before?.viewport?.replaceAll(" ", "") === after?.viewport?.replaceAll(" ", "")
        ? []
        : [
            {
              id: "compare-viewport-mismatch",
              path: ["shots", 1, "viewport"],
              fix: `The first was captured at ${before?.viewport ?? "no size"} and the second at ${after?.viewport ?? "no size"}. Capture both at the same size.`,
            },
          ]),
    ],
    "Both screenshots show the same image, so there is no change to see. Point the second one at the new capture.",
    { id: "compare-same-image" },
  ),
);

const compare = [
  "::compare",
  ':::screenshot{src="/before.png" alt="Filter toolbar wrapping" viewport="640x250"}',
  '::::annotation{x=4.5 y=28.7 w=90.9 h=44.4 color="red"}\nToolbar wraps.\n::::',
  '::::annotation{x=22.4 y=50.4 w=13.3 h=20.6 mark="none" side="top"}\n**Apply** sits lower.\n::::',
  ":::",
  ':::screenshot{#after src="/after.png" alt="Filter toolbar on one row" viewport="640x250"}',
  '::::annotation{x=82.5 y=33.1 w=10.9 h=16 mark="check" color="green"}\n**Apply** lines up.\n::::',
  "\nThe toolbar after the fix.\n:::\n::",
].join("\n");

test("annotate: reads compare, checks pair beside nested issues, keeps sound mark keys, and reads Comark notes", async () => {
  const ok = await parse(Compare, compare);
  expect(ok.issues).toEqual([]);
  expect(ok.success && ok.output.shots.map((s) => s.annotations.length)).toEqual([2, 1]);
  expect(ok.output.shots?.[1]?.caption).toEqual([paragraph("The toolbar after the fix.")]);

  const wrong = (from: string, to: string) => parse(Compare, compare.replace(from, to));
  expect(messages(await wrong("w=90.9", "w=99"))).toEqual([
    "compare, screenshot 1, annotation 1: The box runs past the image edge. Keep x + w and y + h within 100.",
  ]);
  expect(messages(await wrong(' side="top"', ""))).toEqual([
    'compare, screenshot 1, annotation 2, mark: mark="none" draws nothing. Add a side, as in side="top", or write a mark such as box.',
  ]);

  const far = await wrong("x=4.5", "x=104.5");
  expect(far.issues[0]?.code).toBe("too-large");
  const [mark] = far.output.shots?.[0]?.annotations ?? [];
  expect(mark).toMatchObject({ y: 28.7, w: 90.9, color: "red" });
  expect(mark?.x).toBeUndefined();
  expect(far.output.shots?.[0]?.annotations).toHaveLength(2);

  // Compares both screenshots in one pass beside an issue inside screenshot 2.
  const pairIssues = await parse(
    Compare,
    compare
      .replace('src="/after.png"', 'src="/before.png"')
      .replace("x=82.5", "x=182.5")
      .replace('one row" viewport="640x250"', 'one row" viewport="1280x500"'),
  );
  expect(pairIssues.issues.map(({ code, rule, path }) => [code, rule, path])).toEqual([
    ["too-large", undefined, ["shots", 1, "annotations", 0, "x"]],
    ["check", "compare-same-image", ["shots", 1, "src"]],
    ["check", "compare-viewport-mismatch", ["shots", 1, "viewport"]],
  ]);

  const [node] = (
    await createMarkdownParser()(
      '::screenshot{src="/after.png" alt="A"}\n:::annotation{x=82.5 y=33.1 w=10.9 h=16 mark="check"}\n**Apply** lines up.\n:::\n::',
    )
  ).nodes;
  const fromNode = m.safeParse(Screenshot, adapter.from(node as m.Element));
  expect(fromNode.issues).toEqual([]);
  expect(fromNode.output.annotations?.[0]?.note).toEqual([["strong", {}, "Apply"], " lines up."]);

  const linked = await parse(
    Screenshot,
    `::screenshot{src="/after.png" alt="A" href="https://safe.example" :href='"javascript:alert(1)"'}\n::`,
  );
  expect(linked.output.href).toBe("https://safe.example");
  expect(linked.issues.map(({ code, path, received }) => [code, path, received])).toEqual([
    ["prop-unsafe", ["href"], "javascript:alert(1)"],
  ]);
});

test("ports: schemas alone refuse literals, signed numbers, undeclared nested blocks, unsafe links, and custom missing rules", async () => {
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
      author: m.optional(m.bound(m.string())),
      log: m.optional(m.flag(m.picklist(["x", "y"]))),
    },
    fragments: {
      annotations: m.array(Pin),
      title: m.optional(m.heading(m.text(), { depth: 2 })),
      credit: m.optional(m.heading(m.text(), { depth: 2 })),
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

  const shot = [
    "---\nauthor: Ada\n---",
    '::screenshot{src="/shot.png" alt="The toolbar" :author="frontmatter.author" log="false"}',
    ":::annotation{x=4.5 y=28.7}\nThe toolbar wraps.\n:::",
    "## The toolbar\n## Captured on a phone\nA caption.\n:::badge\nNew\n:::\n::",
  ].join("\n");
  expect((await parse(Shot, shot)).output).toMatchObject({
    author: "Ada",
    log: false,
    title: "The toolbar",
    credit: "Captured on a phone",
  });

  const wrong = await parse(
    Shot,
    shot
      .replace('src="/shot.png" alt="The toolbar"', 'href="javascript:alert(1)" colour="red"')
      .replace(':author="frontmatter.author"', 'author="Ada"')
      .replace("x=4.5", "x=+4.5")
      .replace(":::badge", ":::tabs")
      .replace("The toolbar wraps.", "::::badge\nNew\n::::"),
  );
  expect(wrong.issues.map(({ code, rule, path }) => [code, rule, path])).toEqual([
    ["prop-unsafe", undefined, ["href"]],
    ["prop-unknown", undefined, ["colour"]],
    ["prop-literal", undefined, ["author"]],
    ["prop-missing", undefined, ["src"]],
    ["prop-missing", undefined, ["alt"]],
    ["check", "number-format", ["annotations", 0, "x"]],
    ["block-unknown", undefined, ["annotations", 0, "note"]],
    ["too-short", undefined, ["annotations", 0, "note"]],
    ["block-unknown", undefined, ["caption"]],
  ]);
  expect(wrong.issues.at(-1)).toMatchObject({
    received: "tabs",
    node: { type: "block", tag: "tabs" },
  });

  const recipe = await parse(Recipe, "::recipe\n## Deploy\n::");
  expect(recipe.issues).toMatchObject([
    {
      code: "fragment-missing",
      rule: "recipe-command",
      fix: "Show the command to run in a ```sh block.",
    },
  ]);

  expect(m.prompt([Diff, Chart, Compare], { only: ["diff"] })).toBe(
    [
      "### `::diff`",
      "A change to one file: the old lines in the first code block and the new lines in the second, both in the file's language.",
      "Props: `file` (optional text), `line` (optional whole number of at least 1), `label` (optional text).",
      "Fragments, in this order: code block (`before`), code block (`after`).",
      "````md\n::diff\n```\ncode\n```\n\n```\ncode\n```\n::\n````",
    ].join("\n"),
  );
});
