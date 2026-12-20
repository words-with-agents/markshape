import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { parseMarkdown } from "comark";
import { comark } from "../src/comark.ts";
import { block, string } from "../src/index.ts";
import { markdown, typeOf } from "../src/markdown.ts";
import { childrenOf, lineOf } from "../src/nodes.ts";
import { everyLine, text, withoutLines } from "./nodes.ts";

const fixture = (name: string): string =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

test("a file is one block: front matter as props, the body as children, a line on every node", () => {
  const blocks = markdown({ name: "trail-card" }).read(fixture("marmot-ridge.md"), {
    file: "trails/marmot-ridge.md",
  });

  expect(blocks).toHaveLength(1);
  const [block] = blocks;
  expect(block).toMatchObject({
    name: "trail-card",
    file: "trails/marmot-ridge.md",
    line: 1,
    props: { variant: "outline", href: "/routes/marmot-ridge", stars: 4 },
  });
  expect(block?.children.map((node) => [typeOf(node), lineOf(node)])).toEqual([
    ["heading", 6],
    ["paragraph", 8],
    ["list", 10],
  ]);
  expect(childrenOf(block!.children[2]!).map(lineOf)).toEqual([10, 11]);
  expect(block?.children[1]?.[3]).toEqual([
    "a",
    { href: "/maps/marmot.pdf", $: { start: 8 } },
    "the map",
  ]);
  expect(everyLine(block?.children ?? [])).toBe(true);
});

test("reads the same nodes as the Comark adapter reads from a fence", async () => {
  const [file] = markdown({ name: "trail-card" }).read(fixture("marmot-ridge.md"));
  const [fence] = await comark().read(fixture("trail-guide.comark.md"));

  expect(withoutLines(file?.children ?? [])).toEqual(fence?.children);
});

test("a file without front matter has empty props and lines from 1", () => {
  const [block] = markdown({ name: "note" }).read("Bring water.\n\n***\n");

  expect(block).toEqual({
    name: "note",
    props: {},
    line: 1,
    children: [
      ["p", { $: { start: 1 } }, "Bring water."],
      ["hr", { $: { start: 3 } }],
    ],
  });
});

test("`write` gives a file that reads back as the same block", () => {
  const adapter = markdown({ name: "trail-card" });
  const [block] = adapter.read(fixture("marmot-ridge.md"), { file: "trails/marmot-ridge.md" });
  const written = adapter.write(block!);

  expect(written).toBe(
    [
      "---",
      "variant: outline",
      "href: /routes/marmot-ridge",
      "stars: 4",
      "---",
      "",
      "## Marmot Ridge",
      "",
      "Download [the map](/maps/marmot.pdf) before you lose signal.",
      "",
      "- Distance: **8** km",
      "- Climb: 320 m",
      "",
    ].join("\n"),
  );
  // What `write` prints is the canonical layout, so reading it twice changes nothing, lines included.
  const [canonical] = adapter.read(written, { file: "trails/marmot-ridge.md" });
  expect(adapter.read(adapter.write(canonical!), { file: "trails/marmot-ridge.md" })).toEqual([
    canonical,
  ]);
  expect({ ...canonical, children: withoutLines(canonical!.children) }).toEqual({
    ...block,
    children: withoutLines(block!.children),
  });
});

test("reference links, images and footnotes become nodes the model has", () => {
  const [block] = markdown({ name: "note" }).read(
    [
      "See [the map][map] and ![the ridge][ridge].[^1]",
      "",
      '[map]: /maps/marmot.pdf "Marmot"',
      "[ridge]: /ridge.png",
      "[^1]: Closed in winter.",
    ].join("\n"),
  );

  expect(withoutLines(block?.children ?? [])).toEqual([
    [
      "p",
      {},
      "See ",
      ["a", { href: "/maps/marmot.pdf", title: "Marmot" }, "the map"],
      " and ",
      ["img", { src: "/ridge.png", alt: "the ridge" }],
      ".",
      "[^1]",
    ],
    ["p", {}, "[^1]: ", "Closed in winter."],
  ]);
});

test("an alert, a footnote, a `{` and a heading's id are written back as they were read", () => {
  const adapter = markdown({ name: "page" });
  const source = [
    "## Setup {#setup}",
    "",
    "Set `port` in {{ config }} first.[^1]",
    "",
    "> [!NOTE]",
    "> The default is 3000.",
    "",
    "[^1]: Or pass `--port`.",
    "",
  ].join("\n");
  const [block] = adapter.read(source);

  expect(adapter.write(block!)).toBe(source);
  expect(adapter.read(adapter.write(block!))).toEqual([block]);
});

