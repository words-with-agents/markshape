---
title: Atoms
description: Every markshape atom and action with what it reads, what it returns and a one-line example.
navigation.order: 11
navigation.group: Lookup
icon: i-lucide-atom
---

An atom reads one thing: a prop, a fragment, or a part of a fragment's inline content. `m.optional` and `m.pipe` wrap any atom, and an action inside `m.pipe` adds a limit.

## Scalars

A scalar reads a prop. It also works as a part, inside `m.entry`, `m.table`, `m.heading`, `m.paragraph` and `m.list`.

| Atom | Returns | Example |
| --- | --- | --- |
| `m.string()` | `string` | `name: m.string()` |
| `m.number()` | `number`, from `8` or `"8"`. Text is a number when it is decimal digits with an optional sign and fraction, so `0x10`, `1e3` and `1,200` are refused | `beds: m.number()` |
| `m.flag(schema)` | `true` from a bare attribute or `"true"`, `false` from `"false"`, else what `schema` reads, as in `log`, `log="false"` and `log="x"` | `log: m.flag(m.picklist(["x", "y"]))` |
| `m.bound(schema?)` | what `schema` reads from a prop written as a [binding](/integrations/comark#bound-props), as in `:guide="frontmatter.guide"`. A value written in its place, as in `guide="Ada"`, is a `prop-literal` issue | `guide: m.bound(m.string())` |
| `m.boolean()` | `boolean`, from `true`, `"true"`, `false`, `"false"` or a bare attribute | `open: m.boolean()` |
| `m.picklist(options)` | one of the options | `level: m.picklist(["easy", "hard"])` |
| `m.array(scalar)` | a list with one value per item, from YAML or a `:key='[…]'` attribute. See [a list in a prop](/guide/schemas#a-list-in-a-prop) | `tags: m.array(m.string())` |

## Parts

A part reads the inline content of a heading, a paragraph, a list item or a table cell.

| Atom | Returns | Example |
| --- | --- | --- |
| `m.text()` | `string`, marks and HTML tags dropped | `m.heading(m.text())` |
| `m.richText()` | nodes, so bold and links reach the component. It is a [fragment](#fragments) too, and a [prop](/guide/schemas#markdown-in-a-prop) | `m.paragraph(m.richText())` |
| `m.entry(parts, options?)` | an object with one key per part | `m.entry({ label: m.text(), value: m.richText() })` |
| `m.link()` | `{ href, text, title? }`, from content that is one link and nothing else. It is a [fragment](#fragments) too | `m.list(m.link())` |
| `m.image()` | `{ src, alt, title? }`, from content that is one image and nothing else. It is a [fragment](#fragments) too | `m.table({ hut: m.text(), photo: m.image() })` |

`m.entry` splits the content at a separator, `":"` by default. With n keys it splits at the first n-1 separators, so a value can hold a colon. `{ separator: ";" }` changes it. An optional part may be left off the end:

```ts
m.list(m.entry({ day: m.text(), hours: m.number(), note: m.optional(m.text()) }, { separator: ";" }));
```

`- Monday; 6; over the pass` reads as `{ day: "Monday", hours: 6, note: "over the pass" }` and `- Tuesday; 4` as `{ day: "Tuesday", hours: 4 }`. An item with no separator is an `entry-separator` issue, and the other items stay in the output.

`m.link()` and `m.image()` read a list of links or a gallery without a nested block for each:

```ts
const Gallery = m.block("gallery", {
  fragments: {
    photos: m.list(m.image()),
    links: m.list(m.entry({ label: m.text(), to: m.link() })),
  },
});
```

`- ![The ridge at dawn](/img/ridge.jpg)` reads as `{ src: "/img/ridge.jpg", alt: "The ridge at dawn" }` and `1. Map: [the map](/maps/marmot.pdf)` as `{ label: "Map", to: { href: "/maps/marmot.pdf", text: "the map" } }`. An item with words beside its image is a `fragment-invalid` issue at that item, and the other items stay in the output.

## Fragments

A fragment claims one top-level node of the block. [Schemas](/guide/schemas#the-claiming-rule) has the rule.

| Atom | Claims | Returns | Example |
| --- | --- | --- | --- |
| `m.heading(part?, options?)` | a heading | the part, `m.text()` by default | `m.heading(m.text(), { depth: 2 })` |
| `m.paragraph(part?)` | a paragraph | the part, `m.richText()` by default | `m.paragraph(m.text())` |
| `m.list(part?, options?)` | a list | one part per item, `m.richText()` by default | `m.list(m.text(), { ordered: true })` |
| `m.list(schema, options?)` | a list | one output of the block schema per item. See [items with content](#items-with-content) | `m.list(Step, { ordered: true })` |
| `m.table(columns, options?)` | a table | one object per body row | `m.table({ item: m.text(), grams: m.number() })` |
| `m.code(options?)` | a code block | `{ lang, meta, value }`, with `filename` and `highlights` when the info line has them | `m.code({ lang: ["ts", "js"] })` |
| `m.image()` | a paragraph holding one image | `{ src, alt, title? }` | `photo: m.image()` |
| `m.link()` | a paragraph holding one link | `{ href, text, title? }` | `map: m.link()` |
| `m.quote()` | a block quote | nodes | `tip: m.quote()` |
| a block schema | the first nested block with the schema's name | the output of that schema | `lead: Route` |
| `m.array(schema)` | every nested block with the schema's name | one output per block | `routes: m.array(Route)` |
| `m.array([A, B])` | every nested block with the name of one of the schemas. See [blocks of several names](/guide/schemas#blocks-of-several-names) | one output per block, with its name as `block` | `sections: m.array([Hero, Cta])` |
| `m.array(fragment)` | every node the fragment can claim. See [every node of one kind](/guide/schemas#every-node-of-one-kind) | one output per node | `files: m.array(m.code())` |
| `m.richText(options?)` | every node no other fragment claimed | nodes, in document order | `body: m.richText()` |

`m.richText({ blocks: ["tip"] })` says which nested blocks it may hold, beside those the other fragments claim. Any other is a [`block-unknown`](/guide/issues#codes) issue and is left out of the output. `m.richText({ blocks: [] })` takes prose only.

### Options

- `m.heading` takes `{ depth }`, the heading level from 1 to 6. Without it any level fits.
- `m.list` takes `{ ordered }`: `true` for a numbered list, `false` for bullets. Without it both fit.
- `m.code` takes `{ lang }`, one language or a list of them.
- `m.table` takes `{ rest }`, a part for the columns no key names.

A code block written as `` ```ts [src/a.ts] {2,4-5} `` also returns `filename: "src/a.ts"` and `highlights: [2, 4, 5]`. The file name can sit anywhere in the info line, or be written as `title="src/a.ts"` or `filename="src/a.ts"`. [Schemas](/guide/schemas#nested-blocks) shows nested blocks.

### Items with content

A part reads the one paragraph of an item. A step with a code block under its sentence, or a task with a box, needs more, so `m.list` also takes a block schema and reads each item as that block:

```ts
const Step = m.block("step", {
  props: { checked: m.optional(m.boolean()) },
  fragments: { text: m.paragraph(m.text()), code: m.optional(m.code()) },
});
const Guide = m.block("guide", { fragments: { steps: m.list(Step) } });
```

````md
::guide
- [x] Create the config file.

  ```ts
  export default {};
  ```
- [ ] Pass its path to the plugin.
::
````

```txt [Output]
{
  steps: [
    {
      checked: true,
      text: 'Create the config file.',
      code: { lang: 'ts', value: 'export default {};' }
    },
    { checked: false, text: 'Pass its path to the plugin.' }
  ]
}
```

What an item holds fills the fragments of the schema, by the same [claiming rule](/guide/schemas#the-claiming-rule) as a block. `checked` is the one prop an item has: the box of a task list, `[x]` or `[ ]`. An issue inside an item is placed under its index, as in `steps item 2, text`, and the item stays in the output with the keys that are sound.

### Tables

`m.table` finds a column by its header text, in any case, so the key `grams` reads the column `Grams`. A column of an optional part can be left out of the table, and so can one of its cells: an empty cell reads as a column left out, so the row has no such key, or the fallback when the part has one.

A chart does not know its columns ahead of time. With `{ rest }`, the table keeps every column no key names, and the output changes to the headers as written and the rows:

```ts
m.table({ day: m.text() }, { rest: m.number() });
```

```md
| Day | Marmot Ridge | Heron Lake |
| --- | --- | --- |
| Sat | 320 | 40 |
| Sun | 310 | 45 |
```

```txt [Output]
{
  headers: [ 'Day', 'Marmot Ridge', 'Heron Lake' ],
  rows: [
    { day: 'Sat', rest: { 'Marmot Ridge': 320, 'Heron Lake': 40 } },
    { day: 'Sun', rest: { 'Marmot Ridge': 310, 'Heron Lake': 45 } }
  ]
}
```

A cell the part cannot read is one issue with its row and column, and the other rows stay:

```txt
climbs, data row 2, Marmot Ridge: "steep" is not a number. Write a number such as 8.
```

### One file with every fragment

This Markdown file fills every fragment above, read with the [Markdown adapter](/integrations/markdown):

````md [ridge.md]
---
title: Two days on the ridge
days: 2
level: easy
---
# Marmot Ridge

A loop with **one** hut.

Start early.

- Trailhead
- [Marmot hut](/huts/marmot)

| Item | Grams |
| --- | --- |
| Tent | 1200 |

```xml title="ridge.gpx"
<gpx version="1.1"></gpx>
```

![The ridge at dawn](/img/ridge.jpg "Dawn")

[Download the map](/maps/marmot.pdf)

> Carry two litres of water.

Anything else.
````

The table reads as `[{ item: "Tent", grams: 1200 }]`, the code block as `{ lang: "xml", meta: 'title="ridge.gpx"', value: '<gpx version="1.1"></gpx>' }`, the image as `{ src: "/img/ridge.jpg", alt: "The ridge at dawn", title: "Dawn" }` and the link as `{ href: "/maps/marmot.pdf", text: "Download the map" }`.

## Wrappers

| Function | What it does | Example |
| --- | --- | --- |
| `m.optional(atom)` | the value may be missing, and the output may be `undefined` | `m.optional(m.string())` |
| `m.optional(atom, fallback)` | a missing value reads as the fallback | `m.optional(m.boolean(), false)` |
| `m.pipe(atom, ...actions)` | adds limits to an atom | `m.pipe(m.string(), m.url())` |
| `m.pipe(block, ...actions)` | adds checks to a whole block | [Block checks](/guide/schemas#block-checks) |
| `m.pipe(shape, ...actions)` | adds checks to one shape of a variant | [Variants](/guide/schemas#variants) |

Actions run on a value that is there, so an optional atom takes them too.

## Actions

| Action | Checks | Issue code | Example |
| --- | --- | --- | --- |
| `m.minLength(n)` | characters of a string, or items of a list | `too-short` | `m.pipe(m.string(), m.minLength(3))` |
| `m.maxLength(n)` | characters of a string, or items of a list | `too-long` | `m.pipe(m.list(), m.maxLength(4))` |
| `m.maxWords(n)` | words of a string or of nodes | `too-many-words` | `m.pipe(m.paragraph(), m.maxWords(5))` |
| `m.integer()` | a number with no fraction | `not-integer` | `m.pipe(m.number(), m.integer())` |
| `m.minValue(n)` | a number of at least `n` | `too-small` | `m.pipe(m.number(), m.minValue(1))` |
| `m.maxValue(n)` | a number of at most `n` | `too-large` | `m.pipe(m.number(), m.maxValue(100))` |
| `m.regex(regex, fix, options?)` | a string against a regular expression | `regex` | `m.regex(/^[A-Z]{3}$/, "Write three capital letters.")` |
| `m.url()` | an `http`, `https` or `mailto` URL, or a path | `url` | `m.pipe(m.string(), m.url())` |
| `m.missing(fix, options?)` | nothing: it is the fix of the issue when the prop or fragment is missing | `prop-missing`, `fragment-missing` | `m.pipe(m.code(), m.missing("Add the old track in a code block."))` |
| `m.check(check, fix, options?)` | your own function | `check` | `m.check((items) => items.length % 2 === 0, "Write an even number of steps.")` |
| `m.meta(meta)` | nothing: it holds the [labels an editor shows](/guide/schemas#labels-for-an-editor) | none | `m.pipe(m.string(), m.meta({ title: "Link" }))` |

The `fix` of `m.regex` ends the issue message and the `fix` of `m.check` is the whole problem, so write it as what the author should do. Either `fix` can be a function of the value, for a sentence that quotes it. `m.check` takes `{ path }` on a block, to say which prop or fragment the issue is about. Both take `{ id }`, which the issue carries as [`rule`](/guide/issues#an-issue).

A check that finds several problems returns a list in place of `false`, one `{ path, fix, received, id }` per problem. Each becomes its own issue, in the order of the list. An entry without a `fix`, a `path` or an `id` takes the one `m.check` was given, and an empty list passes.

A check on a string, a number or a boolean gives that value as the `received` of its issue. An entry with its own `received` keeps it.

A check gets the text as it was written as its second argument, `{ raw }`. `m.number()` reads `+320` as `320`, so a check that refuses the sign reads `raw`:

```ts
climb: m.pipe(
  m.number(),
  m.check((_, { raw }) => !raw?.startsWith("+"), "Write the metres without a sign."),
),
```

`raw` is there for a prop and for a part of a fragment. It is `undefined` when the value was not text, such as a number in front matter.

The same argument has `file`, the path of the file the block is in, when the adapter was given one. A check on a skill compares its name with its folder:

```ts
const Skill = m.pipe(
  m.frontmatter({ name: m.string(), description: m.string() }),
  m.check(
    (skill, { file }) => file?.split("/").at(-2) === skill.name,
    "Give the skill the name of its folder.",
  ),
);
```

`m.missing` also takes `{ id }`. A missing `before` then reads `leg "Col", before: the code block is missing. Add the old track in a code block.`

## Next

- [Issues](/guide/issues), see the sentence each action reports
- [Schemas](/guide/schemas), learn how fragments claim nodes
- [Standard Schema and JSON Schema](/guide/standard-schema), use a Valibot or Zod schema as a prop
