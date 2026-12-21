---
title: Schemas
description: How a markshape schema names a block, its props and its fragments, and the rule that decides which Markdown node each fragment takes.
navigation.order: 4
navigation.group: Concepts
icon: i-lucide-shapes
---

A schema describes one block: its name, props and fragments. `safeParse` reads a block against it and returns one flat object with a key per prop and fragment.

## Blocks

`m.block(name, shape)` takes the block name and a shape where every key is optional. `description` and `example` feed [agent instructions](/guide/prompt); the adapter decides whether the block is a [Comark fence](/integrations/comark) or a [Markdown file](/integrations/markdown).

```ts [hut.ts]
import * as m from "markshape";

export const Hut = m.block("hut", {
  description: "A mountain hut: its name, a short intro and the steps to book it.",
  props: { beds: m.number(), open: m.optional(m.boolean(), false) },
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    intro: m.pipe(m.paragraph(), m.maxWords(5)),
    steps: m.list(m.text(), { ordered: true }),
  },
});
```

## Props

A prop is a fence attribute or a front matter key. Fences pass strings, so `m.number()` reads `"12"` as `12` and a bare attribute like `open` reads as `true`.

```md
::hut{beds="12" open}
## Marmot hut

Short intro.

1. One
2. Two
::
```

Missing required props report `prop-missing`; unknown props report `prop-unknown` unless `loose: true` is set (which omits unknown props silently). `id`, `class`, `style`, `data-*` and `aria-*` are always allowed. Any prop also accepts a [Standard Schema](/guide/standard-schema) (Valibot or Zod).

### Markdown in a prop

`m.richText()` as a prop reads one line of Markdown as nodes when `blocks` is passed to [`comark().read`](/integrations/comark) or [`markdown().read`](/integrations/markdown); without `blocks` it stays one text node. `m.write` prints the nodes back as the same attribute.

```ts [banner.ts]
export const Banner = m.block("banner", { props: { title: m.richText() }, fragments: {} });
const [block] = await comark().read('::banner{title="Open **all** winter"}\n::', { blocks: [Banner] });
```

### A list in a prop

`m.array(scalar)` reads a list from Comark's `:key` JSON attribute (`:tags='["hut", "pass"]'`), fence YAML props or front matter. Each item is validated by the scalar, reporting issues at its index (`post, tags item 2: 7 is not text. Put it in quotes.`) and omitting the prop. An absent list reads as `[]`, so use `m.minLength(1)` to require items. [`m.write`](/guide/writing#props-that-are-not-strings) writes lists as YAML props. Use a [Standard Schema](/guide/standard-schema) prop for objects.

```ts [post.ts]
export const Post = m.block("post", {
  props: { tags: m.pipe(m.array(m.string()), m.minLength(1)) },
  fragments: {},
});
```

## Fragments

A fragment claims one top-level Markdown node inside the block. Most take a part: `m.text()` strips marks to a string, `m.richText()` keeps nodes. See [Atoms](/guide/atoms). Props and fragments share one output object, so reusing a name throws:

```txt
card uses "title" for a prop and a fragment. Rename one: both land in the same object.
```

### The default body

A shape with no `fragments` key defaults to `{ body: m.richText() }`, returning all Markdown as `body`. Write `fragments: {}` for a block with no content, where any child reports `content-unexpected`. A prop named `body` beside no `fragments` key makes `m.block` throw a `TypeError`: rename the prop, or add `fragments: {}`.

```ts [note.ts]
export const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
export const Divider = m.block("divider", { fragments: {} });
```

## The claiming rule

Fragments claim top-level nodes by type, never by index. In schema order, each fragment takes the first unclaimed node it can read, and `m.richText()` takes the rest in document order. Reordering different node types or adding blank lines changes nothing.

Two fragments of the same type claim in schema order. When another fragment type sits between them (e.g. `eyebrow: m.optional(m.paragraph())`, `title: m.heading()`, `description: m.optional(m.paragraph())`), each keeps its side of it: a fragment never claims past a later fragment's node or before an earlier one's. A lone paragraph under the heading becomes `description`.

`m.link()` and `m.image()` claim link-only or image-only paragraphs before any `m.paragraph()`, in any declaration order.

A required fragment whose options match no node claims the first unclaimed node of its type and reports `fragment-invalid`:

```txt
snippet "Title", title: the heading is level 2. Write it with ###.
snippet "Title", source: the code block is "py". Open it with ```ts.
snippet "Title", steps: the list has bullets. Number its items, as in 1. and 2.
```

Unclaimed nodes without `m.richText()` report `content-unexpected`. Restrict nested blocks in `m.richText()` via [`{ blocks }`](/guide/atoms#fragments).

### Every node of one kind

`m.array(fragment)` claims every matching node in document order (returning `[]` if none, countable with `m.minLength`/`m.maxLength`). `m.array(m.code({ lang: "ts" }))` takes only `ts` blocks; `m.array(m.richText())` and nested arrays throw when built.

```ts [install.ts]
const Install = m.block("install", {
  fragments: {
    title: m.heading(),
    files: m.pipe(m.array(m.code()), m.minLength(2)),
    actions: m.array(m.link()),
  },
});
```

With one code block, the issue counts them: `install "Install", files: it has 1 item and needs at least 2. Add 1 more.`

## Variants

`m.variant(key, shapes)` picks one shape by a prop's picklist value, or by the first shape whose fragment named `key` is present (falling back to the first shape without it). Wrap a shape in `m.pipe(shape, ...actions)` for checks that run only when that shape matches.

```ts [notice.ts]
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