test("an alert is a block named by its kind, and a plain quote stays a quote", () => {
  const adapter = markdown({ name: "page" });
  const source =
    "> [!WARNING]\n> Back up first.\n>\n> - then upgrade\n\n> [!TIP]\n\n> Just a quote.\n";
  const nodes = withoutLines(adapter.read(source)[0]?.children ?? []);

  expect(nodes).toEqual([
    [
      "blockquote",
      { as: "warning" },
      ["p", {}, text("Back up first.")],
      ["ul", {}, expect.anything()],
    ],
    ["blockquote", { as: "tip" }],
    ["blockquote", {}, ["p", {}, text("Just a quote.")]],
  ]);
  expect(adapter.write(adapter.read(source)[0]!)).toBe(source);
});

test("a quoted heading with an alert marker stays a heading", () => {
  const adapter = markdown({ name: "page" });
  const [block] = adapter.read("> ## [!NOTE] Setup\n");

  expect(withoutLines(block!.children)).toEqual([
    ["blockquote", {}, ["h2", {}, text("[!NOTE] Setup")]],
  ]);
});

test.each(["\n", "\r\n", "\r"])("an alert consumes the marker's %j line ending", (ending) => {
  const [block] = markdown({ name: "page" }).read(`> [!TIP]${ending}> Save first.`);

  expect(withoutLines(block!.children)).toEqual([
    ["blockquote", { as: "tip" }, ["p", {}, text("Save first.")]],
  ]);
});

test("a heading's ` {#id}` is its `id`, not its text", () => {
  const read = (source: string): unknown =>
    withoutLines(markdown({ name: "page" }).read(source)[0]?.children ?? []);

  expect(read("## Setup {#setup}")).toEqual([["h2", { id: "setup" }, text("Setup")]]);
  expect(read("## `port` {#the-port}")).toEqual([["h2", { id: "the-port" }, ["code", {}, "port"]]]);
  expect(read("## Use {#each} blocks")).toEqual([["h2", {}, text("Use {#each} blocks")]]);
});

test("a `[^1]` before a `(` and an alert marker inside a sentence stay text", () => {
  const adapter = markdown({ name: "page" });
  const source = "See \\[^1\\](x) and \\[!NOTE\\].\n\n> Read \\[!NOTE\\] first.\n";
  const [block] = adapter.read(source);

  expect(adapter.write(block!)).toBe(source);
});

test("a line that ends before a mark is written back as it was read", () => {
  const adapter = markdown({ name: "page" });
  const source = "Pack a stove\n**and** a tent.\n";

  expect(adapter.write(adapter.read(source)[0]!)).toBe(source);
});

test("`whole` names the block after the schema of the file", () => {
  const Guide = block("guide", { props: { region: string() } });
  const [read] = markdown({ name: "file" }).read("---\nregion: North\n---\n\nBring water.\n", {
    whole: Guide,
  });

  expect(read).toMatchObject({ name: "guide", props: { region: "North" }, line: 1 });
});

const SAMPLE = [
  "## Title **bold** *em* ~~del~~ `code`",
  "",
  'Text with [link](/to "T") and ![alt](/i.png "IT")  ',
  "after break.",
  "",
  "- a",
  "- [x] done",
  "- [ ] todo **now**",
  "",
  "3. one",
  "4. two",
  "",
  "- loose",
  "",
  "- items",
  "",
  "  more",
  "",
  "> quote",
  "",
  "> [!NOTE]",
  "> alert",
  "",
  "> [!TIP] Remember",
  "> the second line",
  "",
  "***",
  "",
  "| A | B | C |",
  "| :- | -: | - |",
  "| 1 | 2 | 3 |",
  "",
  "```ts [file.ts] {1-2} meta",
  "const a = 1",
  "```",
  "",
  "```",
  "plain",
  "```",
  "",
  "```ts{1,3}",
  "const b = 2",
  "```",
  "",
  "www.example.com and ~d~ and ~~e~~ and https://example.com and a@b.com",
  "",
  "See [the map][map].",
  "",
  '[map]: /maps/marmot.pdf "Marmot"',
  "",
].join("\n");

const withoutNotes = (nodes: readonly unknown[]): unknown[] =>
  JSON.parse(JSON.stringify(nodes, (key, value: unknown) => (key === "$" ? undefined : value)));

test("the Markdown adapter gives the tree Comark gives for the same Markdown", async () => {
  const { nodes } = await parseMarkdown(SAMPLE, { autoUnwrap: false, headingIds: false });
  const children = markdown({ name: "page" }).read(SAMPLE)[0]!.children;
  const shifted = markdown({ name: "page" }).read(`---\n---\n${SAMPLE}`)[0]!.children;

  expect(withoutNotes(children)).toEqual(withoutNotes(nodes));
  expect(lineOf(shifted[0]!)).toBe(3);
});
