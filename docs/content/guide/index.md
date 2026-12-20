---
title: Introduction to markshape
description: Why a Markdown component gets described three times, and how one markshape schema replaces the reader, the prop types and the agent instructions.
navigation.order: 1
navigation.title: Introduction
navigation.group: Start
icon: i-lucide-book-open
---

A Markdown component usually gets described three times: in a hand-written tree reader, in component prop types, and in agent prose. Change a prop in one and the other two drift. markshape lets you define the shape once for a block like this.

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
    stats: m.pipe(m.list(m.entry({ label: m.text(), value: m.richText() })), m.minLength(1), m.maxLength(4)),
    body: m.richText(),
  },
});
export type Trail = m.InferOutput<typeof TrailCard>;
```

`props` checks block attributes; `fragments` checks the Markdown inside (`m.heading()`, `m.list(m.entry(...))` for `Label: value` bullets, and `m.richText()` for the remaining body).

## What the one schema gives you

- **Validation:** [`safeParse`](/guide/issues) returns typed output and one-sentence issues, never throwing and keeping valid fragments.
- **Component types:** [`Trail`](/guide/renderers) types Vue, React or Svelte components, with `Nodes` for inline Markdown.
- **Agent instructions:** [`prompt()`](/guide/prompt) prints rules, limits and a validated example or an unchecked placeholder.
- **Writing and streaming:** [`write`](/guide/writing) round-trips data back to Markdown; [`partial`](/guide/streaming) renders unfinished streamed blocks.

Adapters read [Comark fences](/integrations/comark), [plain Markdown files](/integrations/markdown) or [front matter](/integrations/frontmatter).

## When to use something else

Use [MDX](https://mdxjs.com) when authors write JSX, or [Markdoc](https://markdoc.dev) when tag attributes and child types in `{% %}` syntax are enough (it does not validate patterns inside children like `Label: value`). Valibot or Zod alone on an AST reports fragile index paths like `children[3].children[2]`, though markshape accepts [either inside `props`](/guide/standard-schema).

## Next

- [Check your first block](/guide/installation), install the package and read one issue
- [Schemas](/guide/schemas), learn blocks, props, fragments and the claiming rule
- [Atoms](/guide/atoms), look up every atom and action
