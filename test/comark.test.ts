import { expect, test } from "vite-plus/test";
import { tryJson } from "../src/attrs.ts";
import { comark, typeOf, type Element } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { blockOf } from "../src/nodes.ts";
import { hasLine, paragraph, text } from "./nodes.ts";

const adapter = comark();

// Comark reuses the nodes of a streamed parse, so the adapter must never change one: the trees
// these tests feed it are frozen, and a write to one throws.
function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freeze(inner);
  }
  return value;
}

test("reads fences, nested blocks, bare flags, YAML props, and no line numbers", async () => {
  const source = [
    '::trail-card{variant="outline" featured :stars="4"}',
    "## Marmot Ridge",
    "",
    ':::note{tone="tip"}',
    "Carry water.",
    ":::",
    "::",
  ].join("\n");
  const blocks = await adapter.read(source, { file: "trails.md" });

  expect(blocks.map((b) => [b.name, b.props, b.file])).toEqual([
    ["trail-card", { variant: "outline", featured: true, stars: 4 }, "trails.md"],
    ["note", { tone: "tip" }, "trails.md"],
  ]);
  expect(hasLine(blocks[0]!.children)).toBe(false);
  expect(typeOf(blocks[0]!.children[0]!)).toBe("heading");
  expect(blockOf(blocks[0]!.children[1]!)).toBe(blocks[1]);
  const { file: _file, ...noteWithoutFile } = blocks[1]!;
  expect(adapter.from(blocks[0]!.children[1] as Element)).toEqual(noteWithoutFile);
  expect(() => adapter.from(["p", {}, "hi"])).toThrow(TypeError);
});

test("resolves bound props from frontmatter/data, flags unbound/unsafe/literal, and preserves written order", async () => {
  const Shot = m.block("screenshot", {
    props: {
      src: m.string(),
      author: m.bound(m.string()),
      width: m.optional(m.number()),
      href: m.optional(m.string()),
    },
  });
  const source =
    '---\nauthor: Ada\n---\n\n::screenshot{colour="red" href="javascript:alert(1)" width="wide" :src="frontmatter.shot" :author="frontmatter.author"}\n::';
  const [block] = await adapter.read(source);

  expect(block).toEqual({
    name: "screenshot",
    props: { colour: "red", width: "wide", author: "Ada" },
    children: [],
    unbound: { src: "frontmatter.shot" },
    unsafe: { href: "javascript:alert(1)" },
    bound: { author: "frontmatter.author" },
    written: ["colour", "href", "width", ":src", ":author"],
  });
  expect(m.safeParse(Shot, block!).issues.map((i) => i.code)).toEqual([
    "prop-unknown",
    "prop-unsafe",
    "prop-invalid",
    "prop-unbound",
  ]);

  const [lit] = await adapter.read('::screenshot{src="a.png" author="Ada"}\n::');
  expect(m.safeParse(Shot, lit!).issues.map((i) => i.code)).toEqual(["prop-literal"]);

  const [unsafeBound] = await adapter.read(
    '::screenshot{src="a.png" :author="frontmatter.author" :href="bad"}\n::',
    {
      data: { frontmatter: { author: "Ada" }, bad: "javascript:alert(1)" },
    },
  );
  expect(unsafeBound?.unsafe).toEqual({ href: "javascript:alert(1)" });
});

test("streaming partial reads mark open fences and match fresh parses across increments", async () => {
  const full = [
    '::trail-card{variant="outline"}',
    "## Marmot Ridge",
    "",
    "- Distance: **8** km",
    "",
    ':::note{label="Water"}',
    "Refill at stream.",
    ":::",
    "::",
  ].join("\n");
  const inc = comark();
  for (const cut of [20, 45, 70, full.length - 5, full.length]) {
    const slice = full.slice(0, cut);
    const got = await inc.read(slice, { partial: true });
    expect(got).toEqual(await comark().read(slice, { partial: true }));
    for (const block of got) freeze(block.children);
    expect(got[0]?.open).toBe(cut < full.length ? true : undefined);
  }
});

test("streaming partial reads parse only the tail of a long open block", async () => {
  const full = `::trail-card{variant="outline"}\n${Array.from({ length: 12 }, (_, i) => `Waypoint **${i}**.`).join("\n\n")}`;
  const inc = comark();
  const [before] = await inc.read(full.slice(0, -20), { partial: true });
  const [after] = await inc.read(full, { partial: true });
  expect(after?.children).toHaveLength(12);
  // Comark hands a node back only when it did not parse its lines again.
  const kept = after?.children.filter((node, i) => node === before?.children[i]);
  expect(kept?.length).toBeGreaterThanOrEqual(9);
});

test("streaming partial reads refresh cached prefix blocks when data or file changes", async () => {
  const doc = '::trail-card{:title="frontmatter.title" :stars="4"}\nFirst.\n::\n\nNext.\n\nLast';
  const inc = comark();
  const options = { partial: true, file: "a.md", data: { frontmatter: { title: "Alpha" } } };
  const [first] = await inc.read(doc, options);
  first!.props.title = "Edited";
  first!.children.length = 0;
  const [next] = await inc.read(doc + " a", options);
  expect(next!.props).toEqual({ title: "Alpha", stars: 4 });
  expect(next!.children).toHaveLength(1);

  options.data.frontmatter.title = "Beta";
  const [changed] = await inc.read(doc + " ab", options);
  expect(changed!.props.title).toBe("Beta");

  options.file = "b.md";
  const [moved] = await inc.read(doc + " abc", options);
  expect(moved!.file).toBe("b.md");
});

test("tryJson matches JSON.parse on literals, whitespace, and non-JSON paths", () => {
  expect(tryJson("true")).toBe(true);
  expect(tryJson(" false \n")).toBe(false);
  expect(tryJson("\tnull")).toBeNull();
  expect(tryJson("42")).toBe(42);
  expect(tryJson('{"a":1}')).toEqual({ a: 1 });
  expect(tryJson("frontmatter.title")).toBeUndefined();
  expect(tryJson("trueish")).toBeUndefined();
  expect(tryJson("\u00a0true")).toBeUndefined();
  expect(tryJson("   ")).toBeUndefined();
});

test("whole-file read returns page block first with frontmatter, rich props, and shared nested block nodes", async () => {
  const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });
  const Page = m.block("page", {
    props: { title: m.string(), lead: m.richText() },
    fragments: { hero: Hero, body: m.richText() },
  });
  const page = "---\ntitle: Home\nlead: Pick **one**.\n---\n\n::hero\n# Start\n::\n";
  const [file, hero] = await adapter.read(page, { file: "index.md", whole: Page });

  expect(file).toMatchObject({
    name: "page",
    file: "index.md",
    line: 1,
    props: { title: "Home", lead: [text("Pick "), ["strong", {}, text("one")], text(".")] },
  });
  expect(blockOf(file!.children[0]!)).toBe(hero);
  expect(m.safeParse(Page, file!).success).toBe(true);

  const written = adapter.write({
    name: "code-sample",
    props: { title: "Menu", ignore: ["items"], stars: 4 },
    children: [paragraph(text("Body."))],
  });
  expect(written).toContain("---\nignore:\n  - items\n---");
  expect((await adapter.read(written))[0]?.props).toEqual({
    title: "Menu",
    ignore: ["items"],
    stars: 4,
  });
});
