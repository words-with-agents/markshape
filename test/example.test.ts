// Exact output of the built bin in `examples/basic`, as pasted in README.md and the docs.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";

const cli = join(import.meta.dirname, "../dist/cli.mjs");
const example = join(import.meta.dirname, "../examples/basic");
const noColon =
  'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".';

function runIn(cwd: string, env: Record<string, string>, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });
  return { status, stdout, stderr };
}

const run = (env: Record<string, string>, ...args: string[]) => runIn(example, env, ...args);

const trailCardPrompt = `### \`::trail-card\`
Trail name, then one stat per line as Label: value.
Props: \`href\` (optional URL), \`variant\` (\`"plain"\` | \`"outline"\`, default \`"plain"\`).
Fragments, in this order: heading (\`title\`), 1 to 4 bullet items as \`Label: value\` (\`stats\`), optional body (\`body\`).
\`\`\`md
::trail-card{href="/routes/marmot-ridge" variant="outline"}
## Marmot Ridge

- Distance: **8** km
::
\`\`\`
`;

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

test("check: person, coding agent, passing globs, and --json outputs", () => {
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
  expect(run({}, "--json")).toEqual({
    status: 1,
    stdout: `${JSON.stringify(
      {
        schema: "markshape/report@1",
        files: 3,
        blocks: 4,
        issues: [
          {
            code: "entry-separator",
            message: noColon,
            path: ["stats", 1],
            block: "trail-card",
            label: "Marmot Ridge",
            where: "stats item 2",
            problem: '"Climb 320 m" has no colon.',
            fix: 'Write it as "Climb: 320 m".',
            received: "Climb 320 m",
            file: "docs/trails.md",
            line: 5,
          },
        ],
      },
      null,
      2,
    )}\n`,
    stderr: "",
  });
});

test("prompt and cannot-run outputs", () => {
  const allPrompt = `✔ no problems\n\n${trailCardPrompt}
### \`route-guide\`
One route: its name, a short summary, then one row per stage.
Props: \`region\` (text), \`days\` (number), \`difficulty\` (\`"easy"\` | \`"moderate"\` | \`"hard"\`).
Fragments, in this order: level 1 heading (\`title\`), paragraph of up to 40 words (\`summary\`), table with the columns \`stage\`, \`distance\` and at least 1 row (\`stages\`), optional body (\`notes\`).
\`\`\`md
---
region: North valley
days: 1
difficulty: moderate
---

# Marmot Ridge

A ridge walk above the tree line.

| stage | distance |
| --- | --- |
| Car park to the hut | 4 km |

\`\`\`

### \`frontmatter\`
Props: \`name\` (text, matching \`/^[a-z0-9-]+$/\`), \`description\` (text of up to 200 characters).
\`\`\`md
---
name: text
description: text
---
\`\`\`
`;
  expect(run({}, "prompt")).toEqual({ status: 0, stdout: allPrompt, stderr: "" });
  expect(run({}, "prompt", "trail-card")).toEqual({
    status: 0,
    stdout: `✔ no problems\n\n${trailCardPrompt}`,
    stderr: "",
  });
  expect(run({}, "prompt", "trail-map")).toEqual({
    status: 2,
    stdout: "",
    stderr:
      "✖ markshape.config.ts has no schema named trail-map.\n╰▶ fix: Pass one of: trail-card, route-guide, frontmatter.\n",
  });
  expect(inEmptyFolder()).toBe(
    "✖ No markshape.config.ts in /tmp/empty.\n╰▶ fix: Create markshape.config.ts like the one in https://github.com/words-with-agents/markshape#use, then run `npx markshape`. Or pass --config <path>.\n",
  );
});

test("the README and the docs paste these outputs as the bin prints them", () => {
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
