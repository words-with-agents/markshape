---
title: Agent instructions
description: Print the instructions an agent reads from the same schemas that check its Markdown, with a checked example per block.
navigation.order: 6
navigation.group: Tasks
icon: i-lucide-scroll-text
---

`m.prompt(blocks)` returns Markdown instructing an agent how to write each block: its `description`, `title`, props, fragments with limits, [`m.meta`](/guide/schemas#labels-for-an-editor) labels, and an example.

```ts [prompt.ts]
import * as m from "markshape";
import { Hut } from "./hut.ts";
import { TrailCard } from "./trail-card.ts";

const blocks = [TrailCard, Hut];
console.log(m.prompt(blocks));
```

````txt [Output excerpt]
### `::trail-card`
Trail name, then one stat per line as Label: value.
Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).
Fragments, in this order: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).
```md
::trail-card{href="/routes/marmot-ridge" variant="outline"}
## Marmot Ridge

- Distance: **8** km
::
```
````

A block without an `example` prints a placeholder built from its atoms (first picklist option, `meta.placeholder`, `1` for numbers, one item per list, omitting optionals). Placeholders satisfy atom types but may not meet custom checks or limits.

## Add an example

Add `example` as typed data on the schema; `m.prompt` formats it with [`m.write`](/guide/writing) and validates it immediately, throwing if it breaks the schema:

```ts [trail-card.ts]
export const TrailCard = m.block("trail-card", {
  // description, props and fragments as before
  example: {
    href: "/routes/marmot-ridge",
    variant: "outline",
    title: "Marmot Ridge",
    stats: [{ label: "Distance", value: [["strong", {}, "8"], " km"] }],
    body: [],
  },
});
```

For example, a title longer than three characters in a block named `short` with that limit produces this error.

```txt
The example of short does not parse. short "Too long", title: it has 8 characters and the limit is 3. Remove 5.
```

## Print some blocks

Pass `only` to print named blocks, or `adapter` to change the heading and example syntax (e.g. front matter for whole files with [`markdown()`](/integrations/markdown)):

```ts
import { markdown } from "markshape/markdown";

m.prompt(blocks, { only: ["trail-card"] });
m.prompt(blocks, { only: ["trail-card"], adapter: markdown({ name: "trail-card" }) });
```

## Blocks that are files

With `markdown({ name: "trail-card" })`, the heading uses `trail-card` instead of `::trail-card` and the example uses YAML front matter instead of a fence.

## Variants

A [`m.variant`](/guide/schemas#variants) block prints one `When <key> is ...:` section per shape with its own props, fragments and example:

````txt [Output excerpt]
### `::notice`
When `type` is `"closed"`:
A closed trail: the reason, then the detours.
Props: `type` (`"closed"`), `until` (text).
Fragments, in this order: paragraph (`reason`), bullet items (`detours`).
```md
::notice{type="closed" until="text"}
Text

- Text
::
```
````

## Next

- [For agents](/guide/agents), run the write and check loop
- [Writing Markdown](/guide/writing), see how an example becomes Markdown
- [Command line](/integrations/cli), print instructions with `markshape prompt`
