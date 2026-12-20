---
title: Migrating
description: What changed in markshape 0.3 and after 0.0.1, old beside new, with the line to write where the call changes shape.
navigation.order: 13
navigation.group: Lookup
icon: i-lucide-arrow-right-left
---

## From 0.2 to 0.3

markshape 0.3 uses Comark's tuple tree directly (`string | [tag, attrs, ...children] | [null, attrs, text]`) instead of a separate AST. Schemas, issues and `safeParse` outputs stay the same; code that inspects or builds nodes changes:

- Use strings for text and tuples for elements. `NodeType` now describes how a tag is read.
- Import `Node`, `Element`, `Comment` and `Attrs` from `markshape`, and `typeOf(node)` from `markshape/comark` or `markshape/markdown`.
- `sourceOf`, `sourcesOf`, `ComarkNode` and `ComarkChild` are removed: nodes are their own source, so `m.nodesOf(output, "code")` already returns Comark's `pre`.
- Use `Element` or `Node` for `ComarkNode`. Pass the node to `comark().from(node, { data })` and read resolved props from the block. Bound attributes keep `:key` and `$.written`.
- Start lines live on `attrs.$.start` (Markdown adapter only); read `issue.line` and never print `$`.
- `issue.node.tag` is always set (`"#text"` or `"#comment"` for non-elements); GitHub alerts parse as `["blockquote", { as: "note" }]`; `fromMdast(tree, { offset })` converts remark/mdast trees.
- Renderers keep their API, Comark renderers can draw nodes directly, and the `comark` peer is `~0.10`.

```ts
// 0.2
m.stringify([{ type: "paragraph", children: [{ type: "text", value: "Hi" }] }]);
// 0.3
m.stringify([["p", {}, "Hi"]]);
```

## From 0.0.1

The old names have no aliases.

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

`m.prompt` is a function, so `library.blocks` and `library.get(name)` are gone. Keep the list of schemas yourself and find one with `blocks.find((schema) => schema.name === name)`.

## Issue codes

Two [issue codes](/guide/issues#codes) follow their actions. Change them where your code or a Vite Doctor suppression names one. The `MARKSHAPE` numbers stay.

| 0.0.1 | Now | Vite Doctor |
| --- | --- | --- |
| `pattern` | `regex` | `MARKSHAPE0018`, rule `markshape/regex` |
| `custom` | `check` | `MARKSHAPE0020`, rule `markshape/check` |

## A block with no fragments

`m.block("note", { props })` with no `fragments` key now defaults to `{ body: m.richText() }` (`body: []` when empty). Add `fragments: {}` to reject content with `content-unexpected`; `m.frontmatter(props)` still has no body.

## Which node a fragment claims

Two fragments of the same type separated by another fragment now keep their side of it, and `m.link()`/`m.image()` claim link/image paragraphs before `m.paragraph()` ([claiming rule](/guide/schemas#the-claiming-rule)). `m.prompt` prints `Fragments, in this order:`.

## Next

- [Atoms](/guide/atoms), look up every atom under its new name
- [Schemas](/guide/schemas#nested-blocks), see a block schema used as a fragment
- [Agent instructions](/guide/prompt), print instructions with `m.prompt`
