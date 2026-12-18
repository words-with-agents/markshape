---
title: Generative UI
description: Turn block schemas into a json-render catalog or an OpenUI library, and read a spec or a program as the blocks its Markdown would give.
navigation.order: 7
navigation.title: Generative UI
icon: i-lucide-wand-sparkles
---

[json-render](https://github.com/vercel-labs/json-render) and [OpenUI](https://github.com/thesysdev/openui) let a model write a UI as data: a JSON spec, or a short program. Both start from a list of components and their props. `markshape/json-render` and `markshape/openui` build that list from the schemas you already have, and read what the model wrote as blocks, so `safeParse` checks it and `write` prints it as Markdown. Neither entry loads a package of those libraries: a spec, a catalog and a program are plain data in their documented formats.

A block is a component named in PascalCase: `trail-card` is `TrailCard`. Each block nested in it is a component too, and `Markdown` is the prose between components, which neither library has a place for. A `richText()` is a string of Markdown.

## json-render

`toCatalog` gives one entry per component. Its `props` is the JSON Schema of the block's props and data fragments, with the `title`, `description` and `meta` labels of the schema. `slots` names where child components go: `"default"` for a `richText()` body, and one name per fragment that is a nested block.

```ts [catalog.ts]
import { toCatalog } from "markshape/json-render";

const catalog = toCatalog([TrailCard]);
Object.keys(catalog); // ["TrailCard", "Markdown"]
catalog.TrailCard.slots; // ["default"]
catalog.TrailCard.props.required; // ["title", "stats"]
```

json-render takes Zod in its catalog, so pass an entry's `props` to `z.fromJSONSchema`.

`jsonRender` reads a spec, or the lines of JSON patches a model streams to build one. Each element key becomes the block's `id` prop.

```ts [spec.ts]
import { jsonRender } from "markshape/json-render";

const adapter = jsonRender({ blocks: [TrailCard] });
const [block] = adapter.read(spec);
const { output } = m.safeParse(TrailCard, block);

m.write(TrailCard, output);
```

```md [Output]
::trail-card
## Marmot Ridge

- Distance: **8** km

Bring water.
::
```

`adapter.write(block)` gives the spec back. A prop of `{ "$state": "/path" }` is a [bound prop](/integrations/comark#bound-props), and its value is read from the spec's `state`. With `partial`, a block whose child is not in the spec yet is `open`.

## OpenUI

`toLibrarySpec` gives the library as OpenUI documents it: for each component a signature, which is what the model reads, and a JSON Schema in `$defs`. Arguments go in the order a call writes them, so what must be written comes first and the arguments a program leaves out are the last ones. Pass `root` to name the block a program starts from.

```ts [library.ts]
import { toLibrarySpec } from "markshape/openui";

toLibrarySpec([TrailCard], { root: "trail-card" }).components.TrailCard.signature;
```

```txt [Output]
TrailCard(title: string, stats: {label: string, value: string}[], body?: (TrailCard | Markdown)[], href?: string, variant?: "plain" | "outline")
```

`openui` reads a program. A statement is `name = expression`, bare or inside code fences, and a string among the children of a block is `Markdown`. The name of a statement is the block's `id`.

```ts [program.ts]
import { openui } from "markshape/openui";

const adapter = openui({ blocks: [TrailCard] });
const [block] = adapter.read(program);
```

```txt [program]
root = TrailCard("Marmot Ridge", [{label: "Distance", value: "**8** km"}], [note])
note = Markdown("Bring water.")
```

This gives the same block as the spec above, and `adapter.write(block)` prints the program back.

## What the adapters leave out

`errors(source)` returns what `read` left out, each with a `code`, a sentence that names the fix, and the element or statement it is about. `read` still returns every block that is sound.

- Both skip a cycle, a missing child or root, and a component that no block names.
- json-render: `visible`, `on`, `repeat` and `watch` are ignored, and a prop computed with an expression other than `$state` is left out.
- OpenUI: a `$name` statement and any statement that holds more than values, components and references are left out, because OpenUI computes them when it renders.
- A block with variants has no component, and two blocks that share a name throw a `TypeError`.

## Next

- [Standard Schema](/guide/standard-schema), `toJsonSchema` and the schema these entries build on
- [Prompt](/guide/prompt), the same schemas as agent instructions
- [Writing](/guide/writing), `write` and the adapter option
