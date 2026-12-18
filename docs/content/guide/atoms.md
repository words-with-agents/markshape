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
| `m.number()` | `number`, from `8` or `"8"` | `beds: m.number()` |
| `m.boolean()` | `boolean`, from `true`, `"true"`, `false`, `"false"` or a bare attribute | `open: m.boolean()` |
| `m.picklist(options)` | one of the options | `level: m.picklist(["easy", "hard"])` |

## Parts

A part reads the inline content of a heading, a paragraph, a list item or a table cell.

| Atom | Returns | Example |
| --- | --- | --- |
| `m.text()` | `string`, marks dropped | `m.heading(m.text())` |
| `m.inline()` | nodes, so bold and links reach the component | `m.paragraph(m.inline())` |
| `m.entry(parts, options?)` | an object with one key per part | `m.entry({ label: m.text(), value: m.inline() })` |

`m.entry` splits the content at a separator, `":"` by default. With n keys it splits at the first n-1 separators, so a value can hold a colon. `{ separator: ";" }` changes it. An optional part may be left off the end:

```ts
m.list(m.entry({ day: m.text(), hours: m.number(), note: m.optional(m.text()) }, { separator: ";" }));
```

`- Monday; 6; over the pass` reads as `{ day: "Monday", hours: 6, note: "over the pass" }` and `- Tuesday; 4` as `{ day: "Tuesday", hours: 4 }`. An item with no separator is an `entry-separator` issue, and the other items stay in the output.

## Fragments

A fragment claims one top-level node of the block. [Schemas](/guide/schemas#the-claiming-rule) has the rule.

| Atom | Claims | Returns | Example |
| --- | --- | --- | --- |
| `m.heading(part?, options?)` | a heading | the part, `m.text()` by default | `m.heading(m.text(), { depth: 2 })` |
| `m.paragraph(part?)` | a paragraph | the part, `m.inline()` by default | `m.paragraph(m.text())` |
| `m.list(part?, options?)` | a list | one part per item, `m.inline()` by default | `m.list(m.text(), { ordered: true })` |
| `m.table(columns)` | a table | one object per body row | `m.table({ item: m.text(), grams: m.number() })` |
| `m.code(options?)` | a code block | `{ lang, meta, value }` | `m.code({ lang: ["ts", "js"] })` |
| `m.image()` | a paragraph holding one image | `{ src, alt, title? }` | `photo: m.image()` |
| `m.link()` | a paragraph holding one link | `{ href, text, title? }` | `map: m.link()` |
| `m.quote()` | a block quote | nodes | `tip: m.quote()` |
| `m.rest()` | every node no other fragment claimed | nodes, in document order | `body: m.rest()` |

### Options

- `m.heading` takes `{ depth }`, the heading level from 1 to 6. Without it any level fits.
- `m.list` takes `{ ordered }`: `true` for a numbered list, `false` for bullets. Without it both fit.
- `m.code` takes `{ lang }`, one language or a list of them.

### Tables

`m.table` finds a column by its header text, in any case, so the key `grams` reads the column `Grams`. A column of an optional part can be left out of the table.

::warning
An optional column that is in the table with an empty cell is reported as `fragment-invalid`, and the row is dropped. Leave the column out, or fill every cell.
::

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

Actions run on a value that is there, so an optional atom takes them too.

## Actions

| Action | Checks | Issue code | Example |
| --- | --- | --- | --- |
| `m.minLength(n)` | characters of a string, or items of a list | `too-short` | `m.pipe(m.string(), m.minLength(3))` |
| `m.maxLength(n)` | characters of a string, or items of a list | `too-long` | `m.pipe(m.list(), m.maxLength(4))` |
| `m.maxWords(n)` | words of a string or of nodes | `too-many-words` | `m.pipe(m.paragraph(), m.maxWords(5))` |
| `m.pattern(regex, fix)` | a string against a regular expression | `pattern` | `m.pattern(/^[A-Z]{3}$/, "Write three capital letters.")` |
| `m.url()` | an `http`, `https` or `mailto` URL, or a path | `url` | `m.pipe(m.string(), m.url())` |
| `m.custom(check, fix)` | your own function | `custom` | `m.custom((items) => items.length % 2 === 0, "Write an even number of steps.")` |

The `fix` of `m.pattern` ends the issue message and the `fix` of `m.custom` is the whole problem, so write it as what the author should do.

## Next

- [Issues](/guide/issues), see the sentence each action reports
- [Schemas](/guide/schemas), learn how fragments claim nodes
- [Standard Schema and JSON Schema](/guide/standard-schema), use a Valibot or Zod schema as a prop
