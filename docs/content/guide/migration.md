---
title: Migrating
description: What changed in markshape 0.3 and after 0.0.1, old beside new, with the line to write where the call changes shape.
navigation.order: 13
navigation.group: Lookup
icon: i-lucide-arrow-right-left
---

## From 0.2 to 0.3

markshape 0.3 reads and writes Comark's own tree. A node is a string or an element `[tag, attrs, ...children]`, and markshape keeps no model of its own beside it. Schemas, issues and the output of `safeParse` do not change. Code that reads, builds or renders nodes does.

- A node has no `type`, `value`, `children` or `line`. A text is a string. An element is `["strong", {}, "8"]`, with `attrs` as its second item and its children after it. A comment is `[null, attrs, text]`. Rewrite a node you build by hand, such as `{ type: "text", value: "4 h" }` to `"4 h"`.
- Read a node with `typeOf(node)` from `markshape/comark` or `markshape/markdown`, which gives `heading` for `h2` and `block` for a component. `NodeType` is now the kind a tag is read as, not a field.
- Import the types `Node`, `Element`, `Comment` and `Attrs` from `markshape`.
- `sourceOf`, `sourcesOf`, `ComarkNode` and `ComarkChild` are gone from `markshape/comark`. A node is its own source, so `m.nodesOf(output, "code")` already gives the `pre` with its highlighted lines. Use `Element` or `Node` where you wrote `ComarkNode`. A lone line in a block is a `p` element with Comark's children.
- `comark().from(node, { data })` takes the same node and its `children` are Comark's own.
- The line of a node is `attrs.$.start`, written by the Markdown adapter only. A Comark parse has no lines, as before. Read it as `issue.line`, and never print `$`.
- A bound prop keeps its `:key` in Comark's attrs, with `$.written`. The resolved props of a component come from its block, not from the element.
- `issue.node` is `{ type, tag }` and `tag` is always set: `"#text"` or `"#comment"` for a node that is not an element.
- A GitHub alert is `["blockquote", { as: "note" }]` in both adapters, read as the block `note` and written back as `> [!NOTE]`.
- `fromMdast(tree, { offset })` in `markshape/markdown` turns an mdast tree into the same nodes. Use it when you already run remark. `toMdast` does not exist.
- `markshape/vue`, `markshape/react` and `markshape/svelte` keep their API. Comark's renderers can draw the same nodes, as `<MarkdownDocument :value="{ nodes }">`.
- The `comark` peer is `~0.10`.

```ts
// 0.2
m.stringify([{ type: "paragraph", children: [{ type: "text", value: "Hi" }] }]);
// 0.3
m.stringify([["p", {}, "Hi"]]);
```

## From 0.0.1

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
