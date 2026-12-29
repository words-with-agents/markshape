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

// Comark notes the end line of a node it streams, counted from where that parse started.
const withoutNotes = (blocks: unknown): unknown =>
  JSON.parse(JSON.stringify(blocks), (key, value) => {
    if (key !== "$") return value;
    const { line: _line, ...notes } = value;
    return Object.keys(notes).length > 0 ? notes : undefined;
  });

test("streaming a card keeps finished headings across updates and a replay", async () => {
  const inc = comark();
  const start = "::trail-card\n## Ridge\n\nClimb.\n\n## Lake\n\n";
  const options = { partial: true };
  await inc.read("::trail-card\n## Ridge\n\nClimb.", options);
  const [before] = await inc.read(start + "Water", options);
  for (const tail of ["Water.\n\n## Camp", "Wa", "Walk.\n\n:::note\nTent."]) {
    const got = await inc.read(start + tail, options);
    expect(got[0]!.children[0]).toBe(before!.children[0]);
    expect(got.map((block) => block.open)).toEqual(
      tail.includes(":::note") ? [true, true] : [true],
    );
    expect(withoutNotes(got)).toEqual(withoutNotes(await comark().read(start + tail, options)));
  }
  const done = start + "Walk.\n\n:::note\nTent.\n:::\n::\n";
  expect(withoutNotes(await inc.read(done, options))).toEqual(
    withoutNotes(await comark().read(done)),
  );
});

const card = (i: number) =>
  `::trail-card{:area="frontmatter.area"}\n## Ridge ${i}\n\n- Climb: **${i}** m\n\n:::note\nWater.\n:::\n\n[Map](/m/${i})\n::\n\n`;

test("streaming partial reads keep the nodes of finished fences and match fresh parses", async () => {
  const full = `---\narea: Alps\n---\n\nIntro\n\n${card(1)}## Next\n\n- a\n- b\n\n${card(2)}${card(3)}Text {a`;
  const inc = comark();
  let first: Element | undefined;
  for (let cut = 3; cut <= full.length; cut += 3) {
    const got = await inc.read(full.slice(0, cut), { partial: true });
    const fresh = await comark().read(full.slice(0, cut), { partial: true });
    expect(withoutNotes(got)).toEqual(withoutNotes(fresh));
    for (const block of got) freeze(block.children);
    if (cut < full.indexOf("- b")) continue;
    first ??= got[0]!.children[0] as Element;
    expect(got[0]!.children[0]).toBe(first);
  }
});

test.each([
  ["an HTML tag still open", `<div>\n\n${card(1)}Text\n\n</div>\n\n${card(2)}End`],
  ["raw HTML still open in a fence", `::tabs\n<pre>\n::\n\n${card(1)}Text\n\n${card(2)}End`],
  ["a link definition that comes last", `[See][m]\n\n${card(1)}Text\n\n${card(2)}[m]: /map\n`],
  ["front matter that closes late", `---\narea: Alps\n\n${card(1)}Text\n\n---\n\n${card(2)}End`],
  ["a fence inside a code block", `\`\`\`md\n${card(1)}## No\n\n\`\`\`\n\n${card(2)}End`],
  ["an outer fence of the same length", `::tabs\n${card(1)}Text\n\n${card(2)}::\n\nEnd`],
  ["a list that goes on after a heading", `- a\n\n  ## In\n\n  b\n\n${card(1)}  c\n\nEnd`],
])("streaming partial reads settle nothing too early: %s", async (_name, full) => {
  const inc = comark();
  for (let cut = 3; cut < full.length + 3; cut += 3) {
    const slice = full.slice(0, cut);
    const got = withoutNotes(await inc.read(slice, { partial: true }));
    expect(got).toEqual(withoutNotes(await comark().read(slice, { partial: true })));
  }
  expect(withoutNotes(await inc.read(full, { partial: true }))).toEqual(
    withoutNotes(await comark().read(full)),
  );
});

test("overlapping partial reads reuse finished fences across headings", async () => {
  const inc = comark();
  const [, second, third] = await Promise.all(
    ["A", "Al", "Alps"].map((title) =>
      inc.read(`${card(1)}## Next\n\n## ${title}`, { partial: true }),
    ),
  );
  expect(third![0]!.children[0]).toBe(second![0]!.children[0]);
});

test("streaming partial reads survive a replay, a second stream and half-typed YAML", async () => {
  const full = card(1) + card(2) + card(3);
  const other = `Other\n\n${full}`;
  const inc = comark();
  const reads: [string, number][] = [];
  for (let cut = 3; cut < full.length; cut += 7) reads.push([full, cut]);
  for (const cut of [40, 200, 90, full.length]) reads.push([full, cut], [other, cut]);
  // Not awaited one by one: a page does not wait for a read before the next chunk arrives.
  await Promise.all(
    reads.map(async ([source, cut]) => {
      const slice = source.slice(0, cut);
      const got = withoutNotes(await inc.read(slice, { partial: true }));
      expect(got).toEqual(withoutNotes(await comark().read(slice, { partial: true })));
    }),
  );

  // Comark cannot parse this YAML yet, so it answers with the document it read before.
  const held = withoutNotes(await inc.read(full, { partial: true }));
  const half = `${full}::trail-card\n---\narea: x\n  b: [`;
  await expect(comark().read(half, { partial: true })).rejects.toThrow();
  expect(withoutNotes(await inc.read(half, { partial: true }))).toEqual(held);
});

test("a whole-page fallback keeps the settled front matter", async () => {
  const inc = comark();
  const Page = m.block("page", { props: { area: m.string() } });
  const source = `---\narea: Alps\n---\n\n${card(1)}Next`;
  await inc.read(source, { partial: true });
  await inc.read(`${source}!`, { partial: true });
  const half = `${source}!\n\n::trail-card\n---\narea: x\n  b: [`;
  const [page] = await inc.read(half, { partial: true, whole: Page });
  expect(page?.props).toEqual({ area: "Alps" });
});

test("a rejected YAML tail keeps the previous open root", async () => {
  const inc = comark();
  const before = "::card\nHi\n";
  const held = await inc.read(before, { partial: true });
  const half = `${before}::\n\n::trail-card\n---\narea: x\n  b: [`;
  expect(await inc.read(half, { partial: true })).toEqual(held);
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
  expect(tryJson(' {"a":1} \n')).toEqual({ a: 1 });
  expect(tryJson('{"a":1')).toBeUndefined();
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
