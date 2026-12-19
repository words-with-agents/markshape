---
title: Schemas
description: How a markshape schema names a block, its props and its fragments, and the rule that decides which Markdown node each fragment takes.
navigation.order: 4
navigation.group: Concepts
icon: i-lucide-shapes
---

A schema describes one block: its name, its props and its fragments. `safeParse` reads a block against it and returns one flat object with a key per prop and per fragment.

## Blocks

`m.block(name, shape)` takes the name the block has in Markdown and a shape. Every part of the shape is optional.

```ts [hut.ts]
import * as m from "markshape";

export const Hut = m.block("hut", {
  description: "A mountain hut: its name, a short intro and the steps to book it.",
  props: {
    beds: m.number(),
    open: m.optional(m.boolean(), false),
  },
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    intro: m.pipe(m.paragraph(), m.maxWords(5)),
    steps: m.list(m.text(), { ordered: true }),
  },
});
```

`description` and `example` feed the [agent instructions](/guide/prompt). An adapter decides where the block sits: a [Comark fence](/integrations/comark) named `hut`, or a [Markdown file](/integrations/markdown).

## Props

A prop is an attribute of the fence or a key of the front matter. A fence gives every attribute as a string, so `m.number()` reads `"12"` as `12` and a bare attribute such as `open` reads as `true`.

```md
::hut{beds="12" open}
## Marmot hut

Short intro.

1. One
2. Two
::
```

```txt [Output]
{
  beds: 12,
  open: true,
  title: 'Marmot hut',
  intro: [ { type: 'text', value: 'Short intro.' } ],
  steps: [ 'One', 'Two' ]
}
```

A prop that is not optional and is not there is a `prop-missing` issue. A prop the schema does not name is `prop-unknown`, unless the shape says `loose: true`: the prop is then left out of the output and raises nothing. `id`, `class`, `style` and every `data-*` and `aria-*` attribute are always allowed, so `::hut{#marmot .wide data-test="hut" aria-label="Hut"}` raises nothing for them. A prop also takes any [Standard Schema](/guide/standard-schema), such as a Valibot or Zod schema.

### Markdown in a prop

`m.richText()` as a prop is one line of Markdown, such as a title with a word in bold. The output is nodes, like any rich text.

```ts [banner.ts]
export const Banner = m.block("banner", { props: { title: m.richText() }, fragments: {} });
```

```md
::banner{title="Open **all** winter"}
::
```

Pass the schemas to the adapter and it parses the line. `m.write` prints the nodes back as the same attribute.

```ts
const [block] = await comark().read(source, { blocks: [Banner] });
m.safeParse(Banner, block).output;
```

```txt [Output]
{
  title: [
    { type: 'text', value: 'Open ' },
    { type: 'strong', children: [ { type: 'text', value: 'all' } ] },
    { type: 'text', value: ' winter' }
  ]
}
```

Without `blocks` the adapter leaves the string as it is, and the output is one text node that holds it. [`markdown()`](/integrations/markdown) takes the same option for a key of the front matter.

### A list in a prop

`m.array(scalar)` is a list. Each item is read by the scalar, with its limits, and `m.minLength` and `m.maxLength` on the array count the items.

```ts [post.ts]
export const Post = m.block("post", {
  props: { tags: m.pipe(m.array(m.string()), m.minLength(1)) },
  fragments: {},
});
```

A plain attribute is text, so a fence holds a list in Comark's `:key` form, which is JSON, or in the YAML props under its opening line. Front matter holds it as YAML.

```md
::post{:tags='["hut", "pass"]'}
::
```

```txt [Output]
{ tags: [ 'hut', 'pass' ] }
```

An item the scalar refuses is an issue at its place, and the prop is left out of the output:

```txt
post, tags item 2: 7 is not text. Put it in quotes.
```

