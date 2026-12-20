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
    expect(JSON.parse(json.stdout) as Report).toMatchObject({
      schema: REPORT_SCHEMA,
      files: 1,
      blocks: 2,
    });
    expect(JSON.parse(run(example, "--json").stdout)).toMatchObject({ files: 3 });
    expect(run(fixtures, "--version").stdout).toMatch(/^\d+\.\d+\.\d+\S*\n$/);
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
    ["no config", {}, "No markshape.config.ts"],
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

  test("prompt subcommand prints schemas and exits 2 on unknown names", () => {
    const one = run(example, "prompt", "trail-card");
    expect(one.status).toBe(0);
    expect(one.stdout).toContain("### `::trail-card`");
    expect(run(fixtures, "prompt").stdout).toContain("### `faq`");
    expect(run(fixtures, "prompt", "nope", "--format", "agent")).toEqual({
      status: 2,
      stdout:
        "markshape prompt: failed. markshape.config.ts has no schema named nope.\nfix: Pass one of: trail-card, faq, frontmatter.\n",
    });
  });
});
