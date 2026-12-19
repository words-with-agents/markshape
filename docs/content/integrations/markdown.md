---
title: Plain Markdown
description: Read a whole Markdown file as one block, or every section of it as a block, with a file and a line on each issue.
navigation.order: 2
icon: i-simple-icons-markdown
---

Not every block is a fence. A trail page, a changelog entry or a FAQ is a plain Markdown file with a shape. The Markdown adapter reads a file as one block. Its sections are read by the schema. It has no peer dependency and `read` is synchronous.

## A whole file

`markdown({ name })` reads the file as one block with that name. The front matter gives the props and the body gives the fragments.

```md [trails/marmot-ridge.md]
---
variant: outline
href: /routes/marmot-ridge
---
## Marmot Ridge

Download [the map](/maps/marmot.pdf) before you lose signal.

- Distance: **8** km
- Climb 320 m
```

```ts [check.ts]
import { readFileSync } from "node:fs";
import * as m from "markshape";
import { markdown } from "markshape/markdown";
import { TrailCard } from "./trail-card.ts";

const file = "trails/marmot-ridge.md";
const [block] = markdown({ name: "trail-card" }).read(readFileSync(file, "utf8"), { file });
const result = m.safeParse(TrailCard, block);

console.log(result.issues);
```

```txt [Output]
[
  {
    code: 'entry-separator',
    message: 'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".',
    path: [ 'stats', 1 ],
    block: 'trail-card',
    file: 'trails/marmot-ridge.md',
    line: 10
  }
]
```

The schema is the one that checks the Comark fence. Only the adapter changed. `name` is required, because a file does not name its block.

## Files and lines

Pass `{ file }` to `read` and every issue carries it. The adapter knows where each node starts and writes it to the node's `attrs.$.start`, so an issue also has the `line` of the node with the problem, counted from the top of the file with the front matter included. An issue on a prop has the line where the block starts. A Comark parse has no start lines.

## The same tree as Comark

The adapter builds the tuples Comark builds for the same Markdown, so a schema reads a file and a fence alike. An alert such as `> [!NOTE]` is `["blockquote", { as: "note" }, ...]`, read as the block `note`, and it is written back as `> [!NOTE]`. Raw HTML becomes `[null, { $: { html: 1 } }, source]`.

## Your own mdast

`fromMdast(tree, { offset })` is the mdast layer, for an app that already runs remark. It turns an mdast tree into the same nodes, with no second parse. `offset` is the number of lines above the tree, such as the front matter.

```ts
import { fromMarkdown } from "mdast-util-from-markdown";
import { fromMdast, typeOf } from "markshape/markdown";

const nodes = fromMdast(fromMarkdown("## Marmot Ridge\n\nA short loop."));
nodes[0]; // ["h2", { $: { start: 1 } }, "Marmot Ridge"]
typeOf(nodes[0]); // "heading"
```

A layer is a function `(tree, options?) => Node[]` into Comark's tree. mdast is the first one.

## Sections

A file is one block, and `sections` on its schema reads each heading of a depth as a block inside it, at any depth. The heading starts the section and is its first node.

```md [faq.md]
# Questions

What people ask before a first hike.

## Do I need a map?

Yes. Download [the map](/maps/marmot.pdf) before you lose signal.

## How long is the ridge?

About four hours.

Longer in fog.
```

```ts [faq.ts]
import { readFileSync } from "node:fs";
import * as m from "markshape";
import { markdown } from "markshape/markdown";

const Question = m.block("question", {
  fragments: {
    question: m.heading(m.text(), { depth: 2 }),
    answer: m.pipe(m.paragraph(), m.maxWords(12)),
  },
});

const Faq = m.block("faq", {
  sections: ["questions"],
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    intro: m.paragraph(m.text()),
    questions: m.array(Question),
  },
});

const [page] = markdown({ name: "faq" }).read(readFileSync("faq.md", "utf8"), { file: "faq.md" });
const result = m.safeParse(Faq, page);

console.log(result.output.questions?.map((question) => question.question));
console.log(result.issues.map((issue) => `${issue.line}: ${issue.message}`));
```

```txt [Output]
[ 'Do I need a map?', 'How long is the ridge?' ]
[
  '13: faq "Questions", question 2: the paragraph "Longer in fog." fits no fragment. Remove it.'
]
```

The file is one block, and each `##` is a `question` inside it. The second question has a paragraph the schema has no fragment for, and its issue has `line: 13`.

## Write a file

Pass the adapter to [`m.write`](/guide/writing#write-a-file) and it returns a file: the props as front matter, then the fragments.

```ts
m.write(TrailCard, data, { adapter: markdown({ name: "trail-card" }) });
```

[`prompt()`](/guide/prompt#blocks-that-are-files) takes the adapter too, so the example an agent reads is a file and not a fence.

## Options

| Option | Type | What it does |
| --- | --- | --- |
| `name` | `string`, required | the name of every block the adapter returns |

`read(source, options?)` takes `file`, the path that goes on each issue, and `blocks`, the schemas whose [`m.richText()` props](/guide/schemas#markdown-in-a-prop) it parses as Markdown. With `whole`, the schema of the file, the block has the name of that schema, which is how the [command](/integrations/cli#the-config) calls any adapter.

## Next

- [Front matter](/integrations/frontmatter), check the YAML and leave the body free
- [Comark](/integrations/comark), read fences inside a file
- [Command line](/integrations/cli), check files by glob
