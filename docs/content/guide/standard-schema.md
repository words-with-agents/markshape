---
title: Standard Schema and JSON Schema
description: Use a markshape block wherever a Standard Schema is accepted, validate a prop with Valibot or Zod, and export the props as JSON Schema.
navigation.order: 9
navigation.group: Tasks
icon: i-lucide-braces
---

markshape integrates in both directions: every block implements [Standard Schema](https://standardschema.dev) v1 (`vendor: "markshape"`), any prop accepts a Standard Schema, and props export as JSON Schema or full Block Descriptions.

## A block is a Standard Schema

Pass any block schema to tools expecting Standard Schema. `validate(block)` returns `{ value }` on success or `{ issues: [{ message, path }] }` on failure (use [`safeParse`](/guide/issues) when you also want valid partial output):

```ts
const [block] = await comark().read(source);
const result = TrailCard["~standard"].validate(block);
```

## A prop takes a Standard Schema

Use a Valibot or Zod schema inside `props` for custom rules or transforms (fragments require markshape atoms). Because fence attributes arrive as strings, parse from string unless using `:key='[...]'` JSON attributes:

```ts [stage.ts]
import * as m from "markshape";
import * as v from "valibot";

export const Stage = m.block("stage", {
  props: {
    day: v.pipe(v.string(), v.transform(Number), v.integer("Write the day as a whole number")),
    huts: v.optional(v.number(), 1),
  },
});
```

`::stage{day="3"}` reads as `{ day: 3, huts: 1, body: [] }`; `"3.5"` reports `stage, day: "3.5" is not valid: Write the day as a whole number.`

## JSON Schema

`m.toJsonSchema(schema)` exports props as JSON Schema draft 2020-12 (omitting Markdown fragments), emitting `oneOf` for [`m.variant`](/guide/schemas#variants), `$defs` for [nested blocks](/guide/schemas#nested-blocks), and `title`/`description`/`examples`/`x-meta` from [`m.meta`](/guide/schemas#labels-for-an-editor). Standard Schema props with `~standard.jsonSchema` (Zod 4, or Valibot via `toStandardJsonSchema` from `@valibot/to-json-schema`) export their own schema and appear in `prompt()`; others export `{}`.

```ts
m.toJsonSchema(TrailCard);
// { $schema: ".../draft/2020-12/schema", title: "trail-card", type: "object",
//   properties: { href: { type: "string", format: "uri-reference" },
//                 variant: { type: "string", enum: ["plain", "outline"], default: "plain" } }, required: [] }
```

## Block Description

`toDescription(schema)` and `fromDescription(desc)` from `markshape/description` serialize the full block (props, fragments, shapes, slots, sections, labels, limits, nested blocks) as draft `markshape: 0` JSON matching [`spec/block-description.md`](https://github.com/words-with-agents/markshape/blob/main/spec/block-description.md). Custom `check` functions are recorded by `id` and `fix` with `partial: true` and are skipped on rebuild.

```ts
import { fromDescription, toDescription } from "markshape/description";

const same = fromDescription(toDescription(TrailCard));
```

## Which one to use

| Goal | Use |
| --- | --- |
| Valid partial output and issues | `m.safeParse` |
| Standard Schema consumer | the block schema directly |
| Custom prop rule or transform | Valibot or Zod inside `props` |
| Prop form or tool definition | `m.toJsonSchema` |
| Full non-TypeScript block metadata | `toDescription` |

## Next

- [Schemas](/guide/schemas), see where props sit in a block
- [Front matter](/integrations/frontmatter), check the YAML of a file
- [Atoms](/guide/atoms), look up the atoms a prop can use
