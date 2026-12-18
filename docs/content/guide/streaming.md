---
title: Streaming
description: Render a block while a model is still writing it, with partial parsing that holds back the issues of content that has not arrived.
navigation.order: 8
navigation.group: Tasks
icon: i-lucide-radio
---

A block that a model is still writing is not wrong, it is unfinished. With `partial`, markshape reads what has arrived and holds back the issues that only say "not there yet".

```ts [stream.ts]
import * as m from "markshape";
import { comark } from "markshape/comark";
import { TrailCard } from "./trail-card.ts";

const half = `::trail-card{variant="outline"}
## Marmot Ridge

- Distance: **8** km
- Climb`;

const [block] = await comark().read(half, { partial: true });
const result = m.safeParse(TrailCard, block, { partial: block.open });

console.log(block.open, result.success, result.issues, result.pending);
console.log(result.output.title, result.output.stats?.length);
```

```txt [Output]
true false [] [ 'stats' ]
Marmot Ridge 1
```

The fence has no closing `::`, so the adapter marks the block `open`. The title and the first stat are in the output. The second stat has no colon yet, so `stats` is in `pending` and raises no issue.

## Two options, one per step

| Option | What it does |
| --- | --- |
| `comark().read(source, { partial: true })` | closes an unfinished fence so it can be read, and sets `open: true` on a block with no closing `::` |
| `m.safeParse(schema, block, { partial: true })` | moves `prop-missing` and `fragment-missing` into `pending`, and holds back every issue on the block's last node |

The option of `safeParse` alone decides. Pass `{ partial: block.open }` so that only the block still being written is treated as unfinished. A block the model has closed gets a full check.

Without `partial` on `read`, a file is read as written and no block is `open`.

## What the result means

- `success` is `false` while anything is pending, so do not store the output yet.
- `pending` lists the props and fragments that have not arrived or are not complete.
- `issues` holds real problems only: content that is already complete and wrong.

Without `{ partial: true }`, the same half block reports the issue:

```txt
trail-card "Marmot Ridge", stats item 2: "Climb" has no colon. Write it as "label: value".
```

## A whole stream

This table follows one card as it arrives. Each row parses the text so far with `{ partial: block.open }`.

| Last line received | `open` | `success` | `pending` | Output so far |
| --- | --- | --- | --- | --- |
| `::trail-card{variant="outline"` | `true` | `false` | `title`, `stats` | nothing |
| `- D` | `true` | `false` | `stats` | title |
| `- Climb` | `true` | `false` | `stats` | title, 1 stat |
| `- Climb: 320 m`, then `:` | `true` | `true` | none | title, 2 stats |
| `::` | not set | `true` | none | title, 2 stats |

No row has an issue.

## In a component

Parse on every chunk and render what is there. `pending` tells the component what to show a placeholder for.

```ts
function onChunk(text: string) {
  comark()
    .read(text, { partial: true })
    .then(([block]) => {
      if (!block) return;
      const result = m.safeParse(TrailCard, block, { partial: block.open });
      draw(result.output, result.pending, result.issues);
    });
}
```

`draw` is your own function. Every key of `result.output` is optional while `success` is `false`, so a renderer for streamed blocks takes optional keys.

## Next

- [Types and renderers](/guide/renderers), render the output with `Nodes`
- [Issues](/guide/issues), read the issues that are not held back
- [Comark](/integrations/comark), see what the adapter reads
