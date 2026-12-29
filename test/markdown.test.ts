import { readFileSync } from "node:fs";
import { parseMarkdown } from "comark";
import { expect, test } from "vite-plus/test";
import { block, string } from "../src/index.ts";
import { markdown, typeOf } from "../src/markdown.ts";
import { childrenOf, lineOf } from "../src/nodes.ts";
import { everyLine, text, withoutLines } from "./nodes.ts";

const fixture = (name: string): string =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const withoutNotes = (nodes: readonly unknown[]): unknown[] =>
  JSON.parse(JSON.stringify(nodes, (key, value: unknown) => (key === "$" ? undefined : value)));

test("reads front matter and lines and round-trips through write", () => {
  const adapter = markdown({ name: "trail-card" });
  const [file] = adapter.read(fixture("marmot-ridge.md"), { file: "trails/marmot-ridge.md" });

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

// Every prefix of a stream, read by one adapter, against a read of that prefix alone.
const expectSameAsWhole = (prefixes: readonly string[]): void => {
  const inc = markdown({ name: "page" });
  for (const prefix of prefixes) {
    expect(inc.read(prefix, { partial: true })).toEqual(markdown({ name: "page" }).read(prefix));
  }
};
const grow = (source: string, size = 1): string[] =>
  Array.from({ length: Math.ceil(source.length / size) }, (_, i) =>
    source.slice(0, (i + 1) * size),
  );

test("partial reads of a growing file give what a read of the whole file gives", () => {
  const trail = `---\ntitle: Marmot Ridge\nstars: 4\n---\n\n# Marmot Ridge\n\nA short loop.\n\n1. Climb\n\n2. Rest\n\n   At the spring.\n\n> [!NOTE]\n> Fog.\n\n\`\`\`sh\nwalk\n\n# up\n\`\`\`\n\n| a |\n| - |\n| 1 |\n\n- [ ] boots\n\nDone\n===\n\n<!-- a\n\nb -->\n\nEnd.\n`;
  expectSameAsWhole(grow(trail));
  expectSameAsWhole(grow(trail.replaceAll("\n", "\r\n"), 3));
});

test("partial reads keep the finished nodes of the read before", () => {
  const source = `---\ntitle: Ridge\n---\n${Array.from({ length: 12 }, (_, i) => `Waypoint **${i}**.`).join("\n\n")}`;
  const inc = markdown({ name: "page" });
  const [before] = inc.read(source, { partial: true });
  const sent = [...before!.children];
  // The caller owns the list and the props it was given.
  before!.children.length = 0;
  before!.props.title = "Edited";
  const [after] = inc.read(`${source} More.`, { partial: true });
  expect(after?.props).toEqual({ title: "Ridge" });
  expect(after?.children).toHaveLength(12);
  expect(after?.children.filter((node, i) => node === sent[i])).toHaveLength(11);
});

test.each([
  ["a definition for a link already read", ["[map]\n\na\n\nb\n\nc", "\n\n[map]: /u", "\n\nd"]],
  ["a definition inside a later list", ["[map]\n\na\n\nb\n\nc", "\n\n- [map]: /u", "\n\nd"]],
  ["a footnote", ["a[^1]\n\nb\n\nc\n\nd", "\n\n[^1]: note", "\n\n    more"]],
  ["a list item after indented code", ["a\n\n    code\n\n", "2. b\n\n", "c\n\n", "d"]],
  ["indented code after an empty item", ["+\n\n      a\n\n", "    b\n\n", "    c\n\n", "d\n\ne"]],
  ["a task after an empty item", ["+\n\n", "[x] a\n\n", "b\n\n", "c"]],
  ["an empty item in a quote after text", ["a\n> +\n", "+\n\n", "b\n\nc"]],
  ["a byte order mark inside the file", ["a\n\nb\n\n", "\uFEFFc\n\n", "d\n\n", "e"]],
  ["a byte order mark before the file", ["\uFEFFa\n\nb\n\n", "c\n\n", "d\n\n", "e"]],
  [
    "front matter that closes late",
    ["---\ntitle: a\n\nb: 1\n\nc: 2\n\nd: 3\n", "---\n", "\ne\n\nf\n\ng"],
  ],
])("partial reads follow %s", (_, chunks) => {
  expectSameAsWhole(chunks.map((_chunk, i) => chunks.slice(0, i + 1).join("")));
});

test("partial reads follow a source that does not grow from the last one", () => {
  const one = "# One\n\na\n\nb\n\nc\n\nd";
  const two = "# Two\n\n- a\n\nb\n\n> c\n\nd";
  // Two streams on one adapter, then a connection that starts again from a shorter prefix.
  expectSameAsWhole(grow(one).flatMap((prefix, i) => [prefix, two.slice(0, i + 1)]));
  expectSameAsWhole([...grow(one), ...grow(one).slice(4)]);
  // The text before the cut is the same, and what comes after it now belongs to its last node.
  expectSameAsWhole(["a\n\nb\n<div>\n\nc", "a\n\nb\n<d"]);
  expectSameAsWhole(["a\n\n[x]\n- b\n\nc", "a\n\n[x]\n1."]);
  // The same body under front matter with more lines.
  expectSameAsWhole([`---\na: 1\n---\n${one}`, `---\na: 1\nb: 2\n---\n${one}`]);
});

test.each([
  ["a shorter source", "a\n\nb longer", "a\n\nb"],
  ["an edited tail", "a\n\nb longer", "a\n\nb edited"],
  ["an intervening byte order mark", "other\uFEFF", "a\n\nb"],
  ["edited front matter", "---\nx: 1\n---\na\n\nb", "---\nx: 2\n---\na\n\nb"],
])("partial reads discard finished nodes after %s", (_, previous, next) => {
  const adapter = markdown({ name: "page" });
  const read = (source: string) => adapter.read(source, { partial: true })[0]!.children[0];
  const first = read("a\n\nb");
  const last = read(previous);
  const restarted = read(next);
  expect(restarted).not.toBe(first);
  expect(restarted).not.toBe(last);
});

test("a whole read ends the partial stream", () => {
  const adapter = markdown({ name: "page" });
  const first = () => adapter.read("a\n\nb", { partial: true })[0]!.children[0];
  const before = first();
  adapter.read("a\n\nb longer");
  expect(first()).not.toBe(before);
});
