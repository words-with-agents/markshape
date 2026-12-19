import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import { block, string } from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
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
  expect(block?.children.map((node) => [node.type, node.line])).toEqual([
    ["heading", 6],
    ["paragraph", 8],
    ["list", 10],
  ]);
  expect(block?.children[2]?.children?.map((item) => item.line)).toEqual([10, 11]);
  expect(block?.children[1]?.children?.[1]).toEqual({
    type: "link",
    attrs: { href: "/maps/marmot.pdf" },
    line: 8,
    children: [{ type: "text", value: "the map", line: 8 }],
  });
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
      { type: "paragraph", line: 1, children: [{ type: "text", value: "Bring water.", line: 1 }] },
      { type: "rule", line: 3 },
    ],
  });
});

test("with `split`, each `##` section is one block and text before the first is skipped", () => {
  const blocks = markdown({ name: "question", split: "h2" }).read(fixture("faq.md"), {
    file: "faq.md",
  });

  expect(blocks.map((block) => ({ ...block, children: [] }))).toEqual([
    { name: "question", props: {}, children: [], file: "faq.md", line: 9 },
    { name: "question", props: {}, children: [], file: "faq.md", line: 13 },
  ]);
  expect(blocks.map((block) => block.children.map((node) => node.type))).toEqual([
    ["heading", "paragraph"],
    ["heading", "list", "heading", "paragraph"],
  ]);
  expect(blocks[0]?.children[0]).toEqual({
    type: "heading",
    attrs: { depth: 2 },
    line: 9,
    children: [{ type: "text", value: "Do I need a map?", line: 9 }],
  });
  expect(blocks.every((block) => everyLine(block.children))).toBe(true);
});

test("with `split`, a file without a `##` has no block", () => {
  expect(markdown({ name: "question", split: "h2" }).read("# Questions\n\nNone yet.\n")).toEqual(
    [],
  );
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

test("`write` gives each section back as it was read", () => {
  const adapter = markdown({ name: "question", split: "h2" });
  const blocks = adapter.read(fixture("faq.md"));
  const written = blocks.map((block) => adapter.write(block)).join("\n");

  expect(adapter.read(written).map((block) => withoutLines(block.children))).toEqual(
    blocks.map((block) => withoutLines(block.children)),
  );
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
    {
      type: "paragraph",
      children: [
        { type: "text", value: "See " },
        {
          type: "link",
          attrs: { href: "/maps/marmot.pdf", title: "Marmot" },
          children: [{ type: "text", value: "the map" }],
        },
        { type: "text", value: " and " },
        { type: "image", attrs: { src: "/ridge.png", alt: "the ridge" } },
        { type: "text", value: "." },
        { type: "text", value: "[^1]" },
      ],
    },
    {
      type: "paragraph",
      children: [
        { type: "text", value: "[^1]: " },
        { type: "text", value: "Closed in winter." },
      ],
    },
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
    {
      type: "block",
      attrs: { name: "warning" },
      children: [
        { type: "paragraph", children: [text("Back up first.")] },
        { type: "list", attrs: { ordered: false }, children: [expect.anything()] },
      ],
    },
    { type: "block", attrs: { name: "tip" }, children: [] },
    { type: "quote", children: [{ type: "paragraph", children: [text("Just a quote.")] }] },
  ]);
  expect(adapter.write(adapter.read(source)[0]!)).toBe(source);
});

test("a heading's ` {#id}` is its `id`, not its text", () => {
  const read = (source: string): unknown =>
    withoutLines(markdown({ name: "page" }).read(source)[0]?.children ?? []);

  expect(read("## Setup {#setup}")).toEqual([
    { type: "heading", attrs: { depth: 2, id: "setup" }, children: [text("Setup")] },
  ]);
  expect(read("## `port` {#the-port}")).toEqual([
    {
      type: "heading",
      attrs: { depth: 2, id: "the-port" },
      children: [{ type: "inlineCode", value: "port" }],
    },
  ]);
  expect(read("## Use {#each} blocks")).toEqual([
    { type: "heading", attrs: { depth: 2 }, children: [text("Use {#each} blocks")] },
  ]);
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
