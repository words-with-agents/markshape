---
title: Migrating
description: What changed in markshape 0.3 and after 0.0.1, old beside new, with the line to write where the call changes shape.
navigation.order: 13
navigation.group: Lookup
icon: i-lucide-arrow-right-left
---

## From 0.2 to 0.3

markshape 0.3 uses Comark's tuple tree directly (`string | [tag, attrs, ...children] | [null, attrs, text]`) instead of a separate AST. Schemas, issues and `safeParse` outputs stay the same; code that inspects or builds nodes changes:

- Replace object nodes (`{ type: "text", value: "Hi" }`) with tuples: `m.stringify([["p", {}, "Hi"]])`.
- Import `Node`, `Element`, `Comment` and `Attrs` from `markshape`, and `typeOf(node)` from `markshape/comark` or `markshape/markdown`.
- `sourceOf`, `sourcesOf`, `ComarkNode` and `ComarkChild` are removed: nodes are their own source, so `m.nodesOf(output, "code")` already returns Comark's `pre`.
- Start lines live on `attrs.$.start` (Markdown adapter only); read `issue.line` and never print `$`.
- `issue.node.tag` is always set (`"#text"` or `"#comment"` for non-elements); GitHub alerts parse as `["blockquote", { as: "note" }]`; `fromMdast(tree, { offset })` converts remark/mdast trees.
- Renderers keep their API, Comark renderers can draw nodes directly, and the `comark` peer is `~0.10`.

## From 0.0.1

Renamed atoms and types (old names removed with no alias):

| 0.0.1 | Now | Example |
| --- | --- | --- |
| `m.custom` / `m.pattern` / `m.required` | `m.check` / `m.regex` / `m.missing` | `m.check(fn, fix)` |
| `m.library(blocks).prompt(opts)` | `m.prompt(blocks, opts)` | `m.prompt(blocks, { only })` |
| `m.rest` / `m.inline` / type `Rest` | `m.richText` / type `RichText` | `body: m.richText({ blocks: ["tip"] })` |
| `m.children(Route)` / `m.child(Route)` | `m.array(Route)` / `Route` | `lead: m.optional(Route)` |
| issue `pattern` / `custom` | `regex` / `check` | `MARKSHAPE0018` / `MARKSHAPE0020` |

Behaviour changes since 0.0.1:

- **Default body:** `m.block("note", { props })` with no `fragments` key now defaults to `{ body: m.richText() }` (`body: []` when empty). Add `fragments: {}` for empty blocks; `m.frontmatter(props)` still has no body.
- **Claiming order:** Two fragments of the same type separated by another fragment now keep their side of it, and `m.link()`/`m.image()` claim link/image paragraphs before `m.paragraph()` ([claiming rule](/guide/schemas#the-claiming-rule)). `m.prompt` prints `Fragments, in this order:`.

## Next

- [Atoms](/guide/atoms), look up every atom under its new name
- [Schemas](/guide/schemas#nested-blocks), see a block schema used as a fragment
- [Agent instructions](/guide/prompt), print instructions with `m.prompt`
