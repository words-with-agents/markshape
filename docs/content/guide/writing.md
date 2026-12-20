---
title: Writing Markdown
description: Turn data into a Markdown block with write, and nodes into Markdown text with stringify, so that what is written parses back to the same data.
navigation.order: 7
navigation.group: Tasks
icon: i-lucide-pen-line
---

`m.write(schema, data)` is the reverse of `safeParse`: it takes `m.InferInput<typeof Schema>` (output data, accepting plain node arrays such as `body: []` for `m.richText()`) and writes Markdown in schema order that parses back to the same data, omitting props equal to their fallback.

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
  const stats: Trail["stats"] = [...result.output.stats, { label: "Time", value: ["4 h"] }];
  console.log(m.write(TrailCard, { ...result.output, variant: "plain", stats }));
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

## Props that are not strings

Fence attributes are strings, so `m.write` writes numbers and `false` as `:key="..."`, `true` as a bare attribute, lists and objects in the fence's YAML block, and `m.bound` props as `:key="key"`.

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

m.write(Rated, { stars: 4, featured: true, tags: ["hut", "pass"], title: "Marmot Ridge", body: [] });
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

## Write a file

`m.write` outputs a Comark fence by default without importing `markshape/comark`. Pass `{ adapter: markdown({ name: "trail-card" }) }` from [`markshape/markdown`](/integrations/markdown) to write YAML front matter and body instead:

```ts
import { markdown } from "markshape/markdown";

if (result.success) {
  m.write(TrailCard, result.output, { adapter: markdown({ name: "trail-card" }) });
}
```

## Nodes to Markdown

`m.stringify(nodes)` turns a node tuple list (`string | [tag, attrs, ...children]`) into Markdown text for search indexes, previews or migrations:

```ts
m.stringify([
  ["p", {}, "Download ", ["a", { href: "/maps/marmot.pdf" }, "the map"], " before you lose ", ["strong", {}, "signal"], "."],
]);
// "Download [the map](/maps/marmot.pdf) before you lose **signal**."
```

## Where it is used

[`prompt()`](/guide/prompt) also uses `m.write` to render each schema's checked `example`.

## Next

- [Agent instructions](/guide/prompt), give a schema an example
- [Plain Markdown](/integrations/markdown), read and write whole files
- [Types and renderers](/guide/renderers), render nodes as HTML
