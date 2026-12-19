---
title: Use markshape with a coding agent
description: Give an agent the block instructions markshape writes, check what it wrote, and hand each issue sentence back until the Markdown parses.
navigation.order: 3
navigation.title: For agents
navigation.group: Start
icon: i-lucide-bot
---

An agent that writes your Markdown needs two things from a schema: the instructions before it writes, and the issues after. markshape produces both as plain text. Paste this prompt into a coding agent to set the loop up:

```text [Prompt]
Follow https://markshape.wordswithagents.com/guide/agents. Write a script that prints the markshape instructions for this project's blocks, add them to AGENTS.md, and check every block you write with safeParse until it has no issues.
```

## Before you start

- Follow [Check your first block](/guide/installation) so the project has `trail-card.ts`.

## Give the agent the instructions

`m.prompt(blocks)` prints one section per block: its description, its props, its fragments with their limits, and its example, or a placeholder when the schema has none.

```ts [prompt.ts]
import * as m from "markshape";
import { TrailCard } from "./trail-card.ts";

console.log(m.prompt([TrailCard]));
```

```txt [Output]
### `::trail-card`
Trail name, then one stat per line as Label: value.
Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).
Fragments, in this order: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).
```

Put that text in `AGENTS.md`, a skill or a system prompt. Print it from the schema each time, so the instructions change when the schema does. [Agent instructions](/guide/prompt) covers examples and variants.

## Check what the agent wrote

Read the file, parse each block and print the messages. Each one names the block, the place and the fix, so an agent can act on it without the schema.

```ts [check.ts]
import { readFile } from "node:fs/promises";
import * as m from "markshape";
import { comark } from "markshape/comark";
import { TrailCard } from "./trail-card.ts";

const blocks = await comark().read(await readFile("trails.md", "utf8"));
const issues = blocks
  .filter((block) => block.name === "trail-card")
  .flatMap((block) => m.safeParse(TrailCard, block).issues);

for (const issue of issues) console.log(issue.message);
process.exitCode = issues.length > 0 ? 1 : 0;
```

With `- Climb 320 m` in the file, the script prints one line and exits with 1:

```txt [Output]
trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

## Or use the command and the skill

With a [`markshape.config.ts`](/integrations/cli#the-config) in the project, the command does both steps with no script: `npx markshape prompt trail-card` prints the instructions, and `npx markshape` checks every Markdown file and exits with 1 while an issue is left.

```txt
$ npx markshape
✖ 1 error in 3 files, 4 blocks

error entry-separator  docs/trails.md:5  trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

The package ships a skill, [`skills/markshape/SKILL.md`](https://github.com/words-with-agents/markshape/blob/main/skills/markshape/SKILL.md), that tells a coding agent when to run each of the two.

## The loop

1. The agent reads the instructions and writes the block.
2. The check prints one sentence per issue.
3. The agent applies the fix each sentence names and runs the check again.
4. The loop ends when the check prints nothing.

When the agent writes data and not Markdown, use [`m.write`](/guide/writing): the Markdown it returns parses back to the same data.

## What an agent can read here

Each schema is also a [JSON Schema](/guide/standard-schema#json-schema) for its props, for a tool that takes one. The repository has [`SPEC.md`](https://github.com/words-with-agents/markshape/blob/main/SPEC.md) with every signature and scenario.

## Next

- [Agent instructions](/guide/prompt), add an example and print one block
- [Issues](/guide/issues), look up every issue code
- [Streaming](/guide/streaming), render a block while a model writes it
