---
title: Vite Doctor
description: Report the issues of a project's Markdown in a Vite Doctor run, each with a code, the file and line, the fix and a link to its docs.
navigation.order: 6
icon: i-lucide-stethoscope
---

`markshape/doctor` is a [Vite Doctor](https://github.com/words-with-agents/vite-doctor) (`>=0.3.3`) extension that turns markshape issues into Doctor diagnostics. Output below is from [`examples/basic`](https://github.com/words-with-agents/markshape/tree/main/examples/basic).

## Setup and output

Register `markshape()` in `doctor.config.ts`. By default it loads `markshape.config.ts` from the project root and checks `**/*.md` (excluding `node_modules` and `dist`):

```ts [doctor.config.ts]
import markshape from "markshape/doctor";
import { defineDoctorConfig } from "vite-doctor/config";

export default defineDoctorConfig({ extensions: [markshape()] });
```

```txt
$ npx vite-doctor . --config doctor.config.ts
MARKSHAPE0011  An entry has no separator · 1 Diagnostic · proven
  [MARKSHAPE0011] trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon.
  ├▶ fix: Write it as "Climb: 320 m".
  ├▶ sources: docs/trails.md:5:1
  ╰▶ see: https://markshape.wordswithagents.com/guide/issues#entry-separator
    rule: markshape/entry-separator
    source: docs/trails.md:5:1
    confidence: proven
```

Every diagnostic is an error (exit 1; missing/broken config exits 2), carrying the `MARKSHAPE` code, [issue](/guide/issues#an-issue) message and `fix`, file/line/column (fence opener line for Comark fences, per [CLI lines](/integrations/cli#lines)), docs link (`/guide/issues#<code>`), and `rule` (`markshape/<code>`, or the `{ id }` given to `m.regex`, `m.check` or `m.missing` so Doctor suppressions can target one check).

## Options

| Option | Default | Holds |
| --- | --- | --- |
| `config` | `markshape.config.ts` | config path from project root, or an inline `Config` object |
| `include` | `**/*.md` | Markdown glob from project root |
| `exclude` | `**/node_modules/**`, `**/dist/**` | globs to skip |

## Codes

Codes are stable across releases (`MARKSHAPE0001`–`MARKSHAPE0021` in `IssueCode` order):

| Codes | Issue codes |
| --- | --- |
| `0001`–`0006` | `prop-missing`, `prop-invalid`, `prop-unknown`, `prop-unbound`, `prop-unsafe`, `prop-literal` |
| `0007`–`0011` | `fragment-missing`, `fragment-invalid`, `content-unexpected`, `block-unknown`, `entry-separator` |
| `0012`–`0017` | `too-short`, `too-long`, `too-many-words`, `not-integer`, `too-small`, `too-large` |
| `0018`–`0021` | `regex`, `url`, `check`, `variant-unknown` |

## Next

- [Issues](/guide/issues), read what each issue code means
- [Command line](/integrations/cli), print the same issues without Vite Doctor
- [For agents](/guide/agents), run the write and check loop
