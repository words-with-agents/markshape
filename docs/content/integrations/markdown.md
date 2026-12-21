---
title: Plain Markdown
description: Read a whole Markdown file as one block, or every section of it as a block, with a file and a line on each issue.
navigation.order: 2
icon: i-simple-icons-markdown
---

The Markdown adapter (`markshape/markdown`) reads a plain Markdown file synchronously as one block with no peer dependencies: YAML front matter becomes `props`, the body becomes `children`, and every element carries its 1-based start line in `attrs.$.start`.

## A whole file

Pass the block name to `markdown()` and the file path to `read()`.

```ts [check.ts]
import { readFileSync } from "node:fs";
import * as m from "markshape";
import { markdown } from "markshape/markdown";
import { TrailCard } from "./trail-card.ts";

const file = "trails/marmot-ridge.md";
const [block] = markdown({ name: "trail-card" }).read(readFileSync(file, "utf8"), { file });
const result = m.safeParse(TrailCard, block);
// issues[0] -> { code: "entry-separator", path: ["stats", 1], file: "trails/marmot-ridge.md", line: 10, ... }
```

## Files and lines

Each issue carries the `file` passed to `read`. Line numbers include front matter. Prop issues point to line 1.

## Options

| Option | Type | What it does |
| --- | --- | --- |
| `name` | `string`, required | the name of every block the adapter returns |

In `read(source, options)`, `blocks` identifies the schemas for [`m.richText()` props](/guide/schemas#markdown-in-a-prop). `whole` sets the block name to that schema's name (used by the [CLI](/integrations/cli#the-config)).

## The same tree as Comark

The adapter produces the same Comark tuple tree as `markshape/comark` (including `["blockquote", { as: "note" }, ...]` for `> [!NOTE]` alerts and `[null, { $: { html: 1, start: 1 } }, source]` for raw HTML on line 1), so one schema reads both files and fences identically.

## Your own mdast

If you already parse with remark/mdast, convert directly via `fromMdast(tree, { offset })`:

```ts
import { fromMarkdown } from "mdast-util-from-markdown";
import { fromMdast, typeOf } from "markshape/markdown";

const nodes = fromMdast(fromMarkdown("## Marmot Ridge\n\nA short loop."));
nodes[0];         // ["h2", { $: { start: 1 } }, "Marmot Ridge"]
typeOf(nodes[0]); // "heading"
```

## Sections

Declare `sections: ["questions"]` on a whole-file schema to read each heading of the nested block's heading depth as a child block, preserving exact line numbers:

```ts [faq.ts]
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
// line 13: faq "Questions", question 2: the paragraph "Longer in fog." fits no fragment. Remove it.
```

## Write a file

Pass `{ adapter: markdown({ name: "trail-card" }) }` to [`m.write`](/guide/writing#write-a-file) or [`m.prompt`](/guide/prompt#blocks-that-are-files) to emit YAML front matter and Markdown body instead of Comark fences.

## Next

- [Front matter](/integrations/frontmatter), check the YAML and leave the body free
- [Comark](/integrations/comark), read fences inside a file
- [Command line](/integrations/cli), check files by glob
