import { readFileSync } from "node:fs";

import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";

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
