import { readFileSync } from "node:fs";
import { parseMarkdown } from "comark";
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import { block, string } from "../src/index.ts";
import { markdown, typeOf } from "../src/markdown.ts";
import { childrenOf, lineOf } from "../src/nodes.ts";
import { everyLine, text, withoutLines } from "./nodes.ts";

const fixture = (name: string): string =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const withoutNotes = (nodes: readonly unknown[]): unknown[] =>
  JSON.parse(JSON.stringify(nodes, (key, value: unknown) => (key === "$" ? undefined : value)));

test("reads front matter, lines, and the same tree as Comark, and round-trips through write", async () => {
  const adapter = markdown({ name: "trail-card" });
  const [file] = adapter.read(fixture("marmot-ridge.md"), { file: "trails/marmot-ridge.md" });
  const [fence] = await comark().read(fixture("trail-guide.comark.md"));

  expect(file).toMatchObject({
    name: "trail-card",
    file: "trails/marmot-ridge.md",
    line: 1,
    props: { stars: 4 },
  });
  expect(file?.children.map((n) => [typeOf(n), lineOf(n)])).toEqual([
    ["heading", 6],
    ["paragraph", 8],
    ["list", 10],
  ]);
  expect(childrenOf(file!.children[2]!).map(lineOf)).toEqual([10, 11]);
  expect(everyLine(file?.children ?? [])).toBe(true);
  expect(withoutLines(file?.children ?? [])).toEqual(fence?.children);

  const written = adapter.write(file!);
  const [again] = adapter.read(written, { file: "trails/marmot-ridge.md" });
  expect(adapter.read(adapter.write(again!), { file: "trails/marmot-ridge.md" })).toEqual([again]);

  const Guide = block("guide", { props: { region: string() } });
  expect(
    markdown({ name: "file" }).read("---\nregion: North\n---\n\nHi.\n", { whole: Guide })[0],
  ).toMatchObject({
    name: "guide",
    props: { region: "North" },
  });
});

test("preserves alerts, heading ids, footnotes, and plain braces, and matches Comark's tree", async () => {
  const adapter = markdown({ name: "page" });
  const plain =
    "## Setup {#setup}\n\nSet `port` in {{ config }} first.[^1]\n\n> [!NOTE]\n> Default is 3000.\n\n[^1]: Or `--port`.\n";
  expect(adapter.write(adapter.read(plain)[0]!)).toBe(plain);

  expect(withoutLines(adapter.read("> ## [!NOTE] Setup\n")[0]!.children)).toEqual([
    ["blockquote", {}, ["h2", {}, text("[!NOTE] Setup")]],
  ]);
  for (const ending of ["\n", "\r\n", "\r"]) {
    expect(withoutLines(adapter.read(`> [!TIP]${ending}> Save.`)[0]!.children)).toEqual([
      ["blockquote", { as: "tip" }, ["p", {}, text("Save.")]],
    ]);
  }

  const sample = [
    "## Title **bold** *em* ~~del~~ `code`",
    "",
    'Text [link](/to "T") ![alt](/i.png "IT")  ',
    "break.",
    "",
    "- [x] done",
    "3. one",
    "",
    "> [!NOTE]",
    "> alert",
    "",
    "| A | B |",
    "| :- | -: |",
    "| 1 | 2 |",
    "",
    "```ts [file.ts] {1-2} meta",
    "const a = 1",
    "```",
    "",
    "www.example.com and ~d~ and ~~e~~ and https://example.com and a@b.com",
    "",
    "See [the map][m].",
    "",
    '[m]: /m.pdf "Map"',
    "",
  ].join("\n");
  const { nodes } = await parseMarkdown(sample, { autoUnwrap: false, headingIds: false });
  expect(withoutNotes(adapter.read(sample)[0]!.children)).toEqual(withoutNotes(nodes));
});
