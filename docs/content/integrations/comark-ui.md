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

## What a schema does not replace

A schema reads structure. A reader also holds rules that depend on several values at once, such as two columns that must add up to a third. Keep those as [`m.custom`](/guide/atoms#actions) on the fragment they concern, or as code after `safeParse`. Rules about drawing, such as how to pick an axis scale, stay in the component.

## Next

- [Comark](/integrations/comark), see everything the adapter reads
- [Schemas](/guide/schemas), learn how fragments claim nodes
- [Agent instructions](/guide/prompt), print the instructions for your blocks
