---
title: Front matter
description: Check the YAML at the top of a Markdown file, such as a SKILL.md, with a markshape schema that leaves the body free.
navigation.order: 3
icon: i-lucide-file-cog
---

`m.frontmatter(props, options?)` validates YAML front matter and ignores the Markdown body (its output has no `body`, and content never triggers `content-unexpected`). Its block name is `"frontmatter"`.

## A skill file

```ts [skill.ts]
import { readFileSync } from "node:fs";
import * as m from "markshape";
import { markdown } from "markshape/markdown";

export const Skill = m.frontmatter({
  name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lowercase letters, digits and dashes.")),
  description: m.pipe(m.string(), m.maxLength(1024)),
  license: m.optional(m.string()),
});

```

## Check it

```ts [skill.ts]
const file = "skills/trail-notes/SKILL.md";
const [block] = markdown({ name: "frontmatter" }).read(readFileSync(file, "utf8"), { file });
const result = m.safeParse(Skill, block);
```

For a file with `name: Trail Notes`, valid `description`, and an undeclared `tags` key, valid props stay in `result.output` while issues report the file's first heading as label and line `1`:

```txt [Output]
{ description: 'Use when writing a trail card.' }
skills/trail-notes/SKILL.md:1 frontmatter "Trail notes", name: "Trail Notes" does not match. Use lowercase letters, digits and dashes.
skills/trail-notes/SKILL.md:1 frontmatter "Trail notes", tags: the block has no such prop. Remove it, or use one of name, description, license.
```

## What the YAML gives

YAML preserves native types (numbers, booleans, lists, objects). Use `m.array(scalar)` for lists of scalars or a [Standard Schema](/guide/standard-schema#a-prop-takes-a-standard-schema) prop for nested objects.

## Keys the schema does not name

By default unknown keys report `prop-unknown` to catch typos. Pass `{ loose: true }` (`m.frontmatter(props, { loose: true })` or `m.block("post", { loose: true, props })`) to ignore undeclared keys while still checking declared ones.

## Front matter and a body

To validate both front matter and body structure, use [`m.block`](/guide/schemas) with the [Markdown adapter](/integrations/markdown#a-whole-file).

## As JSON Schema

Export YAML rules for editors with [`m.toJsonSchema(Skill)`](/guide/standard-schema#json-schema).

## Next

- [Plain Markdown](/integrations/markdown), give the body a shape too
- [Issues](/guide/issues), look up `regex` and `prop-unknown`
- [Command line](/integrations/cli), check every skill file in a repository
