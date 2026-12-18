---
title: Command line
description: The markshape command checks Markdown files against the schemas in markshape.config.ts and prints block instructions for agents.
navigation.order: 5
icon: i-lucide-terminal
---

The `markshape` command checks the Markdown files of a project against its schemas and prints the instructions of its blocks. It reads the schemas from `markshape.config.ts`.

Every output on this page is a run in [`examples/basic`](https://github.com/words-with-agents/markshape/tree/main/examples/basic), a project with one fence schema, one whole-file schema and one skill file.

## Check a project

With no argument the command checks every `**/*.md` under the current folder. The second stat of a card in `docs/trails.md` has no colon:

```txt
$ npx markshape
✖ 1 error in 3 files, 4 blocks

error entry-separator  docs/trails.md:5  trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

Each issue is one line: its [code](/guide/issues#codes), the file and line, then the sentence [`safeParse`](/guide/issues#the-message) returns. The command exits with 1.

The output goes through [readerly](https://github.com/words-with-agents/readerly), which shapes it for who reads it. A coding agent gets the verdict on line 1 and no decoration:

```txt
$ npx markshape "docs/**/*.md"
markshape: failed. 1 error in 1 file, 2 blocks.
error entry-separator docs/trails.md:5 trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

In GitHub Actions each issue is also an `::error` line, which GitHub shows on the pull request diff. When every file passes, the command prints one line and exits with 0:

```txt
$ npx markshape "routes/*.md" "skills/*/SKILL.md"
✔ no problems in 2 files, 2 blocks
```

## The config

The command loads `markshape.config.ts` from the current folder. Node.js runs the file with its own type stripping, so it needs no build step. `defineConfig` returns the object it was given and types it.

```ts [markshape.config.ts]
import * as m from "markshape";

export const TrailCard = m.block("trail-card", { /* props and fragments */ });
export const RouteGuide = m.block("route-guide", { /* props and fragments */ });
export const Skill = m.frontmatter({ /* props */ });

export default m.defineConfig({
  blocks: [TrailCard],
  files: {
    "routes/*.md": RouteGuide,
    "skills/*/SKILL.md": Skill,
  },
});
```

| Key | Holds | Checked as |
| --- | --- | --- |
| `blocks` | schemas of Comark fences | every fence whose name a schema has, in every file. A fence with another name is ignored |
| `files` | a schema per glob | each matching file as a whole, read with the [Markdown adapter](/integrations/markdown): front matter as props, the body as fragments |

A `files` entry can be `{ schema, split: "h2" }`, which checks one block per `##` section. A schema from [`m.frontmatter`](/integrations/frontmatter) checks the YAML and ignores the body. The keys of `files` and the globs are read from the current folder. `comark` is loaded only when the config has `blocks` and no `adapter`.

`adapter` chooses what reads the files. With `adapter: comark()`, each schema of `files` reads its file as [a whole Comark page](/integrations/comark#a-whole-page), with the fences as nested blocks:

```ts [markshape.config.ts]
import * as m from "markshape";
import { comark } from "markshape/comark";

export default m.defineConfig({
  adapter: comark(),
  blocks: [Hero, Tip],
  files: { "content/**/*.md": Page },
});
```

A fence the page's schema read is reported once, by the page and at the line of the fence. One it did not read, such as a `tip` in the prose, is still checked by `blocks`. To read only some files this way, give the entry its own adapter: `{ schema: Page, adapter: comark() }`.

## Check files

```txt
markshape [...globs] [--config <path>] [--json]
```

| Argument | Default | What it does |
| --- | --- | --- |
| `globs` | `"**/*.md"` | the files to check. `node_modules` is skipped |
| `--config <path>` | `markshape.config.ts` in the current folder | loads another config file |
| `--json` | off | prints a report as JSON and nothing else |
| `--format <name>` | chosen by readerly | `text` for a person, `agent`, `json` or `jsonl` |
| `--version` | | prints the version |
| `--help` | | prints the usage |

## Lines

A whole file read through `files` has a line on every node, so an issue names the line of the list item or the table row. The Comark parser gives no lines, so for a fence the command names the line of its opening `::name`: `docs/trails.md:5` above is the line of `::trail-card`, and the stat is six lines below. It pairs the fences and the openers of one name in order, and leaves the line off when their counts differ.

## The JSON report

`--json` prints one object of the type `Report`, exported with its schema id from `markshape/schema`.

```txt
$ npx markshape --json
{
  "schema": "markshape/report@1",
  "files": 3,
  "blocks": 4,
  "issues": [
    {
      "code": "entry-separator",
      "message": "trail-card \"Marmot Ridge\", stats item 2: \"Climb 320 m\" has no colon. Write it as \"Climb: 320 m\".",
      "path": [
        "stats",
        1
      ],
      "block": "trail-card",
      "label": "Marmot Ridge",
      "where": "stats item 2",
      "problem": "\"Climb 320 m\" has no colon.",
      "fix": "Write it as \"Climb: 320 m\".",
      "received": "Climb 320 m",
      "file": "docs/trails.md",
      "line": 5
    }
  ]
}
```

```ts
import { REPORT_SCHEMA, type Report } from "markshape/schema";
// REPORT_SCHEMA is "markshape/report@1"
```

| Field | Type | Holds |
| --- | --- | --- |
| `schema` | `"markshape/report@1"` | the id to check before trusting a field |
| `files` | `number` | files read |
| `blocks` | `number` | blocks checked against a schema |
| `issues` | `Issue[]`, each with a `file` | every issue, with the [fields of an issue](/guide/issues#an-issue) |

The number in the id changes only when a field changes meaning or goes away. A run that cannot start prints `{ schema, status: "failed", error: { message, fix } }` and has no `issues`.

## Print instructions

```txt
markshape prompt [...names] [--config <path>]
```

With a name, the command prints the instructions of that schema, the text [`prompt()`](/guide/prompt) returns:

````txt
$ npx markshape prompt trail-card
✔ no problems

### `::trail-card`
Trail name, then one stat per line as Label: value.
Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).
Fragments, in this order: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).
```md
::trail-card{href="/routes/marmot-ridge" variant="outline"}
## Marmot Ridge

- Distance: **8** km
::
```
````

With no name it prints every schema of `blocks` and `files`. A schema of `files` is printed as a plain Markdown file, with its props as front matter. A name no schema has stops the command with exit code 2:

```txt
$ npx markshape prompt trail-map
✖ markshape.config.ts has no schema named trail-map.
╰▶ fix: Pass one of: trail-card, route-guide, frontmatter.
```

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | no issues |
| `1` | at least one issue |
| `2` | the command could not run: no config, a config it cannot read, no file matched, an unknown option or schema name |

Every exit with 2 has a `fix:` line. This is a folder with no config:

```txt
$ npx markshape
✖ No markshape.config.ts in /tmp/empty.
╰▶ fix: Create markshape.config.ts with `export default defineConfig({ blocks: [...] })`, or pass --config <path>.
```

## The skill

The package ships [`skills/markshape/SKILL.md`](https://github.com/words-with-agents/markshape/blob/main/skills/markshape/SKILL.md), a skill for coding agents. It tells the agent to run `markshape prompt <name>` before it writes a block and `markshape` after, and to apply the fix each sentence names until the command exits with 0. [For agents](/guide/agents) has the same loop with the library.

## Next

- [For agents](/guide/agents), run the check in an agent loop
- [Issues](/guide/issues), read the sentences the command prints
- [Plain Markdown](/integrations/markdown), see how `files` are read
