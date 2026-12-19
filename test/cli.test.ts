// Scenarios 17 and 18 of SPEC.md. Needs `pnpm build` first: it runs the built bin, as `npx` does.
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { REPORT_SCHEMA, type Report } from "../src/schema.ts";

const cli = join(import.meta.dirname, "../dist/cli.mjs");
const fixtures = join(import.meta.dirname, "fixtures");
const example = join(import.meta.dirname, "../examples/basic");
const scratch = mkdtempSync(join(realpathSync(tmpdir()), "markshape-cli-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** Runs the bin with no agent or CI variable around it, so readerly sees a plain pipe. */
function run(cwd: string, ...args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
  return { status: result.status, stdout: result.stdout };
}

/** A folder with these files, for a run that needs its own config. */
function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(scratch, "case-"));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

describe("markshape [...globs]", () => {
  test("prints one sentence per issue with its file and line, and exits 1", () => {
    const { status, stdout } = run(fixtures);

    expect(stdout).toBe(
      [
        "✖ 5 errors in 4 files, 5 blocks",
        "",
        'error prop-unknown  marmot-ridge.md:1  trail-card "Marmot Ridge", stars: the block has no such prop. Remove it, or use one of href, variant.',
        'error prop-unknown  skill.md:1  frontmatter "Trail notes", tags: the block has no such prop. Remove it, or use one of name, description.',
        'error prop-unknown  skill.md:1  frontmatter "Trail notes", draft: the block has no such prop. Remove it, or use one of name, description.',
        'error prop-unknown  trail-guide.comark.md:5  trail-card "Marmot Ridge", featured: the block has no such prop. Remove it, or use one of href, variant.',
        'error prop-unknown  trail-guide.comark.md:5  trail-card "Marmot Ridge", stars: the block has no such prop. Remove it, or use one of href, variant.',
        "",
      ].join("\n"),
    );
    expect(status).toBe(1);
  });

  test("exits 0 when the files it was given have no issue", () => {
    // The questions are the sections of one block, and the two fences of the Comark file are not in the glob.
    expect(run(fixtures, "faq.md")).toEqual({
      status: 0,
      stdout: "✔ no problems in 1 file, 1 block\n",
    });
  });

  test("--json prints a Report and nothing else", () => {
    const { status, stdout } = run(fixtures, "*.comark.md", "--json");
    const unknown = (prop: string) => ({
      code: "prop-unknown",
      message: `trail-card "Marmot Ridge", ${prop}: the block has no such prop. Remove it, or use one of href, variant.`,
      path: [prop],
      block: "trail-card",
      label: "Marmot Ridge",
      where: prop,
      problem: "the block has no such prop.",
      fix: "Remove it, or use one of href, variant.",
      file: "trail-guide.comark.md",
      line: 5,
    });

    expect(JSON.parse(stdout) as Report).toEqual({
      schema: REPORT_SCHEMA,
      files: 1,
      blocks: 2,
      issues: [unknown("featured"), unknown("stars")],
    });
    expect(status).toBe(1);
  });

  test("gives a fence the line of its opener, a nested one included", () => {
    const dir = folder({
      "markshape.config.ts": `export { default } from ${JSON.stringify(join(fixtures, "markshape.config.ts"))};\n`,
      "cards.md": [
        "```md",
        "::trail-card",
        "::",
        "```",
        "",
        "::tabs",
        ":::trail-card",
        "- Distance: 3 km",
        ":::",
        "::",
        "",
        "::trail-card",
        "## Heron Lake",
        "::",
        "",
      ].join("\n"),
    });
    const report = JSON.parse(run(dir, "--json").stdout) as Report;

    expect(report.issues.map(({ code, path, line }) => ({ code, path, line }))).toEqual([
      { code: "fragment-missing", path: ["title"], line: 7 },
      { code: "fragment-missing", path: ["stats"], line: 12 },
    ]);
  });

  test("leaves the line off when a name's fences cannot be paired with its openers", () => {
    const dir = folder({
      "markshape.config.ts": `export { default } from ${JSON.stringify(join(fixtures, "markshape.config.ts"))};\n`,
      // An opener in an indented code block is not a fence, so there are two openers for one block.
      "cards.md": ["    ::trail-card", "", "::trail-card", "## Heron Lake", "::", ""].join("\n"),
    });
    const report = JSON.parse(run(dir, "--json").stdout) as Report;

    expect(report.issues).toHaveLength(1);
    expect(report.issues[0]).not.toHaveProperty("line");
  });

  test.each([
    [
      "no config",
      {},
      (dir: string) =>
        `markshape: failed. No markshape.config.ts in ${dir}.\nfix: Create markshape.config.ts with \`export default defineConfig({ blocks: [...] })\`, or pass --config <path>.\n`,
    ],
    [
      "a config with no default export",
      { "markshape.config.ts": "export const blocks = [];\n" },
      () =>
        "markshape: failed. markshape.config.ts has no default export.\nfix: Add `export default defineConfig({ blocks: [...] })`.\n",
    ],
    [
      "a config that names no schema",
      { "markshape.config.ts": "export default {};\n" },
      () =>
        "markshape: failed. markshape.config.ts names no schema.\nfix: Add `blocks` for Comark fences or `files` for whole Markdown files.\n",
    ],
    [
      "blocks that are not schemas",
      { "markshape.config.ts": 'export default { blocks: ["trail-card"] };\n' },
      () =>
        "markshape: failed. `blocks` in markshape.config.ts is not a list of block schemas.\nfix: Give it the schemas that `block()` returns, such as `blocks: [TrailCard]`.\n",
    ],
    [
      "a file rule that is not a schema",
      { "markshape.config.ts": 'export default { files: { "*.md": "route-guide" } };\n' },
      () =>
        'markshape: failed. `files["*.md"]` in markshape.config.ts is not a schema.\nfix: Give it a schema or `{ schema, adapter }` for another adapter. `split` was removed: read sections with `sections` on the schema.\n',
    ],
    [
      "an adapter that is not one",
      { "markshape.config.ts": 'export default { adapter: "comark", blocks: [] };\n' },
      () =>
        "markshape: failed. `adapter` in markshape.config.ts is not an adapter.\nfix: Give it what an adapter's function returns, such as `adapter: comark()`.\n",
    ],
    [
      "a config that throws",
      { "markshape.config.ts": 'throw new Error("boom");\n' },
      () =>
        "markshape: failed. markshape.config.ts did not load: boom.\nfix: Run `node markshape.config.ts` to see where it fails.\n",
    ],
    [
      "no file matched",
      {
        "markshape.config.ts": `export { default } from ${JSON.stringify(join(fixtures, "markshape.config.ts"))};\n`,
      },
      (dir: string) =>
        `markshape: failed. No file matches **/*.md in ${dir}.\nfix: Pass a glob that matches your Markdown files, such as \`markshape "docs/**/*.md"\`.\n`,
    ],
  ])("exits 2 and names the fix for %s", (_, files, expected) => {
    const dir = folder(files);

    expect(run(dir, "--format", "agent")).toEqual({ status: 2, stdout: expected(dir) });
  });

  test("exits 2 for an option it does not have, and for a --config that is not there", () => {
    expect(run(fixtures, "--fix", "--format", "agent")).toMatchObject({
      status: 2,
      stdout: expect.stringContaining("fix: Run markshape --help for the options."),
    });
    expect(run(fixtures, "--config", "nope.ts", "--format", "agent")).toEqual({
      status: 2,
      stdout: `markshape: failed. No nope.ts in ${fixtures}.\nfix: Pass the path of an existing config to --config.\n`,
    });
  });

  test("--config loads a config from another folder and checks the files of this one", () => {
    const dir = folder({ "marmot-ridge.md": "## Marmot Ridge\n\n- Distance: 8 km\n" });

    expect(run(dir, "--config", join(fixtures, "markshape.config.ts"))).toEqual({
      status: 0,
      stdout: "✔ no problems in 1 file, 1 block\n",
    });
  });

  test("a failure with --json is a document too", () => {
    const { status, stdout } = run(folder({}), "--json");

    expect(JSON.parse(stdout)).toMatchObject({
      schema: REPORT_SCHEMA,
      status: "failed",
      error: { message: expect.stringContaining("No markshape.config.ts") },
    });
    expect(status).toBe(2);
  });

  // Scenario 51: the page schema reads the hero, so `blocks` does not read it again.
  // The config imports the built package the CLI runs from: a second copy of the sources would keep its own registry of blocks.
  const built = join(import.meta.dirname, "../dist");
  const pages = (adapter: string): Record<string, string> => ({
    "markshape.config.ts": [
      `import * as m from ${JSON.stringify(join(built, "index.mjs"))};`,
      `import { comark } from ${JSON.stringify(join(built, "comark.mjs"))};`,
      'const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });',
      'const Tip = m.block("tip", { props: { to: m.string() } });',
      'const Page = m.block("page", {',
      "  props: { title: m.string() },",
      "  fragments: { hero: Hero, body: m.richText() },",
      "});",
      `export default m.defineConfig({ blocks: [Hero, Tip], ${adapter} });`,
      "",
    ].join("\n"),
    "index.md": [
      "---",
      "title: Home",
      "---",
      "",
      "::hero",
      "## Plan the week",
      "::",
      "",
      "Prose, and a block the page does not read:",
      "",
      "::tip",
      "::",
      "",
    ].join("\n"),
  });

  test.each([
    ["for every file", 'adapter: comark(), files: { "*.md": Page }'],
    ["for one glob", 'files: { "*.md": { schema: Page, adapter: comark() } }'],
  ])("reads a Comark page as one block with `adapter` %s, and each fence once", (_, adapter) => {
    expect(run(folder(pages(adapter)))).toEqual({
      status: 1,
      stdout: [
        "✖ 2 errors in 1 file, 2 blocks",
        "",
        'error fragment-invalid  index.md:5  page "Home", hero, title: the heading is level 2. Write it with #.',
        "error prop-missing  index.md:11  tip, to: the prop is missing. Add it to the block.",
        "",
      ].join("\n"),
    });
  });

  test("skips node_modules under the default glob", () => {
    // The example has `node_modules/markshape`, whose README holds fences of its own.
    expect(JSON.parse(run(example, "--json").stdout)).toMatchObject({ files: 3 });
  });
});

describe("markshape prompt", () => {
  const trailCard = [
    "### `::trail-card`",
    "Trail name, then one stat per line as Label: value.",
    'Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).',
    "Fragments, in this order: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).",
    "```md",
    '::trail-card{href="/routes/marmot-ridge" variant="outline"}',
    "## Marmot Ridge",
    "",
    "- Distance: **8** km",
    "::",
    "```",
  ];

  test("prints the instructions of the block it is given", () => {
    expect(run(example, "prompt", "trail-card")).toEqual({
      status: 0,
      stdout: ["✔ no problems", "", ...trailCard, ""].join("\n"),
    });
  });

  test("a schema that is a fence and a whole file is printed both ways", () => {
    const asFile = [
      "### `trail-card`",
      ...trailCard.slice(1, 4),
      "```md",
      "---",
      "href: /routes/marmot-ridge",
      "variant: outline",
      "---",
      "",
      "## Marmot Ridge",
      "",
      "- Distance: **8** km",
      "",
      "```",
    ];

    expect(run(fixtures, "prompt", "trail-card").stdout).toBe(
      ["✔ no problems", "", ...trailCard, "", ...asFile, ""].join("\n"),
    );
  });

  test("prints every schema with no name, a whole file without the colons", () => {
    const { status, stdout } = run(fixtures, "prompt");

    expect(stdout).toContain(trailCard.join("\n"));
    expect(stdout).toContain(
      "### `faq`\nFragments, in this order: level 1 heading (`title`), paragraph (`intro`), any number of `question` sections, each opened by its level 2 heading (`questions`).\nInside each `question` section:\nFragments, in this order: level 2 heading (`title`), body (`answer`).",
    );
    expect(stdout).toContain("### `frontmatter`\nProps: `name` (text), `description` (text).");
    expect(status).toBe(0);
  });

  test("an unknown name exits 2 and lists the known ones", () => {
    expect(run(fixtures, "prompt", "trail-map", "--format", "agent")).toEqual({
      status: 2,
      stdout:
        "markshape prompt: failed. markshape.config.ts has no schema named trail-map.\nfix: Pass one of: trail-card, faq, frontmatter.\n",
    });
  });
});

test("--version prints the version of package.json", () => {
  expect(run(fixtures, "--version").stdout).toMatch(/^\d+\.\d+\.\d+\S*\n$/);
});
