---
title: comark-ui blocks
description: How a hand-written reader of a comark-ui block, which walks a Comark node and collects issues, becomes one markshape schema.
navigation.order: 4
navigation.title: comark-ui
icon: i-lucide-blocks
---

[comark-ui](https://github.com/onmax/comark-ui) is a set of Comark blocks: charts, code diffs, annotated screenshots. Each block has a reader, a function that takes the block's Comark node, walks its children and returns the data the component draws plus a list of issues. markshape came out of those readers, and they are its first intended consumers.

This page shows how such a reader maps to a schema. The port of the real readers lives in the comark-ui repository and is not part of this package.

## What a reader does by hand

The chart reader starts like this in comark-ui:

```ts
export function readChart(
  node: ElementNode,
  number: number,
  issues: Issue[],
): Chart | FlowChart | SpecChart | undefined;
```

Inside, it does four jobs for every block:

1. Checks each attribute against a list of known props and pushes an issue for an unknown one.
2. Finds the children it needs by tag, such as the first `table`.
3. Converts cells and attributes to numbers and reports the ones it cannot read.
4. Builds the typed object the component takes.

The `Chart` interface beside it repeats the same shape as types, and the docs for agents repeat it again as prose.

## The same jobs in a schema

A schema does the four jobs from one description. This is a small chart block, not the comark-ui one:

```ts [bars.ts]
import * as m from "markshape";

export const Bars = m.block("bars", {
  description: "A bar chart: a title, then a table with one row per bar.",
  props: { unit: m.optional(m.string()) },
  fragments: {
    title: m.heading(),
    rows: m.table({ trail: m.text(), km: m.number() }),
  },
});
export type BarsData = m.InferOutput<typeof Bars>;
```

| Job of the reader | In the schema |
| --- | --- |
| Reject unknown props | every prop not in `props` is a `prop-unknown` issue |
| Find the table | `m.table` claims the first table, wherever it sits |
| Convert and report cells | `m.number()` per column, with a sentence per bad cell |
| Build the typed object | `m.InferOutput` and the `output` of `safeParse` |
| Tell an agent what to write | [`library().prompt()`](/guide/prompt) |

## Call it where the reader was called

A reader gets a Comark node. `comark().from(node)` turns that node into a block, so the schema slots in at the same place:

```ts [read.ts]
import type { ElementNode } from "comark";
import * as m from "markshape";
import { comark } from "markshape/comark";
import { Bars, type BarsData } from "./bars.ts";

export function readBars(node: ElementNode, issues: string[]): BarsData | undefined {
  const result = m.safeParse(Bars, comark().from(node));
  issues.push(...result.issues.map((issue) => issue.message));
  return result.success ? result.output : undefined;
}
```

For a `bars` block whose second row has `three` in the `Km` column, the reader pushes one sentence:

```txt [Output]
bars "Longest trails", rows row 2, km: "three" is not a number. Write a number such as 8.
```

`result.output` still has the first row, so a renderer that prefers to draw the valid rows can return it and show the sentence beside the chart.

## What the three blocks need

The readers of `diff`, `chart` and `screenshot` each do one thing a flat block with fixed columns cannot say. Each has an atom:

| Block | The reader does | In the schema |
| --- | --- | --- |
| `diff` | compares its two code blocks | two [`m.code()`](/guide/atoms#fragments) fragments and a [block check](/guide/schemas#block-checks) |
| `chart` | takes any column as a series | [`m.table(columns, { rest })`](/guide/atoms#fragments) |
| `chart` | reads a `vega-lite` code block as another kind of chart | [`m.variant("spec", shapes)`](/guide/schemas#variants), each shape with its own checks |
| `chart` | checks each cell of the columns `y` names | a [check that returns a list](/guide/atoms#actions), one issue per cell |
| `compare` | compares its two screenshots, sound or not | a [block check](/guide/schemas#block-checks) over [`m.children(Screenshot)`](/guide/schemas#nested-blocks) |
| `screenshot` | reads one `annotation` fence per mark | [`m.children(Annotation)`](/guide/schemas#nested-blocks) |

This is the diff block, with one of its rules:

```ts [diff.ts]
import * as m from "markshape";

export const Diff = m.pipe(
  m.block("diff", {
    description: "A change to one file: the old lines, then the new lines.",
    props: { file: m.optional(m.string()) },
    fragments: { before: m.code(), after: m.code() },
  }),
  m.custom(
    ({ before, after }) => before.value !== after.value,
    "Before and after are the same. Edit the second code block, or remove the diff.",
    { id: "no-change" },
  ),
);
```

A diff with one code block, and a diff whose two code blocks match, each get one sentence:

```txt [Output]
diff, after: the code block is missing. Add another code block after the code block.
diff: Before and after are the same. Edit the second code block, or remove the diff.
```

A check runs beside the other issues of the block, unless it reads a fragment or a prop that has one. A diff with a `title` prop, a list and two matching code blocks gets three sentences:

```txt [Output]
diff "Close", title: the block has no such prop. Remove it, or use one of file.
diff "Close": the list fits no fragment. Remove it.
diff "Close": Before and after are the same. Edit the second code block, or remove the diff.
```

A reader in a renderer also gets what Comark has already done to the node. `from(node, { data })` resolves a [bound prop](/integrations/comark#bound-props). `m.nodesOf(result.output, "before")` gives the node the first code block was read from, and [`sourceOf`](/integrations/comark#highlighted-code) gives back its highlighted lines. For the note of an annotation, [`sourcesOf`](/integrations/comark#loose-text) gives the children Comark holds, with no paragraph around a lone line.

## Your own rule codes

comark-ui reports each problem under a rule of its linter. An issue carries the `id` of its check as `rule`, so the reader builds the code from a field:

```ts
const rule = (issue: m.Issue): string => `comark/diff/${issue.rule ?? issue.code}`;
```

```txt [Output]
comark/diff/prop-unknown
comark/diff/content-unexpected
comark/diff/no-change
```

A check that finds several kinds of problem gives each entry its own `id`, as in `{ id: "viewport-mismatch", path: ["shots", 1, "viewport"] }`, and the issue of that entry carries it as `rule`.

The `content-unexpected` issue has the node that does not belong: `issue.node` is `{ type: "list", tag: "ul" }`, so a reader can name the list in its own words.

## Your own sentence

comark-ui names a block by its position on the page, as in `Chart 2`. An [issue](/guide/issues#an-issue) carries its parts as fields, so a reader keeps its own name for the block and takes the rest:

```ts
const sentence = (issue: m.Issue, name: string): string =>
  [`${name}${issue.where && `, ${issue.where}`}:`, issue.problem, issue.fix]
    .filter(Boolean)
    .join(" ");
```

```txt [Output]
Chart 2, rows row 2, km: "three" is not a number. Write a number such as 8.
```

## What a schema does not replace

A schema reads structure and the rules about it. Rules about drawing, such as how to pick an axis scale or where a label fits, stay in the component.

## Next

- [Comark](/integrations/comark), see everything the adapter reads
- [Schemas](/guide/schemas), learn how fragments claim nodes
- [Agent instructions](/guide/prompt), print the instructions for your blocks
