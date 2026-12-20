---
title: comark-ui blocks
description: How a hand-written reader of a comark-ui block, which walks a Comark node and collects issues, becomes one markshape schema.
navigation.order: 4
navigation.title: comark-ui
icon: i-lucide-blocks
---

## What a reader does by hand

[comark-ui](https://github.com/onmax/comark-ui) blocks (charts, diffs, annotated screenshots) each have a hand-written reader that validates attributes, finds children by tag, parses numbers and returns typed data plus issues, duplicating the component's prop types and agent docs. markshape replaces that reader with one schema (the actual port lives in the comark-ui repository).

## The same jobs in a schema

This example models a small bar chart with a heading and a table.

```ts [read.ts]
import type { ElementNode } from "comark";
import * as m from "markshape";
import { comark } from "markshape/comark";

export const Bars = m.block("bars", {
  description: "A bar chart: a title, then a table with one row per bar.",
  props: { unit: m.optional(m.string()) },
  fragments: { title: m.heading(), rows: m.table({ trail: m.text(), km: m.number() }) },
});
export type BarsData = m.InferOutput<typeof Bars>;
```

Unknown props, table lookup, cell parsing, types (`InferOutput`), partial valid output and [`prompt()`](/guide/prompt) all come from `Bars`.

## Call it where the reader was called

Pass the renderer's `ElementNode` to `comark().from(node)` in the same file.

```ts
export function readBars(node: ElementNode, issues: string[]): BarsData | undefined {
  const result = m.safeParse(Bars, comark().from(node));
  issues.push(...result.issues.map((issue) => issue.message));
  return result.success ? result.output : undefined;
}
```

## What the three blocks need

| Block | Need | Schema feature |
| --- | --- | --- |
| `diff` | compare two code blocks | two [`m.code()`](/guide/atoms#fragments) fragments + [block check](/guide/schemas#block-checks) |
| `chart` | dynamic series columns | [`m.table(columns, { rest })`](/guide/atoms#fragments) |
| `chart` | optional `vega-lite` spec mode | [`m.variant("spec", shapes)`](/guide/schemas#variants) with per-shape checks |
| `chart` | validate cells in `y` columns | [multi-issue `m.check`](/guide/atoms#actions) |
| `screenshot` / `compare` | nested marks and pair checks | [`m.array(Annotation)`](/guide/schemas#nested-blocks) and block check over `m.array(Screenshot)` |

```ts [diff.ts]
export const Diff = m.pipe(
  m.block("diff", {
    description: "A change to one file: the old lines, then the new lines.",
    props: { file: m.optional(m.string()) },
    fragments: { before: m.code(), after: m.code() },
  }),
  m.check(
    ({ before, after }) => before.value !== after.value,
    "Before and after are the same. Edit the second code block, or remove the diff.",
    { id: "no-change" },
  ),
);
```

Block checks run beside unknown props and unexpected content unless they read a key with an issue. `from(node, { data })` resolves [bound props](/integrations/comark#bound-props), `m.nodesOf(result.output, "before")` returns the [highlighted `pre`](/integrations/comark#highlighted-code), and single-line notes keep [Comark's children](/integrations/comark#loose-text).

## Your own rule codes

Map check `id`s and issue codes to your linter rules.

```ts
const rule = (issue: m.Issue) => `comark/diff/${issue.rule ?? issue.code}`;
```

## Your own sentence

Format block labels from the structured [issue fields](/guide/issues#an-issue). For `content-unexpected`, inspect `issue.node` (for example, `{ type: "list", tag: "ul" }`) to name the extra content.

```ts
const sentence = (issue: m.Issue, name: string) =>
  [`${name}${issue.where && `, ${issue.where}`}:`, issue.problem, issue.fix].filter(Boolean).join(" ");
```

## What a schema does not replace

Drawing logic (axis scales, label layout) stays in the component.

## Next

- [Comark](/integrations/comark), see everything the adapter reads
- [Schemas](/guide/schemas), learn how fragments claim nodes
- [Agent instructions](/guide/prompt), print the instructions for your blocks
