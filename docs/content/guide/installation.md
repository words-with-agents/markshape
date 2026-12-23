---
title: Check your first block
description: Install markshape, write the schema of a trail card, read a Comark fence and see the one issue it reports.
navigation.order: 2
navigation.group: Start
icon: i-lucide-download
---

## Before you start

Requires Node.js 22.20+ and `comark` `~0.10.1` for the Comark adapter (`vue`, `react` and `svelte` are optional peers). Or paste this prompt into a coding agent:

```text [Prompt]
Follow https://markshape.wordswithagents.com/guide/installation to install markshape, write the trail-card schema, check the block with the missing colon and fix it.
```

::steps
### 1. Install markshape

```sh pm
pnpm add markshape comark@~0.10.1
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
    stats: m.pipe(m.list(m.entry({ label: m.text(), value: m.richText() })), m.minLength(1), m.maxLength(4)),
    body: m.richText(),
  },
});
export type Trail = m.InferOutput<typeof TrailCard>;
```

### 3. Read a block and check it

The second bullet is missing a colon:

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

Valid parts (`title` and the first stat) stay in `result.output`.

### 4. Fix it and check again

Change `- Climb 320 m` to `- Climb: 320 m` and rerun: `result.success` is `true`, `result.issues` is empty, and `result.output.stats` has both items.
::

## Next

- [Schemas](/guide/schemas), learn what a block, a prop and a fragment are
- [Issues](/guide/issues), look up every issue code and its sentence
- [Types and renderers](/guide/renderers), render the output in Vue, React or Svelte
