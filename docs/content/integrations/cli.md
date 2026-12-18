---
title: Command line
description: The markshape command checks Markdown files against the schemas in markshape.config.ts and prints block instructions for agents.
navigation.order: 5
icon: i-lucide-terminal
---

The `markshape` command checks the Markdown files of a project against its schemas and prints the instructions of its blocks. It reads the schemas from a config file.

::note
This page states what the contract in [`SPEC.md`](https://github.com/words-with-agents/markshape/blob/main/SPEC.md) fixes for the command: its arguments, its config and its exit codes. Captured output of real runs is added with the command itself.
::

<!-- markshape:cli-output: replace the note above and add the captured output of `markshape "docs/**/*.md"`, `markshape --json` and `markshape prompt trail-card`, run in examples/basic, once the CLI unit lands. -->

## The config

The command loads `markshape.config.ts` from the current folder. Node.js runs the file with its own type stripping, so it needs no build step. `defineConfig` returns the object it was given and types it.

```ts [markshape.config.ts]
import { defineConfig } from "markshape";
import { TrailCard } from "./trail-card.ts";

export default defineConfig({
  blocks: [TrailCard],
  files: { "trails/*.md": TrailCard },
});
```

| Key | Holds | Checked as |
| --- | --- | --- |
| `blocks` | schemas of Comark fences | every fence whose name a schema has. A fence with another name is ignored |
| `files` | a schema per glob | each matching file as a whole, read with the [Markdown adapter](/integrations/markdown) |

## Check files

```txt
markshape [...globs] [--config <path>] [--json]
```

| Argument | Default | What it does |
| --- | --- | --- |
| `globs` | `"**/*.md"` | the files to check |
| `--config <path>` | `markshape.config.ts` in the current folder | another config file |
| `--json` | off | prints a report as JSON and nothing else |

Without `--json` the command prints one sentence per issue, the same sentence [`safeParse`](/guide/issues#the-message) returns, with the file and the line when the adapter knows it.

## The JSON report

`--json` prints one object of the type `Report`, exported with its schema id from `markshape/schema`.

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

The number in the id changes only when a field changes meaning or goes away.

## Print instructions

```txt
markshape prompt [...blocks] [--config <path>]
```

With no name, the command prints the instructions of every block in the config, the text [`library().prompt()`](/guide/prompt) returns. With names it prints those blocks. A name no block has stops the command with exit code 2 and a list of the names it knows.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | no issues |
| `1` | at least one issue |
| `2` | the command could not run, for example an unknown block name |

## In a script

Until you use the command, the same check is a few lines with the library. [For agents](/guide/agents#check-what-the-agent-wrote) has a script that reads a file, prints each issue and sets the exit code.

## Next

- [For agents](/guide/agents), run the check in an agent loop
- [Issues](/guide/issues), read the sentences the command prints
- [Plain Markdown](/integrations/markdown), see how `files` are read
