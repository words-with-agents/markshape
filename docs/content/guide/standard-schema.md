---
title: Standard Schema and JSON Schema
description: Use a markshape block wherever a Standard Schema is accepted, validate a prop with Valibot or Zod, and export the props as JSON Schema.
navigation.order: 9
navigation.group: Tasks
icon: i-lucide-braces
---

markshape works with the validation tools you already have, in both directions: a block is a Standard Schema, a prop takes one, and the props of a block export as JSON Schema.

## A block is a Standard Schema

Every block has the `~standard` property of [Standard Schema](https://standardschema.dev) version 1, with the vendor `markshape`. A library that takes a Standard Schema takes a block. Its input is a block from an adapter, and its output is the same as `safeParse`.

```ts
const [block] = await comark().read(source);
const result = TrailCard["~standard"].validate(block);
```

A valid block gives `{ value }`. A block with a problem gives `{ issues }`, each with a `message` and a `path`:

```txt [Output]
{
  issues: [
    {
      message: 'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".',
      path: [ 'stats', 1 ]
    }
  ]
}
```

Standard Schema has no place for a partial output, so a failed `validate` has no `value`. Use [`safeParse`](/guide/issues) when you want the valid part too.

## A prop takes a Standard Schema

Inside `props`, any Standard Schema works in place of an atom. Use it when a prop needs a rule the atoms do not have, or a transform. This example uses [Valibot](https://valibot.dev):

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

`::stage{day="3"}` reads as `{ day: 3, huts: 1, body: [] }`: the two props, and the [default body](/guide/schemas#the-default-body) of a block with no fragments. The output type comes from the Valibot schema. When it fails, markshape puts its message inside one `prop-invalid` sentence:

```txt
stage, day: "3.5" is not valid: Write the day as a whole number.
```

A fence gives every attribute as a string, so a schema for a number prop must accept a string, as `day` does. A value written with Comark's `:key` form, such as `:tags='["hut","pass"]'`, arrives as JSON, and `v.array(v.string())` reads it.

Fragments take markshape atoms only, because no other schema library knows what a heading or a list item is.

## JSON Schema

`m.toJsonSchema(schema)` returns the props of a block as JSON Schema, draft 2020-12. Use it for an editor form, a tool definition or a front matter linter.

```ts
console.log(m.toJsonSchema(TrailCard));
```

```txt [Output]
{
  '$schema': 'https://json-schema.org/draft/2020-12/schema',
  title: 'trail-card',
  description: 'Trail name, then one stat per line as Label: value.',
  type: 'object',
  properties: {
    href: { type: 'string', format: 'uri-reference' },
    variant: { type: 'string', enum: [ 'plain', 'outline' ], default: 'plain' }
  },
  required: []
}
```

Fragments are Markdown, not JSON, so they are not in the schema. A block made with [`m.variant`](/guide/schemas#variants) exports a `oneOf` with one object per shape. For the notice block, the two shapes require `["type", "until"]` and `["type"]`. A block with [nested blocks](/guide/schemas#nested-blocks) lists the props of each one under `$defs`, by block name. A `title` on the block replaces its name as the `title`, and a prop with [`m.meta`](/guide/schemas#labels-for-an-editor) has its `title`, `description` and `examples`.

A Valibot or Zod prop is described by its own library when the schema has `~standard.jsonSchema`: a Zod 4 schema does, and a Valibot schema gets it from `toStandardJsonSchema` of `@valibot/to-json-schema`. The agent instructions print the same JSON Schema for that prop. Without it, the prop is `{}`, which allows any value.

## Block Description

`toDescription(schema)` from `markshape/description` returns the whole block as plain JSON: props, fragments, shapes, slots, sections, labels, limits and nested blocks. It is a draft, `markshape: 0`, and it may change in any release. [`spec/block-description.md`](https://github.com/words-with-agents/markshape/blob/main/spec/block-description.md) and `spec/block-description.schema.json` ship in the package.

```ts
import { fromDescription, toDescription } from "markshape/description";

console.log(toDescription(TrailCard).props);
const same = fromDescription(toDescription(TrailCard));
```

```txt [Output]
{
  href: { type: 'string', pipe: [ { type: 'url' } ], optional: true },
  variant: {
    type: 'picklist',
    options: [ 'plain', 'outline' ],
    optional: true,
    fallback: 'plain'
  }
}
```

`fromDescription` gives a schema that reads Markdown as the original does. A `check` is a function, so the description names it by its `id` and `fix`, sets `partial: true`, and the rebuilt schema does not run it.

## Which one to use

| You want | Use |
| --- | --- |
| The valid part of a block and its issues | `m.safeParse` |
| To pass a block to a library that takes Standard Schema | the block itself |
| A rule or a transform on one prop | a Valibot or Zod schema in `props` |
| A form or a tool definition for the props | `m.toJsonSchema` |
| The whole block for a tool that is not TypeScript | `toDescription` |

## Next

- [Schemas](/guide/schemas), see where props sit in a block
- [Front matter](/integrations/frontmatter), check the YAML of a file
- [Atoms](/guide/atoms), look up the atoms a prop can use
