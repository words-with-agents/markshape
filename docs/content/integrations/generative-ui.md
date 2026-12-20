---
title: Generative UI
description: Turn block schemas into a json-render catalog or an OpenUI library, and read a spec or a program as the blocks its Markdown would give.
navigation.order: 7
navigation.title: Generative UI
icon: i-lucide-wand-sparkles
---

`markshape/json-render` and `markshape/openui` turn your block schemas into a [json-render](https://github.com/vercel-labs/json-render) catalog or [OpenUI](https://github.com/thesysdev/openui) library and read specs or programs back into blocks for `safeParse` and `write`, without installing either library.

Blocks map to PascalCase components (`trail-card` -> `TrailCard`), nested blocks become components too, and `Markdown` holds prose between components (`richText()` is a Markdown string).

## json-render

`toCatalog(blocks)` emits one entry per component with `props` (JSON Schema of props and data fragments, plus `title`/`description`/`meta` labels; pass to `z.fromJSONSchema` for json-render) and `slots` (`"default"` for a `richText()` body, plus nested block fragment names). `jsonRender({ blocks })` reads a JSON spec or streamed JSON patch lines (`{ "$state": "/path" }` maps to [bound props](/integrations/comark#bound-props); `partial` marks incomplete blocks `open`) and writes specs back via `adapter.write(block)`:

```ts [spec.ts]
import { jsonRender, toCatalog } from "markshape/json-render";

const catalog = toCatalog([TrailCard]); // keys: ["TrailCard", "Markdown"], slots: ["default"]
const adapter = jsonRender({ blocks: [TrailCard] });
const [block] = adapter.read(spec);
const { output } = m.safeParse(TrailCard, block);
m.write(TrailCard, output);
```

## OpenUI

`toLibrarySpec(blocks, { root? })` generates OpenUI component signatures (required fragments/props first, optional last) and `$defs` JSON Schemas. `openui({ blocks })` parses `name = expression` statements (bare or fenced, string children as `Markdown`, statement names as `id`) and writes programs back via `adapter.write(block)`:

```ts [program.ts]
import { openui, toLibrarySpec } from "markshape/openui";

toLibrarySpec([TrailCard], { root: "trail-card" }).components.TrailCard.signature;
// TrailCard(title: string, stats: {label: string, value: string}[], body?: (TrailCard | Markdown)[], href?: string, variant?: "plain" | "outline")
const [block] = openui({ blocks: [TrailCard] }).read(program);
```

## Unsupported constructs and errors

`adapter.errors(source)` reports anything `read` skipped (with code and fix) while returning all sound blocks: cycles, missing roots/children, unknown components, json-render `visible`/`on`/`repeat`/`watch` and non-`$state` expressions, and OpenUI `$name` or dynamic expressions. Variant blocks and duplicate block names throw a `TypeError`.

## Next

- [Standard Schema](/guide/standard-schema), `toJsonSchema` and the schema these entries build on
- [Prompt](/guide/prompt), the same schemas as agent instructions
- [Writing](/guide/writing), `write` and the adapter option
