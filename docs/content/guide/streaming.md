---
title: Streaming
description: Render a block while a model is still writing it, with partial parsing that holds back the issues of content that has not arrived.
navigation.order: 8
navigation.group: Tasks
icon: i-lucide-radio
---

With `partial`, markshape parses what has arrived of an unfinished block and holds back issues caused by incomplete input instead of reporting errors mid-stream.

```ts [stream.ts]
import * as m from "markshape";
import { comark } from "markshape/comark";
import { TrailCard } from "./trail-card.ts";

const half = '::trail-card{variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n- Climb';
const [block] = await comark().read(half, { partial: true });
const result = m.safeParse(TrailCard, block, { partial: block.open });
// block.open === true, result.success === false, result.issues.length === 0
// result.pending contains "stats"
// result.output.title === "Marmot Ridge", result.output.stats?.length === 1
```

## Two options, one per step

| Option | Effect |
| --- | --- |
| `comark().read(source, { partial: true })` | auto-closes unfinished fences and marks them `open: true` |
| `m.safeParse(schema, block, { partial: true })` | moves missing props/fragments to `pending` and suppresses issues on the last node |

Pass `{ partial: block.open }` so closed blocks receive a full check. Without `{ partial: true }`, the half block above reports `trail-card "Marmot Ridge", stats item 2: "Climb" has no colon. Write it as "label: value".`

## What the result means

While anything is pending, `success` is `false` (every output key is optional), `pending` names incomplete fields for placeholders, and `issues` reports only finished, invalid content.

## A whole stream

| Last line received | `open` | `success` | `pending` | Output so far |
| --- | --- | --- | --- | --- |
| `::trail-card{variant="outline"` | `true` | `false` | `title`, `stats` | nothing |
| `- D` | `true` | `false` | `stats` | title |
| `- Climb` | `true` | `false` | `stats` | title, 1 stat |
| `- Climb: 320 m`, then `:` | `true` | `true` | none | title, 2 stats |
| `::` | not set | `true` | none | title, 2 stats |

## In a component

Create one adapter per answer and pass all text received so far to `onChunk`. The adapter keeps the blocks it has finished, so a new `comark()` in every chunk reads the whole answer again. In your `draw` function, show placeholders for pending fields.

```ts
const adapter = comark();

function onChunk(text: string) {
  adapter
    .read(text, { partial: true })
    .then(([block]) => {
      if (!block) return;
      const result = m.safeParse(TrailCard, block, { partial: block.open });
      draw(result.output, result.pending, result.issues);
    });
}
```

In Vue, keep the result in a `shallowRef`. A `ref` makes every node of the answer reactive on each chunk.

## Next

- [Types and renderers](/guide/renderers), render the output with `Nodes`
- [Issues](/guide/issues), read the issues that are not held back
- [Comark](/integrations/comark), see what the adapter reads
