---
title: Writing Markdown
description: Turn data into a Markdown block with write, and nodes into Markdown text with stringify, so that what is written parses back to the same data.
navigation.order: 7
navigation.group: Tasks
icon: i-lucide-pen-line
---

`m.write(schema, data)` is the reverse of `safeParse`. It takes data of the schema's output type and returns Markdown that parses back to the same data. Here a script reads a card, adds a stat and writes it back.

```ts [write.ts]
import * as m from "markshape";
import { comark } from "markshape/comark";
import { TrailCard, type Trail } from "./trail-card.ts";

const [block] = await comark().read(`::trail-card{variant="outline" href="/routes/marmot-ridge"}
## Marmot Ridge

Download [the map](/maps/marmot.pdf) before you lose signal.

- Distance: **8** km
- Climb: 320 m
::`);
const result = m.safeParse(TrailCard, block);

if (result.success) {
  const { output } = result;
  const stats: Trail["stats"] = [
    ...output.stats,
    { label: "Time", value: [{ type: "text", value: "4 h" }] },
  ];

  console.log(m.write(TrailCard, { ...output, variant: "plain", stats }));
}
```

```md [Output]
::trail-card{href="/routes/marmot-ridge"}
## Marmot Ridge

- Distance: **8** km
- Climb: 320 m
- Time: 4 h

Download [the map](/maps/marmot.pdf) before you lose signal.
::
```

Props and fragments are written in schema order, so the body now comes after the list. `variant` is left out because `"plain"` is its fallback. Reading the output with `comark().read` and `safeParse` gives the same data again.

::note
`write` takes the type `m.InferInput<typeof TrailCard>`: the output, with a plain list of nodes for the `m.richText()` key. A body from a parsed block fits, and so does one you build by hand, such as `body: []`.
::

## Props that are not strings

A fence attribute is a string, so `write` uses Comark's `:key` form for a number or `false`, and a bare attribute for `true`. A list or an object goes in the YAML props between `---` lines under the opening line.

```ts
import * as v from "valibot";

const Rated = m.block("rated", {
  props: {
    stars: m.number(),
    featured: m.optional(m.boolean(), false),
    tags: v.array(v.string()),
    title: m.string(),
  },
});

m.write(Rated, {
  stars: 4,
  featured: true,
  tags: ["hut", "pass"],
  title: "Marmot Ridge",
  body: [],
});
```

```md [Output]
::rated{:stars="4" featured title="Marmot Ridge"}
---
tags:
  - hut
  - pass
---
::
```

A prop declared with `m.bound` is written as a binding to its own name. `m.write(Signed, { guide: "Ada", body: [] })` gives `::signed{:guide="guide"}`, which reads back when the same object is passed as `data`.

## Write a file

`write` returns a Comark fence by default, and you do not need to import the Comark adapter for it. Pass another adapter to change where the block goes. The [Markdown adapter](/integrations/markdown) writes the props as front matter and the fragments as the body.

```ts
import { markdown } from "markshape/markdown";

m.write(TrailCard, { ...output, stats }, { adapter: markdown({ name: "trail-card" }) });
```

```md [Output]
---
href: /routes/marmot-ridge
variant: outline
---

## Marmot Ridge

- Distance: **8** km
- Climb: 320 m
- Time: 4 h

Download [the map](/maps/marmot.pdf) before you lose signal.
```

## Nodes to Markdown

`m.stringify(nodes)` turns a list of nodes into Markdown text. Use it for the output of `m.richText()`, `m.quote()` or `m.richText()` when you need text and not a rendered component, such as a search index or a plain-text preview.

```ts
m.stringify([
  {
    type: "paragraph",
    children: [
      { type: "text", value: "Download " },
      { type: "link", attrs: { href: "/maps/marmot.pdf" }, children: [{ type: "text", value: "the map" }] },
      { type: "text", value: " before you lose " },
      { type: "strong", children: [{ type: "text", value: "signal" }] },
      { type: "text", value: "." },
    ],
  },
]);
```

```md [Output]
Download [the map](/maps/marmot.pdf) before you lose **signal**.
```

## Where it is used

- [`prompt()`](/guide/prompt) writes each schema's `example` with `write`, so the example an agent reads is Markdown the schema accepts.
- An agent that returns data as JSON can have its answer written as Markdown and stored in a file a person can edit.
- A migration can read old Markdown with one schema and write it with another.

## Next

- [Agent instructions](/guide/prompt), give a schema an example
- [Plain Markdown](/integrations/markdown), read and write whole files
- [Types and renderers](/guide/renderers), render nodes as HTML
