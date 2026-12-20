import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { parseMarkdown } from "comark";
import { comark } from "../src/comark.ts";
import { markdown, typeOf } from "../src/markdown.ts";
import { childrenOf, lineOf } from "../src/nodes.ts";
import { everyLine, withoutLines } from "./nodes.ts";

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