A list that is not written reads as `[]`, never as `prop-missing`, so `m.minLength(1)` is what asks for an item. [`m.write`](/guide/writing#props-that-are-not-strings) prints the list in the YAML props. An object or a list of objects is still a [Standard Schema](/guide/standard-schema) prop.

## Fragments

A fragment is one top-level Markdown node inside the block: a heading, a paragraph, a list, a table, a code block, an image, a link or a quote. Most fragment atoms take a part, which says how to read the inline content: `m.text()` gives a string with the marks dropped, and `m.richText()` gives nodes so bold and links reach the component. [Atoms](/guide/atoms) lists them all.

A prop and a fragment cannot share a name, because both land in the same object. `m.block` throws when they do:

```txt
card uses "title" for a prop and a fragment. Rename one: both land in the same object.
```

### The default body

A shape with no `fragments` key takes any Markdown and gives it as `body`, as if it said `fragments: { body: m.richText() }`. A shape that names a fragment gets only the ones it names.

```ts [note.ts]
export const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
```

```md
::note{tone="warn"}
Bring **two** litres.
::
```

```txt [Output]
{
  tone: 'warn',
  body: [ { type: 'paragraph', children: [ /* text, strong, text */ ] } ]
}
```

Write `fragments: {}` for a block that takes no content. Anything inside it is then an issue:

```txt
divider: the paragraph "Bring water." fits no fragment. Remove it.
```

## The claiming rule

Fragments claim nodes by type, never by position. In schema order, each fragment takes the first unclaimed node it can read. `m.richText()` takes what is left, in document order. So a blank line, a moved paragraph, or the list written before the heading changes nothing.

Two fragments of the same type claim in schema order: with `intro: m.paragraph()` and `lead: m.paragraph(m.text())`, the first paragraph is `intro` and the second is `lead`. With one paragraph, `lead` is the fragment that is missing.

When another kind of fragment is declared between them, each keeps its side of it. With `eyebrow: m.optional(m.paragraph())`, `title: m.heading()` and `description: m.optional(m.paragraph())`, a paragraph above the heading is `eyebrow` and one under it is `description`, also when it is the only paragraph. The rule in one sentence: a fragment never claims a node past the node of a fragment declared after it, or before the node of a fragment declared before it. It applies to a fragment whose type is declared twice, so a schema with one fragment of each type still reads in any order.

`m.link()` and `m.image()` claim a paragraph that holds only a link or only an image before any `m.paragraph()` does, wherever they are declared.

A required fragment whose options fit no node claims the first unclaimed node of its type and reports `fragment-invalid`. Here the schema asks for a level 3 heading, a `ts` or `js` code block and a numbered list, and the block has a level 2 heading, a `py` block and bullets:

```txt
snippet "Title", title: the heading is level 2. Write it with ###.
snippet "Title", source: the code block is "py". Open it with ```ts.
snippet "Title", steps: the list has bullets. Number its items, as in 1. and 2.
```

A node no fragment claims, in a schema with no `m.richText()`, is a `content-unexpected` issue. `m.richText()` takes any nested block unless it [names the ones it takes](/guide/atoms#fragments).

### Every node of one kind

`m.array(fragment)` claims every node its fragment can claim and gives one value per node, in the order they are written. With none it gives `[]`, and `m.minLength` and `m.maxLength` on the array count the nodes.

```ts [install.ts]
const Install = m.block("install", {
  fragments: {
    title: m.heading(),
    files: m.pipe(m.array(m.code()), m.minLength(2)),
    actions: m.array(m.link()),
  },
});
```

````md [install.md]
::install
## Install

```sh [pnpm]
pnpm add markshape
```

```sh [npm]
npm install markshape
```

[Read the guide](/guide)
::
````

`files` has two objects, `filename` is `"pnpm"` and `"npm"`, and `actions` has one link. With one code block the issue counts them:

```txt
install "Install", files: it has 1 item and needs at least 2. Add 1 more.
```

The array claims as its fragment does: `m.array(m.code({ lang: "ts" }))` takes only the `ts` blocks, and `m.array(m.link())` takes a paragraph that holds one link before any `m.paragraph()`. An issue in one node is at its index, as in `files item 2`. `m.array(m.richText())` and an array inside an array throw when the schema is built, since `m.richText()` already takes every node.

## Variants

`m.variant(prop, shapes)` gives one block several shapes and picks one by the value of a prop. When the name is a fragment of one shape, the block is read by the first shape whose fragment of that name is there, and by the first shape without it otherwise.

```ts [notice.ts]
import * as m from "markshape";

export const Notice = m.block(
  "notice",
  m.variant("type", [
    {
      description: "A closed trail: the reason, then the detours.",
      props: { type: m.picklist(["closed"]), until: m.string() },
      fragments: { reason: m.paragraph(m.text()), detours: m.list(m.text()) },
    },
    {
      description: "A weather warning or a tip: one heading.",
      props: { type: m.picklist(["weather", "tip"]) },
      fragments: { title: m.heading() },
    },
  ]),
);
```

`::notice{type="closed" until="2026-06-01"}` reads with the first shape. A value no shape lists is one issue:

```txt
notice "Hi", type: "party" matches no variant. Write "closed", "weather" or "tip".
```

A variant on a fragment needs no prop. This chart is drawn from its table, unless it holds a `vega-lite` code block:

```ts [chart.ts]
import * as m from "markshape";

export const Chart = m.block(
  "chart",
  m.variant("spec", [
    m.pipe(
      {
        props: { title: m.optional(m.string()) },
        fragments: { spec: m.code({ lang: "vega-lite" }) },
      },
      m.check(
        ({ spec }) => spec.value.trim().startsWith("{"),
        "Write the spec as one JSON object.",
        { path: ["spec"] },
      ),
    ),
    {
      props: { type: m.optional(m.picklist(["bar", "line"])) },
      fragments: { data: m.table({}, { rest: m.text() }) },
    },
  ]),
);
```

`m.pipe(shape, ...actions)` gives one shape checks of its own. They see the output of that shape and run only when it is the one read, so a spec that holds a list gets one sentence and a chart with a table gets none:

```txt
chart, spec: Write the spec as one JSON object.
```

## Nested blocks

A block can hold other blocks. A block schema placed in `fragments` reads the first nested block with its name, and `m.array(schema)` reads all of them, each with its own props and fragments. `m.optional(schema)` is a nested block that may be left out.

```ts [routes.ts]
import * as m from "markshape";

const Route = m.block("route", {
  description: "One route: its name, then what to expect.",
  props: { label: m.string() },
  fragments: { body: m.richText() },
});

export const Routes = m.block("routes", {
  description: "Routes to pick from.",
  fragments: {
    title: m.heading(),
    routes: m.pipe(m.array(Route), m.minLength(2)),
  },
});
```

```md [routes.md]
::routes
## Routes

:::route{label="Short"}
Two hours.
:::

:::route{label="Long"}
Six hours.
:::
::
```

The output has one object per route, and `m.write` gives the same fences back from it. A route that has an issue stays in the list with every value that is valid. An issue inside a nested block names the block and counts it, and its path leads into the output. For `labl="Long"`, the paths are `["routes", 1, "label"]` and `["routes", 1, "labl"]`:

```txt
routes "Routes", route 2, label: the prop is missing. Add it to the block.
routes "Routes", route 2, labl: the block has no such prop. Did you mean `label`?
```

A nested block that is not optional and not there says what to add and where:

```txt
hero "Marmot Ridge", lead: the route block is missing. Add a nested route block after the heading.
```

The instructions, the JSON Schema and the props of the three renderers follow the nesting. Nested blocks come from the [Comark adapter](/integrations/comark); a plain Markdown file has none.

### Blocks of several names

`m.array([A, B])` takes a list of schemas and reads every nested block with the name of one of them, in the order they are written. Each output has the name of its block as `block`, so a component draws the list with one `switch`.

```ts [page.ts]
const Hero = m.block("hero", { fragments: { title: m.heading() } });
const Cta = m.block("cta", {
  props: { to: m.string() },
  fragments: { label: m.paragraph(m.text()) },
});

export const Page = m.block("page", {
  fragments: { sections: m.pipe(m.array([Hero, Cta]), m.minLength(1)) },
});
```

```md [page.md]
::page
:::hero
## A day on the ridge
:::

:::cta{to="/routes"}
See the routes
:::

:::hero
## And a night
:::
::
```

```json
{
  "sections": [
    { "block": "hero", "title": "A day on the ridge" },
    { "block": "cta", "to": "/routes", "label": "See the routes" },
    { "block": "hero", "title": "And a night" }
  ]
}
```

`m.write` takes the same items and prints each as the block its `block` names. An issue counts the item and names its block:

```txt
page, sections item 2 (cta), to: the prop is missing. Add it to the block.
```

A schema in the list cannot have a prop or a fragment named `block`: `m.array` throws when the schema is built.

## Block checks

An action on an atom sees one value. A rule about two of them goes on the block: `m.pipe(block, ...actions)` runs each `m.check` on the whole output.

```ts [stage.ts]
import * as m from "markshape";

export const Stage = m.pipe(
  m.block("stage", {
    props: { from: m.number(), to: m.number() },
    fragments: { title: m.heading() },
  }),
  m.check(
    (stage) => stage.from < stage.to,
    (stage) => `Write a \`to\` above ${stage.from}.`,
    { path: ["to"] },
  ),
);
```

`::stage{from="12" to="8"}` gives one issue, on the prop the `path` names:

```txt
stage "Marmot Ridge", to: Write a `to` above 12.
```

A check runs beside the other issues of the block. It is left out only when it reads a prop or a fragment that has an issue, since that one is already reported:

```txt
stage "Marmot Ridge", pace: the block has no such prop. Remove it, or use one of from, to.
stage "Marmot Ridge", to: Write a `to` above 12.
```

`::stage{from="12"}` gives the missing `to` alone. A check that destructures its argument reads every key it names, so write `(stage) => …` when a check can answer from the first key.

Every check runs, so a check that depends on an earlier one must test for it itself. A check that throws does not stop the read: it is a `check` issue that names the check by its `id`, as in ``stage "Marmot Ridge": the check `in-order` threw "no stage".`` The result of `m.pipe` is still a block: `safeParse`, `write`, `library` and the renderers take it.

## Labels for an editor

An editor that lists blocks in an insert menu and draws a form for their props needs a label and a help text for each. A block takes `title` beside `description`, and so does each shape of a variant. A prop or a fragment takes them from `m.meta` in its pipe:

```ts [stage.ts]
const Stage = m.block("stage", {
  title: "Stage",
  description: "One day of a route.",
  props: {
    day: m.pipe(
      m.number(),
      m.integer(),
      m.meta({
        title: "Day",
        description: "The day of the route, counted from 1.",
        examples: [3],
        widget: "stepper",
      }),
    ),
  },
  fragments: {
    title: m.pipe(m.heading(), m.meta({ title: "Name" })),
  },
});

console.log(m.toJsonSchema(Stage).properties);
```

```txt [Output]
{
  day: {
    type: 'integer',
    title: 'Day',
    description: 'The day of the route, counted from 1.',
    examples: [ 3 ],
    'x-meta': { widget: 'stepper' }
  }
}
```

`m.meta` takes `title`, `description`, `placeholder`, `examples`, `icon`, `group`, `widget` and any key of your own. It checks nothing: `m.safeParse` reads the same block with and without it. In the [JSON Schema](/guide/standard-schema#json-schema), `title`, `description` and `examples` are the keywords of those names and every other key is under `x-meta`. The [agent instructions](/guide/prompt) print the title of the block and one line per labelled prop or fragment:

````md
### `::stage` (Stage)
One day of a route.
Props: `day` (whole number).
Fragments: heading (`title`).
`day` (Day): The day of the route, counted from 1. For example `3`.
`title` (Name)
```md
::stage{:day="1"}
## Title
::
```
````

A schema is data, so an editor also reads the labels from it: `Stage.title`, `Stage.description`, and the action `{ kind: "action", type: "meta", meta }` in the `pipe` of an atom. A fragment has no JSON form, so that is where its labels are.

On a block, `m.meta` holds the other keys, as in `m.pipe(m.block("stage", {…}), m.meta({ icon: "i-lucide-flag", group: "Routes" }))`. A `title` or a `description` there throws a `TypeError`, because the shape has a key for each. A block made with `m.variant` or `m.frontmatter` has no shape of its own, so its `m.meta` takes them too.

## Front matter alone

`m.frontmatter(props)` is a schema that reads the props and never the Markdown, so it has no `body`. It is for a file whose YAML has rules and whose body is free. See [Front matter](/integrations/frontmatter).

## Next

- [Atoms](/guide/atoms), look up every atom and action
- [Issues](/guide/issues), read every issue code and its sentence
- [Types and renderers](/guide/renderers), give the output to a component
