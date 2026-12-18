---
title: Comark
description: Read Comark fences as markshape blocks, nested ones included, check a node a renderer already holds, and write a block back as a fence.
navigation.order: 1
icon: i-lucide-fence
---

[Comark](https://comark.dev) writes a component in Markdown as a fence: `::name{props}`, the content, then `::`. The Comark adapter turns each fence into a block that `safeParse` checks.

```sh pm
pnpm add markshape comark
```

`comark` 0.10.1 or later is a peer of this entry.

## Read a file

`comark().read(source)` returns a promise of every fence in the source. A block has the fence's `name`, its attributes as `props` and its content as `children`.

```ts [check.ts]
import * as m from "markshape";
import { comark } from "markshape/comark";
import { TrailCard } from "./trail-card.ts";

const blocks = await comark().read(source);

for (const block of blocks) {
  if (block.name !== "trail-card") continue;
  const result = m.safeParse(TrailCard, block);
  for (const issue of result.issues) console.log(issue.message);
}
```

The adapter returns fences of every name. You choose the schema for each by `block.name`, or with [`library.get(block.name)`](/guide/prompt#the-rest-of-the-library).

## Nested fences

A fence inside another fence is returned too, after its parent. This file gives three blocks:

```md [trails.md]
# Trails

::tabs
:::tabs-item{label="Card"}
::::trail-card{href="/routes/heron-lake"}
## Heron Lake

- Distance: 3 km
::::
:::
::
```

```txt [Output]
[ 'tabs', 'tabs-item', 'trail-card' ]
```

So a card inside tabs is checked like a card at the top of the file. A parent that reads its nested fences as data uses [`m.child` and `m.children`](/guide/schemas#nested-blocks).

## Bound props

Comark writes a prop that takes its value from data as `:prop="path"`. `read` resolves the path against the front matter of the file, under `frontmatter`, and against the `data` you pass:

```md [trail.md]
---
title: Marmot Ridge
---

::card{:title="frontmatter.title" :count="stats.count"}
::

::card{:title="frontmatter.name"}
::
```

```ts
const [bound, unbound] = await comark().read(source, { data: { stats: { count: 3 } } });
```

The first block has `props: { title: "Marmot Ridge", count: 3 }`. The second has no `title` and records the path in `unbound: { title: "frontmatter.name" }`, which `safeParse` reports once, as `prop-unbound`:

```txt
card, title: `:title` points at frontmatter.name, which is not in the data. Fix the path, or write title="…" with the value.
```

A value that is JSON, such as `:count="3"`, needs no data.

## What the adapter does not know

- **Lines.** Comark's tree has no positions, so a block has no `line` and an issue has none either. The [Markdown adapter](/integrations/markdown) gives lines for whole files.
- **Fences named like an HTML tag.** `::a` or `::code` reads as that tag and not as a block, because Comark's tree does not tell them apart. Give a block a name that is not an HTML tag.
- **Unsafe links.** Comark removes a `javascript:` link before markshape reads the block, so [`m.url()`](/guide/atoms#actions) has nothing to report for it. The prop is gone by the time markshape reads the block. A bound prop follows the same rule: `:href='"javascript:…"'` is left out as Comark's renderers leave it out.

## A node you already hold

Inside a Comark plugin or a renderer you have a node, not a source string. `comark().from(node)` turns one Comark element into a block, with no parsing.

```ts [bars.ts]
import { createMarkdownParser } from "comark";
import * as m from "markshape";
import { comark } from "markshape/comark";

const Bars = m.block("bars", {
  description: "A bar chart: a title, then a table with one row per bar.",
  props: { unit: m.optional(m.string()) },
  fragments: {
    title: m.heading(),
    rows: m.table({ trail: m.text(), km: m.number() }),
  },
});

const tree = await createMarkdownParser()(`::bars{unit="km"}
## Longest trails

| Trail | Km |
| --- | --- |
| Marmot Ridge | 8 |
| Heron Lake | three |
::`);

const result = m.safeParse(Bars, comark().from(tree.nodes[0]));
console.log(result.output, result.issues.map((issue) => issue.message));
```

```txt [Output]
{
  unit: 'km',
  title: 'Longest trails',
  rows: [ { trail: 'Marmot Ridge', km: 8 } ]
} [
  'bars "Longest trails", rows row 2, km: "three" is not a number. Write a number such as 8.'
]
```

`from` takes the same `data` as `read`, so a renderer passes what its components bind to: `comark().from(node, { data })`.

### Highlighted code

A highlighter such as `@comark/plugin-shiki` replaces the text of a code block with one span per line. `from` still reads the source, so [`m.code()`](/guide/atoms#fragments) returns the same `value`, with `filename` and `highlights` from the node. To draw the highlighted lines, `m.nodesOf(output, key)` gives the nodes a fragment claimed and `sourceOf(node)` gives back the Comark element a node was read from:

```ts
import * as m from "markshape";
import { sourceOf } from "markshape/comark";

const { output } = m.safeParse(Snippet, comark().from(node));
const [code] = m.nodesOf(output, "code");
const pre = sourceOf(code); // the `pre` element, with Shiki's spans
```

`nodesOf` takes the output `safeParse` returned, or a nested block inside it. A copy of the output has no nodes. The same holds for `m.rest()` and for a nested block that has an issue, and loose text a renderer unwrapped leads to the paragraph around it.

## Streaming

With `{ partial: true }`, `read` closes a fence the model has not finished and marks its block `open`. Without it, a file is read as written. [Streaming](/guide/streaming) has the whole flow.

## Write a fence

[`m.write`](/guide/writing) returns a Comark fence by default. Props that are not strings use Comark's `:key` form, and a default value is left out.

```md [Output]
::trail-card{href="/routes/heron-lake"}
## Heron Lake

- Distance: 3 km
- Climb: **40** m
::
```

## Next

- [Plain Markdown](/integrations/markdown), read a whole file or its sections as blocks
- [comark-ui blocks](/integrations/comark-ui), replace a hand-written reader with a schema
- [Streaming](/guide/streaming), render a fence a model is still writing
