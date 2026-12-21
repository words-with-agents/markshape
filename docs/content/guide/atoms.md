---
title: Atoms
description: Every markshape atom and action with what it reads, what it returns and a one-line example.
navigation.order: 11
navigation.group: Lookup
icon: i-lucide-atom
---

An atom reads a prop, a fragment, or a part of a fragment's inline content. `m.optional` and `m.pipe` wrap any atom, and actions inside `m.pipe` add limits.

## Scalars

A scalar reads a prop, or acts as a part inside `m.entry`, `m.table`, `m.heading`, `m.paragraph` and `m.list`.

| Atom | Returns | Example |
| --- | --- | --- |
| `m.string()` | `string` | `name: m.string()` |
| `m.number()` | `number` from `8` or `"8"` (decimal digits with optional sign and fraction; refuses `0x10`, `1e3`, `1,200`) | `beds: m.number()` |
| `m.boolean()` | `boolean` from `true`, `"true"`, `false`, `"false"` or a bare attribute | `open: m.boolean()` |
| `m.picklist(options)` | one of the options | `level: m.picklist(["easy", "hard"])` |
| `m.flag(schema)` | `true` for bare/`"true"`, `false` for `"false"`, else `schema` | `log: m.flag(m.picklist(["x", "y"]))` |
| `m.bound(schema?)` | `schema` on a [bound prop](/integrations/comark#bound-props) (`:guide="..."`); literals report `prop-literal` | `guide: m.bound(m.string())` |
| `m.array(scalar)` | list from YAML or `:key='[...]'`; see [a list in a prop](/guide/schemas#a-list-in-a-prop) | `tags: m.array(m.string())` |

## Parts

A part reads inline content inside a heading, paragraph, list item or table cell.

| Atom | Returns | Example |
| --- | --- | --- |
| `m.text()` | `string`, marks and HTML tags dropped | `m.heading(m.text())` |
| `m.richText()` | nodes (also a [fragment](#fragments) and a [prop](/guide/schemas#markdown-in-a-prop)) | `m.paragraph(m.richText())` |
| `m.entry(parts, options?)` | object with one key per part | `m.entry({ label: m.text(), value: m.richText() })` |
| `m.link()` | `{ href, text, title? }` from a lone link (also a [fragment](#fragments)) | `m.list(m.link())` |
| `m.image()` | `{ src, alt, title? }` from a lone image (also a [fragment](#fragments)) | `m.table({ hut: m.text(), photo: m.image() })` |

`m.entry` splits at `separator` (`":"` by default) on the first n-1 separators, allowing trailing optional parts to be omitted (`entry-separator` if missing):

```ts
m.list(m.entry({ day: m.text(), hours: m.number(), note: m.optional(m.text()) }, { separator: ";" }));
```

`m.link()` and `m.image()` read items holding only one link or image; extra words report `fragment-invalid` at that item while keeping valid items.

## Fragments

A fragment claims one top-level node per [the claiming rule](/guide/schemas#the-claiming-rule).

| Atom | Claims | Returns | Example |
| --- | --- | --- | --- |
| `m.heading(part?, options?)` | heading (`{ depth }`: 1-6) | part (`m.text()`) | `m.heading(m.text(), { depth: 2 })` |
| `m.paragraph(part?)` | paragraph | part (`m.richText()`) | `m.paragraph(m.text())` |
| `m.list(part?, options?)` | list (`{ ordered }`: boolean) | part per item (`m.richText()`) | `m.list(m.text(), { ordered: true })` |
| `m.list(schema, options?)` | list; see [items with content](#items-with-content) | schema output per item | `m.list(Step, { ordered: true })` |
| `m.table(columns, options?)` | table (`{ rest }`: part for extra columns) | row objects | `m.table({ item: m.text(), grams: m.number() })` |
| `m.code(options?)` | code block (`{ lang }`: string or list) | `{ lang, meta, value, filename?, highlights? }` | `m.code({ lang: ["ts", "js"] })` |
| `m.image()` / `m.link()` | paragraph with one image or link | `{ src, alt, title? }` / `{ href, text, title? }` | `photo: m.image()` |
| `m.quote()` | block quote | nodes | `tip: m.quote()` |
| block schema | first nested block of that name | schema output | `lead: Route` |
| `m.array(schema)` / `m.array([A, B])` | every matching nested block | outputs (tagged with `block` for lists) | `sections: m.array([Hero, Cta])` |
| `m.array(fragment)` | every matching node | outputs in order | `files: m.array(m.code())` |
| `m.richText(options?)` | all unclaimed nodes (`{ blocks }`: allowed names) | nodes in order | `body: m.richText({ blocks: ["tip"] })` |

### Options

Without `depth`, headings match any level. Without `ordered`, lists match both bullets and numbers.

`m.richText({ blocks: [] })` accepts prose only; any unlisted nested block reports [`block-unknown`](/guide/issues#codes) and is omitted. In a code fence, `[src/a.ts]`, `title="src/a.ts"` or `filename="src/a.ts"` sets `filename`. A line range such as `{2,4-5}` sets `highlights`.

### Items with content

Pass a block schema to `m.list(Step)` when list items hold multiple nodes (like a paragraph plus a code block) or task boxes (`checked`, the only prop an item can hold):

```ts
const Step = m.block("step", {
  props: { checked: m.optional(m.boolean()) },
  fragments: { text: m.paragraph(m.text()), code: m.optional(m.code()) },
});
const Guide = m.block("guide", { fragments: { steps: m.list(Step) } });
```

Item content fills `Step`'s fragments by the claiming rule; issues land under the item index (`steps item 2, text`) while keeping sound keys.

### Tables

`m.table` matches headers case-insensitively. Missing optional columns and empty cells in optional columns are omitted (or fall back to their default). Pass `{ rest }` to keep extra columns in each row’s `rest` object and all column names in `headers`:

```ts
m.table({ day: m.text() }, { rest: m.number() });
// Output: { headers: ["Day", "Marmot Ridge"], rows: [{ day: "Sat", rest: { "Marmot Ridge": 320 } }] }
```

A bad cell reports one issue at its row and column (`climbs, data row 2, Marmot Ridge: "steep" is not a number. Write a number such as 8.`), keeping valid rows.

### One file with every fragment

The [Markdown adapter](/integrations/markdown#a-whole-file) reads front matter as props and the body as fragments. Use `m.richText()` to keep any prose the other fragments leave unclaimed.

## Wrappers

| Function | What it does | Example |
| --- | --- | --- |
| `m.optional(atom, fallback?)` | allows missing values; uses `fallback` if given | `m.optional(m.boolean(), false)` |
| `m.pipe(atom \| block \| shape, ...actions)` | adds limits or checks | `m.pipe(m.string(), m.url())` |

## Actions

| Action | Checks | Issue code | Example |
| --- | --- | --- | --- |
| `m.minLength(n)` / `m.maxLength(n)` | string characters or list items | `too-short` / `too-long` | `m.pipe(m.list(), m.maxLength(4))` |
| `m.maxWords(n)` | words in a string or nodes | `too-many-words` | `m.pipe(m.paragraph(), m.maxWords(5))` |
| `m.integer()` | whole number | `not-integer` | `m.pipe(m.number(), m.integer())` |
| `m.minValue(n)` / `m.maxValue(n)` | numeric bounds | `too-small` / `too-large` | `m.pipe(m.number(), m.minValue(1))` |
| `m.regex(regex, fix, options?)` | string pattern | `regex` | `m.regex(/^[A-Z]{3}$/, "Write three capital letters.")` |
| `m.url()` | `http`, `https`, `mailto` URL or path | `url` | `m.pipe(m.string(), m.url())` |
| `m.missing(fix, options?)` | custom fix when missing | `prop-missing`, `fragment-missing` | `m.pipe(m.code(), m.missing("Add a code block."))` |
| `m.check(fn, fix, options?)` | custom predicate or issue list | `check` | `m.check((xs) => xs.length % 2 === 0, "Write an even count.")` |
| `m.meta(meta)` | [editor labels](/guide/schemas#labels-for-an-editor) (no check) | none | `m.pipe(m.string(), m.meta({ title: "Link" }))` |

`fix` in `m.regex` and `m.check` can be a string or `(value) => string`. `m.regex`, `m.check` and `m.missing` accept `{ id }` (exposed as [`rule`](/guide/issues#an-issue)); `m.check` also accepts `{ path }` on blocks and may return an array of `{ path?, fix?, received?, id? }` entries to report multiple issues in order. An entry without a `fix`, a `path` or an `id` takes the one `m.check` was given, and an empty array passes. Actions run on a value that is there, so an optional atom takes them too.

A check receives `{ raw, file }` as its second argument: `raw` holds the unparsed text of a prop or part (undefined for YAML numbers), and `file` holds the source path when provided:

```ts
climb: m.pipe(m.number(), m.check((_, { raw }) => !raw?.startsWith("+"), "Write the metres without a sign.")),
```

```ts
const Skill = m.pipe(
  m.frontmatter({ name: m.string(), description: m.string() }),
  m.check((skill, { file }) => file?.split("/").at(-2) === skill.name, "Give the skill the name of its folder."),
);
```

## Next

- [Issues](/guide/issues), see the sentence each action reports
- [Schemas](/guide/schemas), learn how fragments claim nodes
- [Standard Schema and JSON Schema](/guide/standard-schema), use a Valibot or Zod schema as a prop
