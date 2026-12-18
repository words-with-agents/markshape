import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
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
