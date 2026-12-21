import { readFileSync } from "node:fs";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import { paragraph, text, withoutLines } from "./nodes.ts";

const source = readFileSync(new URL("fixtures/skill.md", import.meta.url), "utf8");
const adapter = markdown({ name: "frontmatter" });

test("reads YAML front matter, ignores body, handles CRLF/empty, and round-trips", () => {
  const [block] = adapter.read(source, { file: "SKILL.md" });
  expect(block).toMatchObject({
    name: "frontmatter",
    file: "SKILL.md",
    line: 1,
    props: {
      name: "trail-notes",
      description: "Use when writing a trail card.",
      tags: ["hiking", "maps"],
      draft: false,
    },
  });
  expect(adapter.read(source.replaceAll("\n", "\r\n"))[0]?.props).toEqual(block?.props);
  expect(adapter.read("# No front matter\n")[0]?.props).toEqual({});
  expect(adapter.read(adapter.write(block!))[0]?.props).toEqual(block?.props);

  const Skill = m.frontmatter({ name: m.string(), description: m.string() }, { loose: true });
  expect(m.safeParse(Skill, block!).output).toEqual({
    name: "trail-notes",
    description: "Use when writing a trail card.",
  });
  expect(
    m.safeParse(m.frontmatter({ name: m.string(), description: m.string() }), block!).issues,
  ).toHaveLength(2);
});

test("block with props alone keeps body, and richText frontmatter props parse inline Markdown", () => {
  const Post = m.block("post", { props: { name: m.string(), tags: v.array(v.string()) } });
  const parsed = m.safeParse(
    Post,
    markdown({ name: "post" }).read("---\nname: a\ntags: [x]\n---\n\nBring water.\n")[0]!,
  );
  expect(withoutLines(parsed.output.body ?? [])).toEqual([paragraph(text("Bring water."))]);

  const Rich = m.frontmatter({ title: m.richText(), summary: m.optional(m.richText()) });
  const file = "---\ntitle: Marmot **Ridge**\nsummary: '# Not one line'\n---\n";
  expect(m.safeParse(Rich, adapter.read(file, { blocks: [Rich] })[0]!).output).toEqual({
    title: [text("Marmot "), ["strong", {}, text("Ridge")]],
    summary: [text("# Not one line")],
  });
});
