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
