---
title: Front matter
description: Check the YAML at the top of a Markdown file, such as a SKILL.md, with a markshape schema that leaves the body free.
navigation.order: 3
icon: i-lucide-file-cog
---

Some files have rules for their front matter and none for their body: a skill file, a blog post, a docs page. `m.frontmatter(props)` is a schema with props alone. It checks the YAML and ignores what comes after it, so its output has no `body`.

## A skill file

An agent skill is a `SKILL.md` whose front matter needs a `name` in lowercase with dashes and a `description`. This schema says so:

```ts [skill.ts]
import * as m from "markshape";

export const Skill = m.frontmatter({
  name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lowercase letters, digits and dashes.")),
  description: m.pipe(m.string(), m.maxLength(1024)),
  license: m.optional(m.string()),
});
```

This file breaks it twice. The name has a capital and a space, and `tags` is not a key the schema has:

```md [skills/trail-notes/SKILL.md]
---
name: Trail Notes
description: Use when writing a trail card.
tags:
  - hiking
---

# Trail notes

The body can say anything.
```

## Check it

Read the file with the [Markdown adapter](/integrations/markdown). The schema's block name is `frontmatter`.

```ts [check.ts]
import { readFileSync } from "node:fs";
import * as m from "markshape";
import { markdown } from "markshape/markdown";
import { Skill } from "./skill.ts";

const file = "skills/trail-notes/SKILL.md";
const [block] = markdown({ name: "frontmatter" }).read(readFileSync(file, "utf8"), { file });
const result = m.safeParse(Skill, block);

console.log(result.output);
for (const issue of result.issues) console.log(`${issue.file}:${issue.line} ${issue.message}`);
```

```txt [Output]
{ description: 'Use when writing a trail card.' }
skills/trail-notes/SKILL.md:1 frontmatter "Trail notes", name: "Trail Notes" does not match. Use lowercase letters, digits and dashes.
skills/trail-notes/SKILL.md:1 frontmatter "Trail notes", tags: the block has no such prop. Remove it, or use one of name, description, license.
```

The valid key is in the output. The heading and the paragraph of the body raise nothing: with `m.frontmatter`, content is never unexpected. The label in each sentence is the file's first heading, and the line is where the front matter starts.

## What the YAML gives

YAML has its own types, so a prop arrives as a string, a number, a boolean, a list or an object. `m.number()` reads `days: 2` and `m.boolean()` reads `draft: true`. For a list or an object, use a [Standard Schema](/guide/standard-schema#a-prop-takes-a-standard-schema) as the prop.

A key the schema does not name is a `prop-unknown` issue, which catches a misspelled key such as `desciption`. Add the key as `m.optional(...)` when files may carry it.

## Keys the schema does not name

Some files carry keys that belong to another tool, such as a site's `layout`. Pass `{ loose: true }` and a key the schema does not name raises nothing and stays out of the output. The keys it names are checked as before.

```ts [skill.ts]
export const Skill = m.frontmatter(
  {
    name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lowercase letters, digits and dashes.")),
    description: m.pipe(m.string(), m.maxLength(1024)),
    license: m.optional(m.string()),
  },
  { loose: true },
);
```

The file above then gives one issue, for `name`. A block takes the same option in its shape: `m.block("post", { loose: true, props })`.

## Front matter and a body

When the body has a shape too, use [`m.block`](/guide/schemas) with both `props` and `fragments`, and the same adapter. The trail card on [Plain Markdown](/integrations/markdown#a-whole-file) does that.

## As JSON Schema

[`m.toJsonSchema(Skill)`](/guide/standard-schema#json-schema) returns the same rules as JSON Schema, for an editor that checks YAML as you type.

## Next

- [Plain Markdown](/integrations/markdown), give the body a shape too
- [Issues](/guide/issues), look up `regex` and `prop-unknown`
- [Command line](/integrations/cli), check every skill file in a repository
