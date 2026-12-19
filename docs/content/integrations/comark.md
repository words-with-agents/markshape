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

`comark` 0.10.1 or later, below 0.11, is a peer of this entry. The nodes are [Comark's own tree](#the-tree), so they need no conversion.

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

The adapter returns fences of every name. You choose the schema for each by `block.name`.

## The tree

The nodes in `block.children` and in the output are Comark's own: a string, or an element `[tag, attrs, ...children]`. markshape keeps no copy of the tree, so a node is its own source, and Comark's renderers can draw it. `m.nodesOf` and `m.richText()` hand back the very elements Comark parsed.

```ts
import { comark, typeOf } from "markshape/comark";

const [block] = await comark().read("::note\n## Hi\n::");
block.children[0]; // ["h2", {}, "Hi"]
typeOf(block.children[0]); // "heading"
```

`typeOf(node)` gives the kind markshape reads a node as, such as `heading` for `h2` and `block` for a component. The types `Node`, `Element`, `Comment` and `Attrs` come from `markshape`. An element's `attrs` are Comark's: a bound prop keeps its `:key`, and `$` holds Comark's notes and markshape's. Never print `$`. The props of a component are those of its block, which are resolved.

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

So a card inside tabs is checked like a card at the top of the file. A parent that reads its nested fences as data uses [a block schema as a fragment and `m.array`](/guide/schemas#nested-blocks).

## A whole page

A page of a docs site or a landing site is often one component: front matter, some prose and one fence per section. `read(source, { whole: Page })` returns the page first, as one block with the name of that schema. The front matter gives the props and the body gives the fragments, with each fence as a nested block.

```md [index.md]
---
title: Home
---

::hero
# Plan the week
::

::cta{to="/start"}
::
```

```ts [page.ts]
const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });
const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
const Page = m.block("page", {
  props: { title: m.string() },
  fragments: { sections: m.array([Hero, Cta]) },
});

const [page] = await comark().read(source, { whole: Page });
const result = m.safeParse(Page, page);
```

```ts [result.output]
{
  title: "Home",
  sections: [
    { block: "hero", title: "Plan the week" },
    { block: "cta", to: "/start" },
  ],
}
```

The fences follow the page in the list, as they do without `whole`. The command reads pages this way with [`adapter: comark()`](/integrations/cli#the-config).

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

`read` also takes `blocks`, the schemas of the fences in the source. It parses the Markdown of each [`m.richText()` prop](/guide/schemas#markdown-in-a-prop) they declare, which `from` cannot do: it leaves the string.

A prop declared with [`m.bound`](/guide/atoms#scalars) must be written this way. The block names each prop bound to a path in `bound`, as in `bound: { title: "frontmatter.title", count: "stats.count" }`, and `safeParse` reports a value written in its place as `prop-literal`.

Comark leaves out a value that is unsafe where it lands, such as a `javascript:` link in `href`. The block records it in `unsafe`, and `safeParse` reports it as `prop-unsafe`:

```md
::screenshot{src="a.png" alt="A" href="https://safe.example" :href='"javascript:alert(1)"'}
::
```

```txt
screenshot, href: `:href` gives "javascript:alert(1)", which Comark leaves out as unsafe. Bind an http or https URL, or a path.
```

The block has `unsafe: { href: "javascript:alert(1)" }`, and the issue has that value as `received`. The unsafe value never reaches `output`. Here `output.href` is `"https://safe.example"`, the value written beside it. With no other value the prop is left out, and `prop-unsafe` is its only issue.

A value written without a binding is reported the same way:

```txt
trail-card "T", href: `href` is "javascript:alert(1)", which Comark leaves out as unsafe. Write an http or https URL, or a path.
```

A block with a prop in `unbound` or `unsafe` also has `written`, the name of every attribute in source order, so the issues keep that order.

## What the adapter does not know

- **Lines.** Comark's tree has no positions, so a block has no `line` and an issue has none either. The [Markdown adapter](/integrations/markdown) gives lines for whole files.
- **Fences named like an HTML tag.** `::a` or `::code` reads as that tag and not as a block, because Comark's tree does not tell them apart. Give a block a name that is not an HTML tag.
- **Unsafe links in a node from another parser.** Comark removes `href="javascript:…"` from its tree. `read` notes each attribute before that, so it reports the link as [`prop-unsafe`](#bound-props). `from` reads a node another parser made, so it reports only a binding that node still has.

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

A highlighter such as `@comark/plugin-shiki` replaces the text of a code block with one span per line. `from` still reads the source, so [`m.code()`](/guide/atoms#fragments) returns the same `value`, with `filename` and `highlights` from the node. To draw the highlighted lines, `m.nodesOf(output, key)` gives the nodes a fragment claimed. A node is Comark's own element, so the `pre` is there with Shiki's spans:

```ts
import * as m from "markshape";

const { output } = m.safeParse(Snippet, comark().from(node));
const [pre] = m.nodesOf(output, "code"); // the `pre` element, with Shiki's spans
```

`nodesOf` takes the output `safeParse` returned, or a nested block inside it. A copy of the output has no nodes. The same holds for `m.richText()` and for a nested block that has an issue.

### Loose text

Comark's parser drops the paragraph around the only line of a block. The children of `:::annotation` below are the text and the bold element, with no `p`:

```md
:::annotation
Note **b**
:::
```

markshape reads that line as a paragraph, so `m.richText()` and `m.paragraph()` work the same for one line and for two. The paragraph is a new `p` element that holds the same children:

```ts
const { output } = m.safeParse(Annotation, comark().from(node));
output.note; // [["p", {}, "Note ", ["strong", {}, "b"]]]
```

`read` parses with every paragraph kept, so the nodes it gives always have their `p`.

## Streaming

With `{ partial: true }`, `read` closes a fence the model has not finished and marks its block `open`. Without it, a file is read as written. [Streaming](/guide/streaming) has the whole flow.

## Write a fence

[`m.write`](/guide/writing) returns a Comark fence by default. A number or `false` uses Comark's `:key` form, a list or an object goes in the block's YAML props, and a default value is left out.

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
