---
title: Agent instructions
description: Print the instructions an agent reads from the same schemas that check its Markdown, with a checked example per block.
navigation.order: 6
navigation.group: Tasks
icon: i-lucide-scroll-text
---

`m.library(blocks)` groups your schemas. Its `prompt()` method returns Markdown that tells an agent how to write each block.

```ts [prompt.ts]
import * as m from "markshape";
import { Hut } from "./hut.ts";
import { TrailCard } from "./trail-card.ts";

const library = m.library([TrailCard, Hut]);
console.log(library.prompt());
```

````txt [Output]
### `::trail-card`
Trail name, then one stat per line as Label: value.
Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).
Fragments: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).
```md
::trail-card{href="/routes/marmot-ridge" variant="outline"}
## Marmot Ridge

- Distance: **8** km
::
```

### `::hut`
Props: `beds` (number).
Fragments: level 2 heading (`title`), paragraph of up to 5 words (`intro`), numbered items (`steps`), optional table with the columns `item`, `grams` (`gear`), optional `ts` code block (`src`).
````

Each section has the block's `description`, one line for the props, one for the fragments, and the example. Limits from `m.pipe` are in the text: `1 to 4 bullet items`, `paragraph of up to 5 words`. A block with no description or example leaves those lines out.

## Add an example

Give the schema an `example`, written as data of its output type. `prompt()` writes it as Markdown with [`m.write`](/guide/writing).

```ts [trail-card.ts]
export const TrailCard = m.block("trail-card", {
  // description, props and fragments as before
  example: {
    href: "/routes/marmot-ridge",
    variant: "outline",
    title: "Marmot Ridge",
    stats: [
      {
        label: "Distance",
        value: [
          { type: "strong", children: [{ type: "text", value: "8" }] },
          { type: "text", value: " km" },
        ],
      },
    ],
    body: [],
  },
});
```

`m.library` parses every example when you call it, and throws when one breaks its own schema. An agent never reads an example that fails the check.

```txt
The example of short does not parse. short "Too long", title: it has 8 characters and the limit is 3. Remove 5.
```

## Print some blocks

`only` takes block names.

```ts
library.prompt({ only: ["trail-card"] });
```

## Blocks that are files

By default the heading and the example use Comark fence syntax. Pass an adapter and both follow it. With the [Markdown adapter](/integrations/markdown) the heading is the plain name and the example is a file with front matter:

```ts
import { markdown } from "markshape/markdown";

library.prompt({ only: ["trail-card"], adapter: markdown({ name: "trail-card" }) });
```

````txt [Output]
### `trail-card`
Trail name, then one stat per line as Label: value.
Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).
Fragments: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).
```md
---
href: /routes/marmot-ridge
variant: outline
---

## Marmot Ridge

- Distance: **8** km

```
````

## Variants

A block made with [`m.variant`](/guide/schemas#variants) gets one group of lines per shape.

```txt [Output]
### `::notice`
When `type` is `"closed"`:
A closed trail: the reason, then the detours.
Props: `type` (`"closed"`), `until` (text).
Fragments: paragraph (`reason`), bullet items (`detours`).
When `type` is `"weather"` or `"tip"`:
A weather warning or a tip: one heading.
Props: `type` (`"weather"` | `"tip"`).
Fragments: heading (`title`).
```

## The rest of the library

| Member | Returns |
| --- | --- |
| `library.blocks` | the schemas, in the order given |
| `library.get(name)` | the schema with that name, or `undefined` |
| `library.prompt(options?)` | the instructions, as above |

## Next

- [For agents](/guide/agents), run the write and check loop
- [Writing Markdown](/guide/writing), see how an example becomes Markdown
- [Command line](/integrations/cli), print instructions with `markshape prompt`
