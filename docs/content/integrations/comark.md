---
title: Comark
description: Read Comark fences as markshape blocks, nested ones included, check a node a renderer already holds, and write a block back as a fence.
navigation.order: 1
icon: i-lucide-fence
---

[Comark](https://comark.dev) writes Markdown components as fences (`::name{props} ... ::`). The Comark adapter (`comark` peer `~0.10.1`) reads fences directly into Comark's tuple tree with no conversion.

```sh pm
pnpm add markshape comark
```

## Read a file

`comark().read(source)` returns a promise of every fence in the file (`name`, `props`, `children`), letting you match each block to its schema by `block.name`:

```ts [check.ts]
import * as m from "markshape";
import { comark } from "markshape/comark";
import { TrailCard } from "./trail-card.ts";

for (const block of await comark().read(source)) {
  if (block.name !== "trail-card") continue;
  for (const issue of m.safeParse(TrailCard, block).issues) console.log(issue.message);
}
```

## The tree

Nodes in `block.children`, `m.nodesOf` and `m.richText()` are Comark's own tuples (`string | [tag, attrs, ...children]`), so Comark renderers draw them directly. Use `typeOf(node)` from `markshape/comark` to inspect node kinds (`heading`, `block`, etc.) and import `Node`, `Element`, `Comment` and `Attrs` from `markshape`. Element attributes keep bound keys like `:title`, while block props hold resolved values. Never print `attrs.$`, which stores adapter and Comark metadata.

## Nested fences

Nested fences are returned after their parents (`['tabs', 'tabs-item', 'trail-card']`), so inner blocks are checked too. Parents reading inner blocks as data use [nested block schemas](/guide/schemas#nested-blocks).

## A whole page

Pass `{ whole: Page }` to return the entire file first as one block (front matter as props, body and fences as fragments), followed by its fences. The CLI uses this with [`adapter: comark()`](/integrations/cli#the-config):

```ts [page.ts]
const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });
const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
const Page = m.block("page", { props: { title: m.string() }, fragments: { sections: m.array([Hero, Cta]) } });

const [page] = await comark().read(source, { whole: Page });
const result = m.safeParse(Page, page);
```

## Bound props

`read(source, { data })` resolves `:prop="path"` against file front matter (`frontmatter.*`) and `data` (JSON literals like `:count="3"` need no data). Missing paths are recorded in `unbound` (`prop-unbound`), bound paths in `bound` (required by [`m.bound`](/guide/atoms#scalars), else `prop-literal`), and values Comark strips as unsafe (like `href="javascript:alert(1)"` or `:href='"javascript:alert(1)"'`) in `unsafe` (`prop-unsafe`, keeping any safe attribute written beside it). Pass `{ blocks }` to parse [`m.richText()` props](/guide/schemas#markdown-in-a-prop).

```ts
const [bound, unbound] = await comark().read(source, { data: { stats: { count: 3 } } });
```

For unsafe or unbound props, `written` lists attribute names in source order so issues follow that order. Unsafe values appear in `issue.received` and never reach the output.

## What the adapter does not know

Comark's tree carries no line numbers (use [Plain Markdown](/integrations/markdown) for lines), fences named like HTML tags (`::a`, `::code`) parse as HTML elements, and `from(node)` only catches unsafe bindings still present on the node.

## A node you already hold

Inside a plugin or renderer, `comark().from(node, { data })` turns an existing Comark element into a block without reparsing:

```ts [bars.ts]
const result = m.safeParse(Bars, comark().from(tree.nodes[0]));
```

### Highlighted code

For code blocks highlighted by a plugin such as `@comark/plugin-shiki`, `m.code()` still extracts plain `value`, `filename` and `highlights`, while `m.nodesOf(output, "code")` returns the original `pre` element with Shiki spans intact (only on the uncopied `output` returned by `safeParse`).

### Loose text

When Comark omits `<p>` around a single line inside a block (`:::annotation\nNote **b**\n:::`), `from` wraps its children in a `p` element so `m.paragraph()` and `m.richText()` behave identically for one line or many. `read` always keeps paragraphs.

## Streaming

Pass `{ partial: true }` to `read` to auto-close unfinished fences and set `block.open` (see [Streaming](/guide/streaming)).

## Write a fence

[`m.write`](/guide/writing) outputs Comark fences by default (`:key` for numbers/`false`, YAML props for lists/objects, defaults omitted).

## Next

- [Plain Markdown](/integrations/markdown), read a whole file or its sections as blocks
- [comark-ui blocks](/integrations/comark-ui), replace a hand-written reader with a schema
- [Streaming](/guide/streaming), render a fence a model is still writing