An unknown value reports `notice "Hi", type: "party" matches no variant. Write "closed", "weather" or "tip".`

```ts [chart.ts]
export const Chart = m.block(
  "chart",
  m.variant("spec", [
    m.pipe(
      { props: { title: m.optional(m.string()) }, fragments: { spec: m.code({ lang: "vega-lite" }) } },
      m.check(({ spec }) => spec.value.trim().startsWith("{"), "Write the spec as one JSON object.", { path: ["spec"] }),
    ),
    {
      props: { type: m.optional(m.picklist(["bar", "line"])) },
      fragments: { data: m.table({}, { rest: m.text() }) },
    },
  ]),
);
```

## Nested blocks

Place a block schema directly in `fragments` to claim one nested block, `m.optional(schema)` to make it optional, or `m.array(schema)` to claim all of them. `m.write`, prompts, JSON Schema and renderers follow the nesting (Comark only; plain Markdown files have no fences).

```ts [routes.ts]
const Route = m.block("route", {
  description: "One route: its name, then what to expect.",
  props: { label: m.string() },
  fragments: { body: m.richText() },
});

export const Routes = m.block("routes", {
  description: "Routes to pick from.",
  fragments: { title: m.heading(), routes: m.pipe(m.array(Route), m.minLength(2)) },
});
```

Valid keys of a nested block stay in the output even beside an issue, and nested paths include the block index (e.g. `routes "Routes", route 2, labl: the block has no such prop. Did you mean \`label\`?`). A missing required nested block names where to add it (`hero "Marmot Ridge", lead: the route block is missing. Add a nested route block after the heading.`).

### Blocks of several names

`m.array([Hero, Cta])` claims every nested block matching any schema in the list, in order, tagging each item with `block: "<name>"` for `switch` rendering and `m.write` round-trips. Schemas in the list cannot declare a prop or fragment named `block`.

```ts [page.ts]
const Hero = m.block("hero", { fragments: { title: m.heading() } });
const Cta = m.block("cta", { props: { to: m.string() }, fragments: { label: m.paragraph(m.text()) } });
export const Page = m.block("page", {
  fragments: { sections: m.pipe(m.array([Hero, Cta]), m.minLength(1)) },
});
```

An issue names both index and block: `page, sections item 2 (cta), to: the prop is missing. Add it to the block.`

## Block checks

Attach cross-field rules to a block with `m.pipe(block, ...actions)`:

```ts [stage.ts]
export const Stage = m.pipe(
  m.block("stage", { props: { from: m.number(), to: m.number() }, fragments: { title: m.heading() } }),
  m.check((stage) => stage.from < stage.to, (stage) => `Write a \`to\` above ${stage.from}.`, { path: ["to"] }),
);
```

Checks run beside unknown props and unexpected content, and are skipped only if they read a key that already has an issue. Avoid destructuring if a check can answer from the first key alone. A check that throws becomes a `check` issue naming its `id` (``stage "Marmot Ridge": the check `in-order` threw "no stage".``).

## Labels for an editor

Add `title` beside `description` on a block or variant shape, and `m.meta({ title, description, placeholder, examples, icon, group, widget, ... })` in any atom pipe. `m.meta` checks nothing; [`toJsonSchema`](/guide/standard-schema#json-schema) emits `title`, `description`, `examples` and `x-meta`, and [`prompt()`](/guide/prompt) prints the block title and one line per labelled prop or fragment.

```ts [stage.ts]
const Stage = m.block("stage", {
  title: "Stage",
  description: "One day of a route.",
  props: {
    day: m.pipe(
      m.number(),
      m.integer(),
      m.meta({ title: "Day", description: "The day of the route, counted from 1.", examples: [3], widget: "stepper" }),
    ),
  },
  fragments: { title: m.pipe(m.heading(), m.meta({ title: "Name" })) },
});
```

Editors can also read `Stage.title`, `Stage.description` and `{ kind: "action", type: "meta", meta }` from the schema data directly. Put extra keys on a block via `m.pipe(block, m.meta({ icon, group }))`; putting `title` or `description` there throws unless the block uses `m.variant` or `m.frontmatter`.

## Front matter alone

`m.frontmatter(props)` checks YAML props only and ignores the body. See [Front matter](/integrations/frontmatter).

## Next

- [Atoms](/guide/atoms), look up every atom and action
- [Issues](/guide/issues), read every issue code and its sentence
- [Types and renderers](/guide/renderers), give the output to a component
