---
title: Issues
description: What safeParse returns, the format of an issue message, every issue code with a real sentence, and how the valid part of a block stays in the output.
navigation.order: 12
navigation.group: Lookup
icon: i-lucide-circle-alert
---

`m.safeParse(schema, block)` never throws. It returns `{ success: true, output, issues: [], pending: [] }` or `{ success: false, output: InferFailed<S>, issues, pending }` (where `pending` is used when [streaming](/guide/streaming) and a throwing check becomes a `check` issue).

Valid keys stay in `output` beside issues: only the failing item or key is dropped, so a page can still render the valid part. On failure, `InferFailed<S>` marks every key (and nested block keys) optional while keeping whole list items and table rows intact.

## An issue

### The message

Every issue builds `message` as `<block> "<label>", <where>: <problem>. <fix>.` from its structured fields (counting items from 1 in `where`, from 0 in `path`):

| Field | Holds |
| --- | --- |
| `code` | one of the stable codes below |
| `message` | one sentence naming block, place, problem and fix |
| `path` | output keys, e.g. `["stats", 1]` |
| `block` | block name |
| `label` | first heading text (or `title` prop), when present |
| `where` | author-facing place (`stats item 2`), empty for the block itself |
| `problem` / `fix` | what is wrong and how to fix it |
| `received` | refused value (text read or check input) |
| `rule` | `id` from `m.regex`, `m.check`, `m.missing` or a check entry |
| `node` | `{ type, tag }` on `content-unexpected` and `block-unknown` (`"#text"` / `"#comment"` for non-elements) |
| `file` / `line` | file path and start line when provided by the adapter |

## Codes

Each code is an anchor on this page (e.g. `#prop-missing`) linked by [Vite Doctor](/integrations/vite-doctor).

| Code | When | Example message |
| --- | --- | --- |
| `prop-missing`{#prop-missing} | required prop absent | `hut "Marmot hut", beds: the prop is missing. Add it to the block.` |
| `prop-invalid`{#prop-invalid} | wrong prop type or picklist option | `hut "Marmot hut", beds: "many" is not a number. Write a number such as 8.` |
| `prop-unbound`{#prop-unbound} | `:prop` path missing from data | ``card, title: `:title` points at frontmatter.name, which is not in the data. Fix the path, or write title="…" with the value.`` |
| `prop-unsafe`{#prop-unsafe} | value stripped by Comark as unsafe | ``screenshot, href: `:href` gives "javascript:alert(1)", which Comark leaves out as unsafe. Bind an http or https URL, or a path.`` |
| `prop-literal`{#prop-literal} | literal value given to `m.bound` | `leg "Col", guide: "Ada" is written as a value, and the prop takes a binding. Write :guide="…" with a path into the data, such as frontmatter.guide.` |
| `prop-unknown`{#prop-unknown} | undeclared prop | `hut "Marmot hut", colour: the block has no such prop. Remove it, or use one of beds, open, code, name, site.` |
| `fragment-missing`{#fragment-missing} | required fragment absent | `trail-card, title: the heading is missing. Add a heading.` |
| `fragment-invalid`{#fragment-invalid} | node options or content mismatch | `hut "Marmot hut", title: the heading is level 1. Write it with ##.` |
| `content-unexpected`{#content-unexpected} | unclaimed node or extra item content | `hut "Marmot hut": the paragraph "Extra paragraph." fits no fragment. Remove it.` |
| `block-unknown`{#block-unknown} | nested block excluded by `m.richText({ blocks })` | `leg "Col", body: the warning block is not one this block takes. Remove it, or use the tip block.` |
| `entry-separator`{#entry-separator} | `m.entry` item missing separator | `trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".` |
| `too-short`{#too-short} | `m.minLength` | `hut "Marmot hut", name: it has 2 characters and needs at least 3. Add 1 more.` |
| `too-long`{#too-long} | `m.maxLength` | `trail-card "T", stats: it has 5 items and the limit is 4. Remove 1.` |
| `too-many-words`{#too-many-words} | `m.maxWords` | `hut "Marmot hut", intro: it has 9 words and the limit is 5. Cut 4.` |
| `not-integer`{#not-integer} | `m.integer` | `size, line: 2.5 is not a whole number. Write it without a fraction.` |
| `too-small`{#too-small} | `m.minValue` | `size, line: 0 is below 1. Write 1 or more.` |
| `too-large`{#too-large} | `m.maxValue` | `size, percent: 101 is above 100. Write 100 or less.` |
| `regex`{#regex} | `m.regex` | `hut "Marmot hut", code: "mrh" does not match. Write three capital letters, such as "MRH".` |
| `url`{#url} | `m.url` | `hut "Marmot hut", site: "ftp://example.com/hut" is not a link a page can use. Write an http, https or mailto URL, or a path.` |
| `check`{#check} | `m.check` | `hut "Marmot hut", steps: Write an even number of steps.` |
| `variant-unknown`{#variant-unknown} | `m.variant` prop matches no shape | `notice "Hi", type: "party" matches no variant. Write "closed", "weather" or "tip".` |

## Order and hints

Issues for a block always appear in this order: unknown variant, written props in source order, missing props in schema order, fragments (and nested blocks) in schema order, unexpected content in document order, and block checks in `m.pipe` order.

Typos within two edits suggest the closest name or option, and missing fragments name their neighbour:

```txt
trail-card "T", variant: "outlin" is not an option. Did you mean "outline"?
trail-card "T", hreff: the block has no such prop. Did you mean `href`?
trail-card "T", stats: the list is missing. Add a list after the heading.
```

Nested paths drill into entries, tables and [nested blocks](/guide/schemas#nested-blocks): `times, rows item 4, hours` (`["rows", 3, "hours"]`), `data row 2, km`, or `route 2, label`.

## Next

- [Atoms](/guide/atoms), see which atom or action raises each code
- [Streaming](/guide/streaming), hold back issues on a block still being written
- [Command line](/integrations/cli), print the issues of a folder of files
- [Vite Doctor](/integrations/vite-doctor), report them in a Doctor run
