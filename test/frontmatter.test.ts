import { readFileSync } from "node:fs";
import { fromMarkdown } from "mdast-util-from-markdown";
import * as v from "valibot";
import { expect, test, vi } from "vite-plus/test";
import { check, readConfig } from "../src/check.ts";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import type { Block } from "../src/types.ts";
import { paragraph, text, withoutLines } from "./nodes.ts";

vi.mock("mdast-util-from-markdown", { spy: true });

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

const Title = m.frontmatter({ title: m.string() });

test("check parses the body for the label of an issue, and never for a file without one", async () => {
  const files: Record<string, string> = {
    "good.md": "---\ntitle: Good\n---\n\n# Marmot Ridge\n",
    // The heading is told from the text only by a definition further down.
    "bad.md":
      "---\ntitle: Bad\ntags: [x]\n---\n\n```md\n# Code\n```\n\n# [Marmot] Ridge\n\n[Marmot]: /m\n",
    "titled.md": "---\ntitle: Bad\ntags: [x]\n---\n\nNo heading.\n",
    "malformed.md": "---\ntitle Good\n---\n\n# Hut\n",
  };
  const run = (names: string[]) =>
    check(readConfig({ files: { "*.md": Title } }, "test"), names, ".", (file) => files[file]!);

  vi.mocked(fromMarkdown).mockClear();
  expect(await run(["good.md"])).toMatchObject({ blocks: 1, issues: [] });
  expect(fromMarkdown).not.toHaveBeenCalled();

  const { issues } = await run(Object.keys(files));
  expect(fromMarkdown).toHaveBeenCalledTimes(3);
  expect(issues.map(({ file, line, label, code }) => [file, line, label, code])).toEqual([
    ["bad.md", 1, "Marmot Ridge", "prop-unknown"],
    ["titled.md", 1, "Bad", "prop-unknown"],
    ["malformed.md", 1, "Hut", "prop-missing"],
  ]);
});

test("a file read for a front matter schema is the block a plain read gives, however it is used", () => {
  const plain = adapter.read(source, { file: "SKILL.md" })[0]!;
  const read = (): Block => adapter.read(source, { file: "SKILL.md", whole: Title })[0]!;

  expect(plain.children.length).toBeGreaterThan(0);
  expect(JSON.stringify(read())).toBe(JSON.stringify(plain));
  expect({ ...read() }).toEqual(plain);
  expect(structuredClone(read())).toEqual(plain);
  expect(adapter.write(read())).toBe(adapter.write(plain));

  // Its nodes are keyed by identity, so a second read must give the same ones.
  const block = read();
  expect(block.children).toBe(block.children);
  block.children = [paragraph(text("New."))];
  expect(block.children).toEqual([paragraph(text("New."))]);
});
