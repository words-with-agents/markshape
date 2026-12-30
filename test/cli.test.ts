import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { REPORT_SCHEMA, type Report } from "../src/schema.ts";

const cli = join(import.meta.dirname, "../dist/cli.mjs");
const fixtures = join(import.meta.dirname, "fixtures");
const scratch = mkdtempSync(join(realpathSync(tmpdir()), "markshape-cli-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const run = (cwd: string, ...args: string[]) => {
  const { status, stdout } = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
  return { status, stdout };
};
const folder = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(scratch, "case-"));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
};

/** The config in the README, which the CLI points at when there is none. */
const readme = /Define schemas in `markshape\.config\.ts`:\n\n```ts\n([\s\S]+?)```/.exec(
  readFileSync(join(import.meta.dirname, "../README.md"), "utf8"),
)![1]!;

describe("markshape CLI", () => {
  test("checks fixtures, emits JSON report, exits 0 on clean files, and prints version", () => {
    const failed = run(fixtures);
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain("✖ 5 errors in 4 files, 5 blocks");

    expect(run(fixtures, "faq.md")).toEqual({
      status: 0,
      stdout: "✔ no problems in 1 file, 1 block\n",
    });

    const json = run(fixtures, "*.comark.md", "--json");
    expect(json.status).toBe(1);
    expect((JSON.parse(json.stdout) as Report).schema).toBe(REPORT_SCHEMA);
    expect(run(fixtures, "--version").stdout).toMatch(/^\d+\.\d+\.\d+\S*\n$/);
    for (const flags of [["--json"], ["--format", "agent"], ["--config", "markshape.config.ts"]]) {
      const version = run(fixtures, "--version", ...flags);
      expect(version.status, flags.join(" ")).toBe(0);
      expect(version.stdout).toMatch(/^\d+\.\d+\.\d+\S*\n$/);
    }
    for (const flag of ["--help", "-h"]) {
      const help = run(fixtures, flag);
      expect(help.status).toBe(0);
      expect(help.stdout).toContain("Usage:\n  markshape [...globs]");
    }
    expect(run(fixtures, "--help", "--unknown").status).toBe(2);
  });

  test("pairs fence opener lines and reads Comark pages once", () => {
    const built = join(import.meta.dirname, "../dist");
    const dir = folder({
      "markshape.config.ts": [
        `import * as m from ${JSON.stringify(join(built, "index.mjs"))};`,
        `import { comark } from ${JSON.stringify(join(built, "comark.mjs"))};`,
        'const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });',
        'const Tip = m.block("tip", { props: { to: m.string() } });',
        'const Page = m.block("page", { props: { title: m.string() }, fragments: { hero: Hero, body: m.richText() } });',
        "export default m.defineConfig({ blocks: [Hero, Tip], adapter: comark(), files: { '*.md': Page } });",
      ].join("\n"),
      "index.md": "---\ntitle: Home\n---\n\n::hero\n## Wrong\n::\n\n::tip\n::\n",
    });
    const out = run(dir);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("✖ 2 errors in 1 file, 2 blocks");
    expect(out.stdout).toContain("index.md:5");
    expect(out.stdout).toContain("index.md:9");
  });

  test.each<[string, Record<string, string>, string]>([
    [
      "no default export",
      { "markshape.config.ts": "export const x = 1;\n" },
      "has no default export",
    ],
    ["empty config", { "markshape.config.ts": "export default {};\n" }, "names no schema"],
    [
      "bad blocks",
      { "markshape.config.ts": 'export default { blocks: ["x"] };\n' },
      "not a list of block schemas",
    ],
    [
      "bad files",
      { "markshape.config.ts": 'export default { files: { "*.md": "x" } };\n' },
      "not a schema",
    ],
    [
      "bad adapter",
      { "markshape.config.ts": 'export default { adapter: "x", blocks: [] };\n' },
      "not an adapter",
    ],
    [
      "throwing config",
      { "markshape.config.ts": 'throw new Error("boom");\n' },
      "did not load: boom",
    ],
  ])("exits 2 for %s", (_, files, expected) => {
    const res = run(folder(files), "--format", "agent");
    expect(res.status).toBe(2);
    expect(res.stdout).toContain(expected);
  });

  test("a bare call with no config here gives the command that uses the one above", () => {
    const root = folder({ "docs.md": "# Trails\n" });
    const built = JSON.stringify(join(import.meta.dirname, "../dist/index.mjs"));
    const config = readme.replace('"markshape"', built);
    writeFileSync(join(root, "markshape.config.ts"), config);
    const below = join(root, "docs/guide");
    mkdirSync(below, { recursive: true });
    // The shell runs the printed command as a person would paste it, with this build as `npx`.
    const shell = (command: string) =>
      spawnSync("sh", ["-c", `npx() { shift; "${process.execPath}" "${cli}" "$@"; }; ${command}`], {
        cwd: below,
        encoding: "utf8",
        env: { PATH: process.env.PATH },
      });
    const { status, stderr } = shell("npx markshape");
    expect(status).toBe(2);
    const command = /`(.+)`/.exec(stderr)![1]!;
    expect(command).toBe("cd ../.. && npx markshape");
    expect(shell(command)).toMatchObject({
      status: 0,
      stdout: "✔ no problems in 1 file, 0 blocks\n",
    });

    for (const args of ["prompt trail-card", "'*.md'", "--json"]) {
      const other = shell(`npx markshape ${args}`);
      expect(other.status).toBe(2);
      expect(other.stdout + other.stderr).not.toContain("cd ..");
    }
  });

  test("says to install the dependencies only when Node cannot find a package", () => {
    const fix = (config: string) => {
      const { status, stdout } = run(
        folder({ "markshape.config.ts": config }),
        "--format",
        "agent",
      );
      expect(status).toBe(2);
      return stdout;
    };
    const missing = fix('import "@trails/not-installed/blocks";\n');
    expect(missing).toMatch(
      /Cannot find package '@trails\/not-installed' imported from .+config\.ts/,
    );
    expect(missing).toContain("fix: Install the project's dependencies.");
    for (const config of [
      "throw new Error(\"Cannot find package 'example'\");\n",
      'import "./missing.ts";\n',
    ]) {
      expect(fix(config)).toContain("fix: Run `node markshape.config.ts`");
    }
  });

  test("a schema that is a fence and a whole file is printed both ways", () => {
    const { status, stdout } = run(fixtures, "prompt", "trail-card");

    expect(status).toBe(0);
    expect(stdout).toContain("### `::trail-card`\n");
    expect(stdout).toContain("### `trail-card`\n");
    expect(stdout).toContain("---\nhref: /routes/marmot-ridge\nvariant: outline\n---");
  });

  test("prints every schema with no name, including sections and frontmatter", () => {
    const { status, stdout } = run(fixtures, "prompt");

    expect(stdout).toContain("### `::trail-card`\n");
    expect(stdout).toContain(
      "### `faq`\nFragments, in this order: level 1 heading (`title`), paragraph (`intro`), any number of `question` sections, each opened by its level 2 heading (`questions`).\nInside each `question` section:\nFragments, in this order: level 2 heading (`title`), body (`answer`).",
    );
    expect(stdout).toContain("### `frontmatter`\nProps: `name` (text), `description` (text).");
    expect(status).toBe(0);
  });

  test("emits markshape/prompt@1 JSON for prompt --json and exits 2 for missing --config or unmatched globs", () => {
    const promptJson = run(fixtures, "prompt", "frontmatter", "--json");
    expect(promptJson.status).toBe(0);
    const parsed = JSON.parse(promptJson.stdout) as { schema: string; prompt: string };
    expect(parsed.schema).toBe("markshape/prompt@1");
    expect(parsed.prompt).toContain("### `frontmatter`");

    const missingConfig = run(fixtures, "--config", "does-not-exist.ts", "--format", "agent");
    expect(missingConfig.status).toBe(2);
    expect(missingConfig.stdout).toContain("No does-not-exist.ts in");
    expect(missingConfig.stdout).toContain("Pass the path of an existing config to --config.");

    const unmatched = run(fixtures, "no-such-folder/**/*.md", "--format", "agent");
    expect(unmatched.status).toBe(2);
    expect(unmatched.stdout).toContain("No file matches no-such-folder/**/*.md");
  });
});
