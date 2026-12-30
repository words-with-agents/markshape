---
title: Command line
description: The markshape command checks Markdown files against the schemas in markshape.config.ts and prints block instructions for agents.
navigation.order: 5
icon: i-lucide-terminal
---

`markshape` checks Markdown files against schemas in `markshape.config.ts` and prints agent instructions. Outputs below come from [`examples/basic`](https://github.com/words-with-agents/markshape/tree/main/examples/basic).

## Check a project

With no argument, `markshape` checks `**/*.md` (skipping `node_modules`). Each issue prints its [code](/guide/issues#codes), file, line and [`safeParse`](/guide/issues#the-message) sentence (exit 1):

```txt
$ npx markshape
✖ 1 error in 3 files, 4 blocks

error entry-separator  docs/trails.md:5  trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

Output is formatted by [readerly](https://github.com/words-with-agents/readerly): coding agents receive line-1 verdicts without decoration, and GitHub Actions gets `::error` annotations:

```txt
$ npx markshape "docs/**/*.md"
markshape: failed. 1 error in 1 file, 2 blocks.
error entry-separator docs/trails.md:5 trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

```txt
$ npx markshape "routes/*.md" "skills/*/SKILL.md"
✔ no problems in 2 files, 2 blocks
```

## The config

Node loads `markshape.config.ts` with native type stripping. Import the schemas from your project.

```ts [markshape.config.ts]
import * as m from "markshape";
import { TrailCard, RouteGuide, Skill } from "./schemas.ts";

export default m.defineConfig({
  blocks: [TrailCard],
  files: { "routes/*.md": RouteGuide, "skills/*/SKILL.md": Skill },
});
```

| Key | Holds | Checked as |
| --- | --- | --- |
| `blocks` | schemas of Comark fences | every fence whose name a schema has, in every file. A fence with another name is ignored |
| `files` | a schema per glob | each matching file as a whole, read with the [Markdown adapter](/integrations/markdown): front matter as props, the body as fragments |

Set `adapter: comark()` from `markshape/comark` for all files or use `{ schema: Page, adapter: comark() }` for one glob. A [Comark page](/integrations/comark#a-whole-page) reports each fence it reads once. `blocks` checks the remaining fences.

## Check files

```txt
markshape [...globs] [--config <path>] [--json] [--format text|agent|json|jsonl] [--version] [--help]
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

Files read with the Markdown adapter carry `attrs.$.start` per node (exact item or row lines). Because Comark gives no positions, fences report the line of their opening `::name` (omitted if opener and fence counts differ).

## The JSON report

`--json` prints a `Report` (`REPORT_SCHEMA = "markshape/report@1"` from `markshape/schema`) with `files`, `blocks` and `issues` (or `{ schema, status: "failed", error: { message, fix } }` when unable to run). The number in the id changes only when a field changes meaning or goes away:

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

## Print instructions

`markshape prompt [...names] [--config <path>]` prints [`prompt()`](/guide/prompt) for named schemas (or all `blocks` and `files`; `files` schemas format with front matter):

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

## Exit codes

Exit `0` = no issues, `1` = issues found, `2` = cannot run (missing/broken config, no files matched, unknown flag or schema name). Every exit `2` prints a `fix:` line:

```txt
$ npx markshape prompt trail-map
✖ markshape.config.ts has no schema named trail-map.
╰▶ fix: Pass one of: trail-card, route-guide, frontmatter.
```

```txt
$ npx markshape
✖ No markshape.config.ts in /tmp/empty.
╰▶ fix: Create markshape.config.ts like the one in https://github.com/words-with-agents/markshape#use, then run `npx markshape`. Or pass --config <path>.
```

## The skill

The package ships [`skills/markshape/SKILL.md`](https://github.com/words-with-agents/markshape/blob/main/skills/markshape/SKILL.md) so coding agents run `markshape prompt` before editing and `markshape` until exit `0`.

## Next

- [For agents](/guide/agents), run the check in an agent loop
- [Issues](/guide/issues), read the sentences the command prints
- [Plain Markdown](/integrations/markdown), see how `files` are read
