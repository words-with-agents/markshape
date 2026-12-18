---
title: Vite Doctor
description: Report the issues of a project's Markdown in a Vite Doctor run, each with a code, the file and line, the fix and a link to its docs.
navigation.order: 6
icon: i-lucide-stethoscope
---

[Vite Doctor](https://github.com/words-with-agents/vite-doctor) checks the code and the config of a Vite project. `markshape/doctor` is an extension for it: the issues the [command line](/integrations/cli) prints become diagnostics in the same report.

The output on this page is a run in [`examples/basic`](https://github.com/words-with-agents/markshape/tree/main/examples/basic).

## Register the extension

Install `vite-doctor` 0.3.3 or later next to markshape. Vite Doctor loads an extension from a config it runs, so register it in `doctor.config.ts`:

```ts [doctor.config.ts]
import markshape from "markshape/doctor";
import { defineDoctorConfig } from "vite-doctor/config";

export default defineDoctorConfig({ extensions: [markshape()] });
```

With no option the extension loads `markshape.config.ts` from the project root, as the command does, and checks every `**/*.md` outside `node_modules` and `dist`.

## Run it

The second stat of a card in `docs/trails.md` has no colon:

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

Vite Doctor prints its summary and its other findings around these lines. Every diagnostic is an error, so the run exits with 1.

| Part | Holds |
| --- | --- |
| code | `MARKSHAPE` and the number of the [issue code](#codes) |
| message | the block, the place and the `problem` of the [issue](/guide/issues#an-issue) |
| `fix` | the `fix` of the issue |
| `sources` | the file from the project root, the line of the issue, and the column of the first character on that line |
| `see` | the row of the issue code in [Codes](/guide/issues#codes) |
| `rule` | `markshape/` and the issue code, or the `id` of the check that raised it |

A fence has the line of its opening `::name`, as on the [command line](/integrations/cli#lines). A run that cannot load the config stops with the sentence the command prints and exits with 2.

## A check with an id

An `id` on `m.pattern`, `m.custom` or `m.required` is the `rule` of its issue, and the rule of its diagnostic. A suppression in the Doctor config then names that check alone:

```ts
const Hut = m.block("hut", {
  props: {
    code: m.pipe(
      m.string(),
      m.pattern(/^[A-Z]{3}$/, 'Write three capital letters, such as "MRH".', { id: "huts/code" }),
    ),
  },
});
```

`::hut{code="mrh"}` is reported as `MARKSHAPE0018` with the rule `huts/code`.

## Options

| Option | Default | Holds |
| --- | --- | --- |
| `config` | `markshape.config.ts` | the path of another config file from the project root, or the config itself: `markshape({ config: { blocks: [TrailCard] } })` |
| `include` | `**/*.md` | the Markdown to check, as a glob from the project root |
| `exclude` | `**/node_modules/**`, `**/dist/**` | globs to skip |

The keys of `files` in the config are read from the project root.

## Codes

A code keeps its number in every release.

| Code | Issue code |
| --- | --- |
| `MARKSHAPE0001` | `prop-missing` |
| `MARKSHAPE0002` | `prop-invalid` |
| `MARKSHAPE0003` | `prop-unknown` |
| `MARKSHAPE0004` | `prop-unbound` |
| `MARKSHAPE0005` | `prop-unsafe` |
| `MARKSHAPE0006` | `prop-literal` |
| `MARKSHAPE0007` | `fragment-missing` |
| `MARKSHAPE0008` | `fragment-invalid` |
| `MARKSHAPE0009` | `content-unexpected` |
| `MARKSHAPE0010` | `block-unknown` |
| `MARKSHAPE0011` | `entry-separator` |
| `MARKSHAPE0012` | `too-short` |
| `MARKSHAPE0013` | `too-long` |
| `MARKSHAPE0014` | `too-many-words` |
| `MARKSHAPE0015` | `not-integer` |
| `MARKSHAPE0016` | `too-small` |
| `MARKSHAPE0017` | `too-large` |
| `MARKSHAPE0018` | `pattern` |
| `MARKSHAPE0019` | `url` |
| `MARKSHAPE0020` | `custom` |
| `MARKSHAPE0021` | `variant-unknown` |

## Next

- [Issues](/guide/issues), read what each issue code means
- [Command line](/integrations/cli), print the same issues without Vite Doctor
