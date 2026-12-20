// `examples/basic` as the README and the docs show it: the exact output of the built bin there.
// A change here changes those pages. Needs `pnpm build` and `pnpm install` first.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";

const cli = join(import.meta.dirname, "../dist/cli.mjs");
const example = join(import.meta.dirname, "../examples/basic");

function run(env: Record<string, string>, ...args: string[]) {
  return runIn(example, env, ...args);
}

function runIn(cwd: string, env: Record<string, string>, ...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** What the bin prints in a folder with no config. The pages show the folder as `/tmp/empty`. */
function inEmptyFolder(): string {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "markshape-empty-"));
  try {
    const result = runIn(dir, {});
    expect(result).toMatchObject({ status: 2, stdout: "" });
    return result.stderr.replaceAll(dir, "/tmp/empty");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the README and the docs paste these outputs as the bin prints them", () => {
  const page = (path: string): string =>
    readFileSync(join(import.meta.dirname, "..", path), "utf8");
  const readme = page("README.md");
  const commandLine = page("docs/content/integrations/cli.md");
  const agents = page("docs/content/guide/agents.md");
  const person = `$ npx markshape\n${run({}).stdout}`;

  for (const text of [readme, commandLine, agents]) expect(text).toContain(person);
  expect(readme).toContain(
    readFileSync(join(example, "docs/trails.md"), "utf8").split("\n").slice(4, 12).join("\n"),
  );
  for (const [command, output] of [
    ['npx markshape "docs/**/*.md"', run({ CLAUDECODE: "1" }, "docs/**/*.md").stdout],
    [
      'npx markshape "routes/*.md" "skills/*/SKILL.md"',
      run({}, "routes/*.md", "skills/*/SKILL.md").stdout,
    ],
    ["npx markshape --json", run({}, "--json").stdout],
    ["npx markshape prompt trail-card", run({}, "prompt", "trail-card").stdout],
    ["npx markshape prompt trail-map", run({}, "prompt", "trail-map").stderr],
    ["npx markshape", inEmptyFolder()],
  ]) {
    expect(commandLine).toContain(`$ ${command}\n${output}`);
  }
});
