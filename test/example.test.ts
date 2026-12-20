// Pins `examples/basic` CLI outputs pasted into README.md and docs.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";

const cli = join(import.meta.dirname, "../dist/cli.mjs");
const example = join(import.meta.dirname, "../examples/basic");
const noColon =
  'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".';

const runIn = (cwd: string, env: Record<string, string>, ...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });
  return { status, stdout, stderr };
};
const run = (env: Record<string, string>, ...args: string[]) => runIn(example, env, ...args);

function inEmptyFolder(): string {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "markshape-empty-"));
  try {
    const res = runIn(dir, {});
    expect(res).toMatchObject({ status: 2, stdout: "" });
    return res.stderr.replaceAll(dir, "/tmp/empty");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("examples/basic CLI outputs match what README and docs paste", () => {
  expect(run({})).toEqual({
    status: 1,
    stdout: `✖ 1 error in 3 files, 4 blocks\n\nerror entry-separator  docs/trails.md:5  ${noColon}\n`,
    stderr: "",
  });
  expect(run({ CLAUDECODE: "1" }, "docs/**/*.md")).toEqual({
    status: 1,
    stdout: `markshape: failed. 1 error in 1 file, 2 blocks.\nerror entry-separator docs/trails.md:5 ${noColon}\n`,
    stderr: "",
  });
  expect(run({}, "routes/*.md", "skills/*/SKILL.md")).toEqual({
    status: 0,
    stdout: "✔ no problems in 2 files, 2 blocks\n",
    stderr: "",
  });
  expect(run({}, "prompt", "trail-map")).toEqual({
    status: 2,
    stdout: "",
    stderr:
      "✖ markshape.config.ts has no schema named trail-map.\n╰▶ fix: Pass one of: trail-card, route-guide, frontmatter.\n",
  });
  expect(run({}, "prompt")).toMatchObject({ status: 0, stderr: "" });

  const page = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
  const [readme, cliDoc, agentsDoc] = [
    page("README.md"),
    page("docs/content/integrations/cli.md"),
    page("docs/content/guide/agents.md"),
  ];
  const person = `$ npx markshape\n${run({}).stdout}`;
  for (const doc of [readme, cliDoc, agentsDoc]) expect(doc).toContain(person);
  expect(readme).toContain(
    readFileSync(join(example, "docs/trails.md"), "utf8").split("\n").slice(4, 12).join("\n"),
  );
  for (const [cmd, output] of [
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
    expect(cliDoc).toContain(`$ ${cmd}\n${output}`);
  }
});
