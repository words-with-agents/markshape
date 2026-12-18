---
title: Introduction to markshape
description: Why a Markdown component gets described three times, and how one markshape schema replaces the reader, the prop types and the agent instructions.
navigation.order: 1
navigation.title: Introduction
navigation.group: Start
icon: i-lucide-book-open
---

A component whose content lives in Markdown has its shape written in three places: a hand-written reader that walks the syntax tree, the prop types of the component, and the prose that tells an agent what to write. A prop changes in one and the other two drift.

markshape lets you write that shape once. This is a trail card: a heading, then one stat per bullet as `Label: value`.

```md
::trail-card{variant="outline" href="/routes/marmot-ridge"}
## Marmot Ridge

Download [the map](/maps/marmot.pdf) before you lose signal.

- Distance: **8** km
- Climb: 320 m
::
```

```ts [trail-card.ts]
import * as m from "markshape";

export const TrailCard = m.block("trail-card", {
  description: "Trail name, then one stat per line as Label: value.",
  props: {
    href: m.optional(m.pipe(m.string(), m.url())),
    variant: m.optional(m.picklist(["plain", "outline"]), "plain"),
  },
  fragments: {
    title: m.heading(),
    stats: m.pipe(
      m.list(m.entry({ label: m.text(), value: m.richText() })),
      m.minLength(1),
      m.maxLength(4),
    ),
    body: m.richText(),
  },
});
export type Trail = m.InferOutput<typeof TrailCard>;
```

`props` describes the attributes of the block and `fragments` describes the Markdown inside it. `m.heading()` takes the title, `m.list(m.entry(...))` splits each bullet at its colon into a plain `label` and an inline `value`, and `m.richText()` takes the Markdown that is left.

## What the one schema gives you

- **A reader.** [`safeParse`](/guide/issues) returns typed output and a list of issues. It never throws and it keeps every valid fragment.
- **Prop types.** [`Trail`](/guide/renderers) types the Vue, React or Svelte component, and `Nodes` renders the inline Markdown.
- **Agent instructions.** [`prompt()`](/guide/prompt) prints the description, the props, the fragments with their limits and one checked example.
- **A writer.** [`write`](/guide/writing) turns data into Markdown that parses back to the same data.
- **Streaming.** With [`partial`](/guide/streaming), a block a model is still writing renders what has arrived.

An adapter says where a block sits in a file: a [Comark fence](/integrations/comark), a [plain Markdown file or section](/integrations/markdown), or [front matter alone](/integrations/frontmatter).

## When to use something else

- [MDX](https://mdxjs.com) puts JSX in Markdown. Use it when the content is code and its authors write JSX.
- [Markdoc](https://markdoc.dev) checks tag attributes and child types in its own `{% %}` syntax. It does not check a pattern inside a child, such as `Label: value` list items.
- Valibot or Zod on a syntax tree reports paths such as `children[3].children[2]`, and a blank line moves them. Inside `props`, markshape takes [either one](/guide/standard-schema).

## Next

- [Check your first block](/guide/installation), install the package and read one issue
- [Schemas](/guide/schemas), learn blocks, props, fragments and the claiming rule
- [Atoms](/guide/atoms), look up every atom and action
