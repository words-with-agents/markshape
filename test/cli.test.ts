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
    ["export const blocks = []", "no default export"],
    ["export default {}", "names no schema"],
    ["export default {blocks:[1]}", "not a list of block schemas"],
    ['export default {files:{"*.md":1}}', "not a schema"],
    ["export default {adapter:1,blocks:[]}", "not an adapter"],
    ['throw Error("boom")', "did not load: boom"],
    [
      `export { default } from ${JSON.stringify(join(fixtures, "markshape.config.ts"))}`,
      "No file matches",
    ],
  ])("exits 2 and names the fix for %s", (source, reason) => {
    const dir = folder({ "markshape.config.ts": source });
    const { status, stdout } = run(dir, "--format", "agent");
    expect(status).toBe(2);
    expect(stdout).toContain(reason);
    expect(stdout).toContain("fix:");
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

test("prompt names every schema or just the one requested", () => {
  const shared = run(fixtures, "prompt", "trail-card");
  expect(shared.stdout).toContain("### `::trail-card`");
  expect(shared.stdout).toContain("### `trail-card`");
  const all = run(example, "prompt");
  expect(all.status).toBe(0);
  for (const name of ["trail-card", "route-guide", "frontmatter"]) {
    const one = run(example, "prompt", name);
    expect(one.status).toBe(0);
    expect(all.stdout).toContain(one.stdout.slice(one.stdout.indexOf("###")).trim());
  }
});
test("an unknown name exits 2 and lists the known ones", () => {
  expect(run(fixtures, "prompt", "trail-map", "--format", "agent")).toEqual({
    status: 2,
    stdout:
      "markshape prompt: failed. markshape.config.ts has no schema named trail-map.\nfix: Pass one of: trail-card, faq, frontmatter.\n",
  });
});
test("--version prints the version of package.json", () => {
  expect(run(fixtures, "--version").stdout).toMatch(/^\d+\.\d+\.\d+\S*\n$/);
});
