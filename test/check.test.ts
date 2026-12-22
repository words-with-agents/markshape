import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vite-plus/test";
import { FailureError } from "readerly";
import { check, findFiles, readConfig } from "../src/check.ts";
import { block, heading, richText, string, text } from "../src/index.ts";
import type { Adapter } from "../src/types.ts";

const scratch = mkdtempSync(join(tmpdir(), "markshape-check-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

test.each([
  ["trail-card", ":: TrailCard"],
  ["foo--bar", "::foo__bar"],
])("checks %s even when the opener is written as %s", async (name, opener) => {
  const schema = block(name, { props: { title: string() } });
  const config = readConfig({ blocks: [schema] }, "test");
  const report = await check(config, ["page.md"], ".", () => `${opener}\n::`);
  expect(report.blocks).toBe(1);
  expect(report.issues).toHaveLength(1);
});

test("ignores fence openers inside backtick and tilde code blocks when pairing line numbers", async () => {
  const Card = block("trail-card", { props: { title: string() } });
  const config = readConfig({ blocks: [Card] }, "test");
  const source = [
    "```md",
    "::trail-card",
    "::",
    "```",
    "~~~md",
    "::trail-card",
    "::",
    "~~~",
    "::trail-card",
    "::",
  ].join("\n");

  const report = await check(config, ["page.md"], ".", () => source);
  expect(report.blocks).toBe(1);
  expect(report.issues).toHaveLength(1);
  expect(report.issues[0]?.line).toBe(9);
});

test("findFiles excludes node_modules and .git, sorts paths, and fails with exit 2 when nothing matches", () => {
  const dir = mkdtempSync(join(scratch, "glob-"));
  mkdirSync(join(dir, "docs/nested"), { recursive: true });
  mkdirSync(join(dir, "node_modules/pkg"), { recursive: true });
  mkdirSync(join(dir, ".git"), { recursive: true });
  writeFileSync(join(dir, "docs/z.md"), "# Z\n");
  writeFileSync(join(dir, "docs/nested/a.md"), "# A\n");
  writeFileSync(join(dir, "node_modules/pkg/README.md"), "# Ignored\n");
  writeFileSync(join(dir, ".git/NOTE.md"), "# Ignored\n");

  expect(findFiles(dir, ["**/*.md"])).toEqual(["docs/nested/a.md", "docs/z.md"]);

  let caught: unknown;
  try {
    findFiles(dir, ["missing/**/*.md"]);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(FailureError);
  expect((caught as FailureError).failure.exitCode).toBe(2);
  expect((caught as FailureError).message).toContain("No file matches missing/**/*.md");
});

test("sorts per-file issues by line across whole-file and block rules and honors per-rule adapters", async () => {
  const Page = block("page", {
    fragments: {
      title: heading(text(), { depth: 1 }),
      body: richText(),
    },
  });
  const Card = block("trail-card", { props: { title: string() } });
  const customAdapter: Adapter = {
    name: "custom-page",
    read: () => [
      {
        name: "page",
        props: {},
        children: [["h2", {}, "Late"]],
        line: 12,
      },
    ],
    write: () => "",
  };
  const config = readConfig(
    {
      blocks: [Card],
      files: { "*.md": { schema: Page, adapter: customAdapter } },
    },
    "test",
  );
  const source = "\n\n::trail-card\n::\n";
  const report = await check(config, ["doc.md"], ".", () => source);
  expect(report.blocks).toBe(2);
  expect(report.issues.map((issue) => issue.line)).toEqual([3, 12]);
});
