import { createMarkdownParser } from "comark";
import { paragraph } from "./fixtures/trail-card.ts";
// The first consumers: the `::diff`, `::chart` and `::screenshot` of comark-ui, whose readers were
// written by hand. Each schema here says what its reader checks, reads a fence from that package's
// docs to the data the reader takes from it, and names two mistakes its authors make.
import { expect, test } from "vite-plus/test";

import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";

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

  expect(wrong.issues.map((issue) => issue.rule ?? issue.code)).toEqual([
    "prop-unsafe",
    "prop-unknown",
    "prop-literal",
    "prop-missing",
    "prop-missing",
    "number-format",
    "block-unknown",
    "too-short",
    "block-unknown",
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

test("a chart checks its axis against the headers of its table", async () => {
  const Chart = m.pipe(
    m.block("chart", {
      props: { y: m.string() },
      fragments: { data: m.table({ day: m.text() }, { rest: m.number() }) },
    }),
    m.check(({ data, y }) => data.headers.includes(y), "Name a column.", { path: ["y"] }),
  );
  const table = ["| Day | Miles |", "| --- | --- |", "| Mon | 3 |", "::"];
  const good = await parse(Chart, '::chart{y="Miles"}', ...table);
  expect(good.output.data?.rows[0]?.rest).toEqual({ Miles: 3 });
  const wrong = await parse(Chart, '::chart{y="Hours"}', ...table);
  expect(wrong.issues).toMatchObject([{ code: "check", path: ["y"] }]);
});
