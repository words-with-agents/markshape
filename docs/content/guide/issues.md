---
title: Issues
description: What safeParse returns, the format of an issue message, every issue code with a real sentence, and how the valid part of a block stays in the output.
navigation.order: 12
navigation.group: Lookup
icon: i-lucide-circle-alert
---

`m.safeParse(schema, block)` never throws. It returns the output it could read and one issue per problem. A check of yours that throws is one of them, with the code `check`.

```ts
const result = m.safeParse(TrailCard, block);
// { success: true, output, issues: [], pending: [] }
// { success: false, output: m.InferFailed<typeof TrailCard>, issues: Issue[], pending: string[] }
```

`pending` is used only when [streaming](/guide/streaming).

## An issue

This is the issue for `- Climb 320 m` in a Markdown file, with every field:

```txt
{
  code: 'entry-separator',
  message: 'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".',
  path: [ 'stats', 1 ],
  block: 'trail-card',
  label: 'Marmot Ridge',
  where: 'stats item 2',
  problem: '"Climb 320 m" has no colon.',
  fix: 'Write it as "Climb: 320 m".',
  received: 'Climb 320 m',
  file: 'trails/marmot-ridge.md',
  line: 10
}
```

| Field | Holds |
| --- | --- |
| `code` | one of the codes below |
| `message` | one sentence for the author |
| `path` | keys of the output: the prop or fragment, then the item and the part |
| `block` | the name of the block |
| `label` | the text of the block's first heading, when it has one |
| `where` | the place in the author's words, empty for the block itself |
| `problem` | what is wrong, as one sentence |
| `fix` | what to write, when markshape knows |
| `received` | the value that was refused, when there was one: the text that was read, or the value an `m.check` on a prop was given |
| `rule` | the `id` given to the `m.regex`, `m.check` or `m.missing` that raised it, or the `id` of the entry its check returned |
| `node` | on `content-unexpected` and `block-unknown`, the node that does not belong: its `type` and its `tag`, as in `{ type: "list", tag: "ul" }`. A text has the tag `"#text"` and a comment `"#comment"` |
| `file` | the file, when the adapter was given one |
| `line` | the line in the file, when the adapter knows it. The Markdown adapter does and the Comark adapter does not |

## The message

Every message has the same form, written for a person or an agent who has only the Markdown in front of them:

```txt
<block> "<label>", <where>: <problem>. <fix>.
```

`message` is built from `label`, `where`, `problem` and `fix`, so a tool with its own layout can print the four parts and skip the sentence. The place is in words an author uses, such as `stats item 2`, with items counted from 1. The path counts from 0.

## Keeping what is valid

One issue does not empty the output. In the block above, `result.output.title` is `"Marmot Ridge"` and `result.output.stats` has the first stat. Only the item with the problem is left out. A page can render the valid part and show the sentence beside it.

`output` is typed as `m.InferFailed<typeof TrailCard>` when `success` is `false`: every key is optional, so check `success` before you rely on one. A nested block with an issue is kept with the keys that are valid, so its keys are optional too. A list item or a table row is whole when it is there.

## Codes

Each sentence below is the output of a real run. A code is also an anchor on this page, such as `#prop-missing`, which a [Vite Doctor](/integrations/vite-doctor) diagnostic links to.

