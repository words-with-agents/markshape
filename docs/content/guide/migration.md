---
title: Migrating from 0.0.1
description: Every name that changed after markshape 0.0.1, old beside new, with the line to write where the call changes shape.
navigation.order: 13
navigation.group: Lookup
icon: i-lucide-arrow-right-left
---

The release after 0.0.1 renames part of the schema API and keeps what each atom does. The old names are gone, with no alias: a schema that uses one fails to compile.

## Names

| 0.0.1 | Now | Before | After |
| --- | --- | --- | --- |
| `m.custom` | `m.check` | `m.custom(fn, fix)` | `m.check(fn, fix)` |
| `m.pattern` | `m.regex` | `m.pattern(/^[A-Z]{3}$/, fix)` | `m.regex(/^[A-Z]{3}$/, fix)` |
| `m.required` | `m.missing` | `m.required(fix)` | `m.missing(fix)` |
| `m.library` | `m.prompt` | `m.library(blocks).prompt({ only })` | `m.prompt(blocks, { only })` |
| `m.rest` | `m.richText` | `body: m.rest({ blocks: ["tip"] })` | `body: m.richText({ blocks: ["tip"] })` |
| `m.inline` | `m.richText` | `m.paragraph(m.inline())` | `m.paragraph(m.richText())` |
| `m.children` | `m.array` | `routes: m.children(Route)` | `routes: m.array(Route)` |
| `m.child` | the block schema itself | `lead: m.child(Route)` | `lead: Route` |
| `m.optional(m.child(…))` | `m.optional` of the schema | `lead: m.optional(m.child(Route))` | `lead: m.optional(Route)` |
| the type `Rest` | `RichText` | `body: Rest` | `body: RichText` |
| the type `Library` | removed | | |

`m.richText()` is one atom for two places. As a fragment it gives what `m.rest()` gave, and as a part what `m.inline()` gave.

`m.prompt` is a function, so `library.blocks` and `library.get(name)` are gone. Keep the list of schemas yourself and find one with `blocks.find((schema) => schema.name === name)`.

## Issue codes

Two [issue codes](/guide/issues#codes) follow their actions. Change them where your code or a Vite Doctor suppression names one. The `MARKSHAPE` numbers stay.

| 0.0.1 | Now | Vite Doctor |
| --- | --- | --- |
| `pattern` | `regex` | `MARKSHAPE0018`, rule `markshape/regex` |
| `custom` | `check` | `MARKSHAPE0020`, rule `markshape/check` |

## A block with no fragments

A shape with no `fragments` key now takes any Markdown and gives it as `body`, as if it said `fragments: { body: m.richText() }`. In 0.0.1 content inside such a block was a `content-unexpected` issue.

| Schema | 0.0.1 | Now |
| --- | --- | --- |
| `m.block("note", { props })` | content is `content-unexpected`, output has the props | content is `output.body`, and an empty block has `body: []` |
| `m.block("note", { props, fragments: {} })` | the same | the same: content is `content-unexpected` |
| `m.frontmatter(props)` | no body | no body |

Add `fragments: {}` to a block that must stay empty. `m.write` takes the key too, so pass `body: []` for a block written with props alone, and rename a prop called `body` or add `fragments: {}` beside it, because `m.block` now throws on it. Each shape of a `m.variant` follows the same rule.

## Which node a fragment claims

Two fragments of one type with another fragment declared between them now keep their side of it, and `m.link()` and `m.image()` claim their paragraph before `m.paragraph()` wherever they are declared: see [the claiming rule](/guide/schemas#the-claiming-rule). In 0.0.1 a lone paragraph under the heading went to a paragraph fragment declared above it. `m.prompt` now lists two or more fragments as `Fragments, in this order:`.

## Next

- [Atoms](/guide/atoms), look up every atom under its new name
- [Schemas](/guide/schemas#nested-blocks), see a block schema used as a fragment
- [Agent instructions](/guide/prompt), print instructions with `m.prompt`
