import { readFileSync } from "node:fs";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import { paragraph, text, withoutLines } from "./nodes.ts";

// The adapter half of scenario 15: a `frontmatter(props)` schema checks `block.props` and reads
// nothing else, so the YAML has to arrive there whatever the body holds.
const source = readFileSync(new URL("fixtures/skill.md", import.meta.url), "utf8");
const adapter = markdown({ name: "frontmatter" });

test("the block's props are the YAML, with its own types", () => {
  const [block] = adapter.read(source, { file: "skills/trail-notes/SKILL.md" });

  expect(block).toMatchObject({
    name: "frontmatter",
    file: "skills/trail-notes/SKILL.md",
    line: 1,
  });
  expect(block?.props).toEqual({
    name: "trail-notes",
    description: "Use when writing a trail card.",
    tags: ["hiking", "maps"],
    draft: false,
  });
});

test("the body changes nothing in the props", () => {
  const yaml = source.slice(0, source.indexOf("\n---\n") + 5);
  const [block] = adapter.read(source);

  for (const body of ["", "\n::trail-card\n", "\n---\n\nname: not-this-one\n"]) {
    expect(adapter.read(yaml + body)[0]?.props).toEqual(block?.props);
  }
});

test("a file with no front matter, or an empty one, has no props", () => {
  expect(adapter.read("# Trail notes\n")[0]?.props).toEqual({});
  expect(adapter.read("---\n---\n# Trail notes\n")[0]?.props).toEqual({});
  // A rule further down is not front matter.
  expect(adapter.read("# Trail notes\n\n---\nname: x\n---\n")[0]?.props).toEqual({});
});

test("front matter with Windows line ends reads the same", () => {
  expect(adapter.read(source.replaceAll("\n", "\r\n"))[0]?.props).toEqual(
    adapter.read(source)[0]?.props,
  );
});

test("`write` puts the props back as front matter", () => {
  const [block] = adapter.read(source);

  expect(adapter.read(adapter.write(block!))[0]?.props).toEqual(block?.props);
  expect(adapter.write(block!).startsWith("---\nname: trail-notes\n")).toBe(true);
});

test("a front matter schema has no body, and a block with props alone has the file's", () => {
  const props = { name: m.string(), tags: v.array(v.string()), draft: m.boolean() };
  const [block] = adapter.read(source);
  const meta = { name: "trail-notes", tags: ["hiking", "maps"], draft: false };

  const Skill = m.frontmatter({ ...props, description: m.string() });
  expect(Skill.fragments).toEqual({});
  expect(m.safeParse(Skill, block!)).toMatchObject({
    success: true,
    output: { ...meta, description: "Use when writing a trail card." },
  });
  expect(m.safeParse(Skill, block!).output).not.toHaveProperty("body");

  const Post = m.block("post", { props });
  const file = "---\nname: trail-notes\ntags: [hiking, maps]\ndraft: false\n---\n\nBring water.\n";
  const read = m.safeParse(Post, markdown({ name: "post" }).read(file)[0]!);
  expect(read).toMatchObject({ success: true, issues: [] });
  expect({ ...read.output, body: withoutLines(read.output.body ?? []) }).toEqual({
    ...meta,
    body: [paragraph(text("Bring water."))],
  });
});

test("a loose front matter schema takes the keys it does not name", () => {
  const props = { name: m.string(), description: m.string() };
  const [block] = adapter.read(source);

  expect(m.safeParse(m.frontmatter(props), block!).issues.map((one) => one.message)).toEqual([
    'frontmatter "Trail notes", tags: the block has no such prop. Remove it, or use one of name, description.',
    'frontmatter "Trail notes", draft: the block has no such prop. Remove it, or use one of name, description.',
  ]);
  expect(m.safeParse(m.frontmatter(props, { loose: true }), block!)).toEqual({
    success: true,
    output: { name: "trail-notes", description: "Use when writing a trail card." },
    issues: [],
    pending: [],
  });
});

test("a rich text key is one line of Markdown, parsed when the adapter is given the schema", () => {
  const Post = m.frontmatter({ title: m.richText(), summary: m.optional(m.richText()) });
  const file =
    "---\ntitle: Marmot **Ridge** at dawn\nsummary: '# Not one line'\n---\n\nBring water.\n";
  const strong: m.Node = { type: "strong", children: [text("Ridge")] };

  // Without the schema the adapter leaves the string, and the core reads it as one text node.
  expect(m.safeParse(Post, adapter.read(file)[0]!).output).toEqual({
    title: [text("Marmot **Ridge** at dawn")],
    summary: [text("# Not one line")],
  });
  const [block] = adapter.read(file, { blocks: [Post] });
  expect(m.safeParse(Post, block!)).toEqual({
    success: true,
    // What is not one paragraph stays the text it was written as.
    output: {
      title: [text("Marmot "), strong, text(" at dawn")],
      summary: [text("# Not one line")],
    },
    issues: [],
    pending: [],
  });
  expect(m.write(Post, { title: [text("Marmot "), strong, text(" at dawn")] }, { adapter })).toBe(
    "---\ntitle: Marmot **Ridge** at dawn\n---\n\n\n",
  );
});
