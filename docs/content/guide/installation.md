---
title: Check your first block
description: Install markshape, write the schema of a trail card, read a Comark fence and see the one issue it reports.
navigation.order: 2
navigation.group: Start
icon: i-lucide-download
---

Install the package, write one schema, and check a block that has a mistake. Or paste this prompt into a coding agent:

```text [Prompt]
Follow https://markshape.wordswithagents.com/guide/installation to install markshape, write the trail-card schema, check the block with the missing colon and fix it.
```

## Before you start

- Node.js 22.20 or later.
- `comark` 0.10.1 or later, below 0.11, for the Comark adapter. `vue`, `react` and `svelte` are optional peers, needed only for the renderer entry you import.

::steps
### 1. Install markshape

```sh pm
pnpm add markshape comark
```

### 2. Write the schema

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

### 3. Read a block and check it

The second stat has no colon. The Comark adapter reads the fence and `safeParse` checks it.

```ts [check.ts]
import * as m from "markshape";
import { comark } from "markshape/comark";
import { TrailCard } from "./trail-card.ts";

const source = `::trail-card{variant="outline" href="/routes/marmot-ridge"}
## Marmot Ridge

- Distance: **8** km
- Climb 320 m
::`;

const [block] = await comark().read(source);
const result = m.safeParse(TrailCard, block);

console.log(result.success);
console.log(result.issues);
console.log(result.output.title, result.output.stats?.length);
```

```txt [Output]
false
[
  {
    code: 'entry-separator',
    message: 'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".',
    path: [ 'stats', 1 ],
    block: 'trail-card'
  }
]
Marmot Ridge 1
```

The title and the first stat are still in `output`, so a page can render what is valid.

### 4. Fix it and check again

Write `- Climb: 320 m` in the source and run the file again. `result.success` is `true`, `result.issues` is empty, and `result.output.stats` has two items.
::

## Next

- [Schemas](/guide/schemas), learn what a block, a prop and a fragment are
- [Issues](/guide/issues), look up every issue code and its sentence
- [Types and renderers](/guide/renderers), render the output in Vue, React or Svelte
