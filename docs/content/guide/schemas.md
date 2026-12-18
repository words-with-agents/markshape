---
title: Schemas
description: How a markshape schema names a block, its props and its fragments, and the rule that decides which Markdown node each fragment takes.
navigation.order: 4
navigation.group: Concepts
icon: i-lucide-shapes
---

A schema describes one block: its name, its props and its fragments. `safeParse` reads a block against it and returns one flat object with a key per prop and per fragment.

## Blocks

`m.block(name, shape)` takes the name the block has in Markdown and a shape. Every part of the shape is optional.

```ts [hut.ts]
import * as m from "markshape";

export const Hut = m.block("hut", {
  description: "A mountain hut: its name, a short intro and the steps to book it.",
  props: {
    beds: m.number(),
    open: m.optional(m.boolean(), false),
  },
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    intro: m.pipe(m.paragraph(), m.maxWords(5)),
    steps: m.list(m.text(), { ordered: true }),
  },
});
```

`description` and `example` feed the [agent instructions](/guide/prompt). An adapter decides where the block sits: a [Comark fence](/integrations/comark) named `hut`, or a [Markdown file](/integrations/markdown).

## Props

A prop is an attribute of the fence or a key of the front matter. A fence gives every attribute as a string, so `m.number()` reads `"12"` as `12` and a bare attribute such as `open` reads as `true`.

```md
::hut{beds="12" open}
## Marmot hut

Short intro.

1. One
2. Two
::
```

```txt [Output]
{
  beds: 12,
  open: true,
  title: 'Marmot hut',
  intro: [ { type: 'text', value: 'Short intro.' } ],
  steps: [ 'One', 'Two' ]
}
```

A prop that is not optional and is not there is a `prop-missing` issue. A prop the schema does not name is `prop-unknown`. `id` and `class` are always allowed, so `::hut{#marmot .wide}` raises nothing for them. A prop also takes any [Standard Schema](/guide/standard-schema), such as a Valibot or Zod schema.

## Fragments

A fragment is one top-level Markdown node inside the block: a heading, a paragraph, a list, a table, a code block, an image, a link or a quote. Most fragment atoms take a part, which says how to read the inline content: `m.text()` gives a string with the marks dropped, and `m.inline()` gives nodes so bold and links reach the component. [Atoms](/guide/atoms) lists them all.

A prop and a fragment cannot share a name, because both land in the same object. `m.block` throws when they do:

```txt
card uses "title" for a prop and a fragment. Rename one: both land in the same object.
```

## The claiming rule

Fragments claim nodes by type, never by position. In schema order, each fragment takes the first unclaimed node it can read. `m.rest()` takes what is left, in document order. So a blank line, a moved paragraph, or the list written before the heading changes nothing.

Two fragments of the same type claim in schema order: with `intro: m.paragraph()` and `lead: m.paragraph(m.text())`, the first paragraph is `intro` and the second is `lead`.

A required fragment whose options fit no node claims the first unclaimed node of its type and reports `fragment-invalid`. Here the schema asks for a level 3 heading, a `ts` or `js` code block and a numbered list, and the block has a level 2 heading, a `py` block and bullets:

```txt
snippet "Title", title: the heading is level 2. Write it with ###.
snippet "Title", source: the code block is "py". Open it with ```ts.
snippet "Title", steps: the list has bullets. Number its items, as in 1. and 2.
```

A node no fragment claims, in a schema with no `m.rest()`, is a `content-unexpected` issue.

## Variants

`m.variant(prop, shapes)` gives one block several shapes and picks one by the value of a prop.

```ts [notice.ts]
import * as m from "markshape";

export const Notice = m.block(
  "notice",
  m.variant("type", [
    {
      description: "A closed trail: the reason, then the detours.",
      props: { type: m.picklist(["closed"]), until: m.string() },
      fragments: { reason: m.paragraph(m.text()), detours: m.list(m.text()) },
    },
    {
      description: "A weather warning or a tip: one heading.",
      props: { type: m.picklist(["weather", "tip"]) },
      fragments: { title: m.heading() },
    },
  ]),
);
```

`::notice{type="closed" until="2026-06-01"}` reads with the first shape. A value no shape lists is one issue:

```txt
notice "Hi", type: "party" matches no variant. Write "closed", "weather" or "tip".
```

## Front matter alone

`m.frontmatter(props)` is a block with props and no fragments, for a file whose YAML has rules and whose body is free. See [Front matter](/integrations/frontmatter).

## Next

- [Atoms](/guide/atoms), look up every atom and action
- [Issues](/guide/issues), read every issue code and its sentence
- [Types and renderers](/guide/renderers), give the output to a component
