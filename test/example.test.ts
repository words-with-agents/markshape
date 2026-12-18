// `examples/basic` as the README and the docs show it: the exact output of the built bin there.
// A change here changes those pages. Needs `pnpm build` and `pnpm install` first.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";

const cli = join(import.meta.dirname, "../dist/cli.mjs");
const example = join(import.meta.dirname, "../examples/basic");

const noColon =
  'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".';

function run(env: Record<string, string>, ...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: example,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("`markshape` names the stat with no colon, for a person", () => {
  expect(run({})).toEqual({
    status: 1,
    stdout: `✖ 1 error in 3 files, 4 blocks\n\nerror entry-separator  docs/trails.md:5  ${noColon}\n`,
    stderr: "",
  });
});

test("`markshape` puts the verdict on line 1 for a coding agent", () => {
  expect(run({ CLAUDECODE: "1" }, "docs/**/*.md")).toEqual({
    status: 1,
    stdout: `markshape: failed. 1 error in 1 file, 2 blocks.\nerror entry-separator docs/trails.md:5 ${noColon}\n`,
    stderr: "",
  });
});

test("`markshape --json` prints the report", () => {
  expect(run({}, "--json")).toEqual({
    status: 1,
    stdout: `{
  "schema": "markshape/report@1",
  "files": 3,
  "blocks": 4,
  "issues": [
    {
      "code": "entry-separator",
      "message": "trail-card \\"Marmot Ridge\\", stats item 2: \\"Climb 320 m\\" has no colon. Write it as \\"Climb: 320 m\\".",
      "path": [
        "stats",
        1
      ],
      "block": "trail-card",
      "file": "docs/trails.md",
      "line": 5
    }
  ]
}
`,
    stderr: "",
  });
});

test("the route guide and the skill file pass", () => {
  expect(run({}, "routes/*.md", "skills/*/SKILL.md")).toEqual({
    status: 0,
    stdout: "✔ no problems in 2 files, 2 blocks\n",
    stderr: "",
  });
});

test("`markshape prompt` prints the instructions of every schema", () => {
  expect(run({}, "prompt")).toEqual({
    status: 0,
    stdout: `✔ no problems

### \`::trail-card\`
Trail name, then one stat per line as Label: value.
Props: \`href\` (optional URL), \`variant\` (\`"plain"\` | \`"outline"\`, default \`"plain"\`).
Fragments: heading (\`title\`), 1 to 4 bullet items as \`Label: value\` (\`stats\`), optional body (\`body\`).
\`\`\`md
::trail-card{href="/routes/marmot-ridge" variant="outline"}
## Marmot Ridge

- Distance: **8** km
::
\`\`\`

### \`route-guide\`
One route: its name, a short summary, then one row per stage.
Props: \`region\` (text), \`days\` (number), \`difficulty\` (\`"easy"\` | \`"moderate"\` | \`"hard"\`).
Fragments: level 1 heading (\`title\`), paragraph of up to 40 words (\`summary\`), table with the columns \`stage\`, \`distance\` and at least 1 row (\`stages\`), optional body (\`notes\`).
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
`,
    stderr: "",
  });
});

test("an unknown name lists the ones the config has, on stderr for a person", () => {
  expect(run({}, "prompt", "trail-map")).toEqual({
    status: 2,
    stdout: "",
    stderr:
      "✖ markshape.config.ts has no schema named trail-map.\n╰▶ fix: Pass one of: trail-card, route-guide, frontmatter.\n",
  });
});