| Code | When | Message |
| --- | --- | --- |
| `prop-missing`{#prop-missing} | a required prop is not there | `hut "Marmot hut", beds: the prop is missing. Add it to the block.` |
| `prop-invalid`{#prop-invalid} | a prop has the wrong kind of value | `hut "Marmot hut", beds: "many" is not a number. Write a number such as 8.` |
| `prop-unbound`{#prop-unbound} | a `:prop` points at a value the data does not have | ``card, title: `:title` points at frontmatter.name, which is not in the data. Fix the path, or write title="…" with the value.`` |
| `prop-unsafe`{#prop-unsafe} | a prop has a value Comark leaves out as unsafe, written or bound | ``screenshot, href: `:href` gives "javascript:alert(1)", which Comark leaves out as unsafe. Bind an http or https URL, or a path.`` |
| `prop-literal`{#prop-literal} | an `m.bound` prop is written as a value | `leg "Col", guide: "Ada" is written as a value, and the prop takes a binding. Write :guide="…" with a path into the data, such as frontmatter.guide.` |
| `prop-unknown`{#prop-unknown} | the schema has no such prop | `hut "Marmot hut", colour: the block has no such prop. Remove it, or use one of beds, open, code, name, site.` |
| `fragment-missing`{#fragment-missing} | a required fragment is not there | `trail-card, title: the heading is missing. Add a heading.` |
| `fragment-invalid`{#fragment-invalid} | a node is there and its options or content do not fit | `hut "Marmot hut", title: the heading is level 1. Write it with ##.` |
| `content-unexpected`{#content-unexpected} | a node fits no fragment and the schema has no `m.richText()`, or a list item holds more than its one paragraph, such as a code block or a nested list | `hut "Marmot hut": the paragraph "Extra paragraph." fits no fragment. Remove it.` |
| `block-unknown`{#block-unknown} | a nested block is not one the `m.richText({ blocks })` takes | `leg "Col", body: the warning block is not one this block takes. Remove it, or use the tip block.` |
| `entry-separator`{#entry-separator} | an `m.entry` item has no separator | `trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".` |
| `too-short`{#too-short} | `m.minLength` | `hut "Marmot hut", name: it has 2 characters and needs at least 3. Add 1 more.` |
| `too-long`{#too-long} | `m.maxLength` | `trail-card "T", stats: it has 5 items and the limit is 4. Remove 1.` |
| `too-many-words`{#too-many-words} | `m.maxWords` | `hut "Marmot hut", intro: it has 9 words and the limit is 5. Cut 4.` |
| `not-integer`{#not-integer} | `m.integer` | `size, line: 2.5 is not a whole number. Write it without a fraction.` |
| `too-small`{#too-small} | `m.minValue` | `size, line: 0 is below 1. Write 1 or more.` |
| `too-large`{#too-large} | `m.maxValue` | `size, percent: 101 is above 100. Write 100 or less.` |
| `regex`{#regex} | `m.regex` | `hut "Marmot hut", code: "mrh" does not match. Write three capital letters, such as "MRH".` |
| `url`{#url} | `m.url` | `hut "Marmot hut", site: "ftp://example.com/hut" is not a link a page can use. Write an http, https or mailto URL, or a path.` |
| `check`{#check} | `m.check` | `hut "Marmot hut", steps: Write an even number of steps.` |
| `variant-unknown`{#variant-unknown} | the prop of an `m.variant` matches no shape | `notice "Hi", type: "party" matches no variant. Write "closed", "weather" or "tip".` |

A picklist prop has its own `prop-invalid` sentence:

```txt
trail-card "T", variant: "big" is not an option. Write "plain" or "outline".
```

## The order of issues

The issues of one block come in a fixed order:

1. An unknown variant.
2. The props that are written, in the order of the source.
3. The props that are missing, in schema order.
4. The fragments, in schema order. A nested block's issues sit at its fragment, in this same order.
5. Content no fragment claimed, in document order.
6. The block's own checks, in the order of `m.pipe`.

This schema takes a bound `guide`, a `climb` with no sign, one code block and only `tip` blocks in its body:

```ts [leg.ts]
const Leg = m.block("leg", {
  props: {
    guide: m.bound(m.string()),
    log: m.optional(m.flag(m.picklist(["short", "full"])), false),
    climb: m.pipe(
      m.number(),
      m.check((_, { raw }) => !raw?.startsWith("+"), "Write the metres without a sign."),
    ),
    href: m.optional(m.pipe(m.string(), m.url())),
  },
  fragments: {
    title: m.heading(),
    before: m.pipe(m.code(), m.missing("Add the old track in a code block.", { id: "track" })),
    after: m.optional(m.code()),
    body: m.richText({ blocks: ["tip"] }),
  },
});
```

This fence has three props with a problem, no code block and a block the schema does not take:

```md
::leg{href="javascript:alert(1)" climb="+320" guide="Ada" log="false"}
## Col

:::warning
Snow.
:::
::
```

```txt
leg "Col", href: `href` is "javascript:alert(1)", which Comark leaves out as unsafe. Write an http or https URL, or a path.
leg "Col", climb: Write the metres without a sign.
leg "Col", guide: "Ada" is written as a value, and the prop takes a binding. Write :guide="…" with a path into the data, such as frontmatter.guide.
leg "Col", before: the code block is missing. Add the old track in a code block.
leg "Col", body: the warning block is not one this block takes. Remove it, or use the tip block.
```

The fourth sentence ends with the fix the schema gave with [`m.missing`](/guide/atoms#actions), and its `rule` is the `id` given there. The last has `received: "warning"` and the `node` of the block.

## Hints

When a name or an option is a letter or two away from one the schema has, the fix names it:

```txt
trail-card "T", variant: "outlin" is not an option. Did you mean "outline"?
trail-card "T", hreff: the block has no such prop. Did you mean `href`?
```

A missing fragment says what to add, and where when a neighbour is there:

```txt
trail-card "T", stats: the list is missing. Add a list after the heading.
```

## Issues inside an item

An issue on a part of an entry or a table row has a longer path. For `- Thursday; long` in a list of `day; hours; note` entries, the path is `["rows", 3, "hours"]`:

```txt
times, rows item 4, hours: "long" is not a number. Write a number such as 8.
```

An item with no separator stops at the item, with the path `["rows", 2]`:

```txt
times, rows item 3: "Wednesday" has no semicolon. Write it as "day; hours; note".
```

A table counts rows and a [nested block](/guide/schemas#nested-blocks) counts by its name: `data row 2, km` and `route 2, label`.

## Next

- [Atoms](/guide/atoms), see which atom or action raises each code
- [Streaming](/guide/streaming), hold back issues on a block still being written
- [Command line](/integrations/cli), print the issues of a folder of files
- [Vite Doctor](/integrations/vite-doctor), report them in a Doctor run
