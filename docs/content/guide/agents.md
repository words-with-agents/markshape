---
title: Use markshape with a coding agent
description: Give an agent the block instructions markshape writes, check what it wrote, and hand each issue sentence back until the Markdown parses.
navigation.order: 3
navigation.title: For agents
navigation.group: Start
icon: i-lucide-bot
---

An agent writing Markdown needs instructions before it writes and one-sentence issues after.

## Before you start

Paste this prompt into a coding agent after [Check your first block](/guide/installation):

```text [Prompt]
Follow https://markshape.wordswithagents.com/guide/agents. Write a script that prints the markshape instructions for this project's blocks, add them to AGENTS.md, and check every block you write with safeParse until it has no issues.
```

## Give the agent the instructions

Regenerate the instructions in `AGENTS.md` or your skill whenever the schema changes.

```ts [prompt.ts]
import * as m from "markshape";
import { TrailCard } from "./trail-card.ts";

console.log(m.prompt([TrailCard]));
```

```txt [Output excerpt]
### `::trail-card`
Trail name, then one stat per line as Label: value.
Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).
Fragments, in this order: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).
```

Without an [example](/guide/prompt), the rules are followed by an unchecked placeholder.

## Check what the agent wrote

Print each `issue.message` so the agent can apply the fix.

```ts [check.ts]
import { readFile } from "node:fs/promises";
import * as m from "markshape";
import { comark } from "markshape/comark";
import { TrailCard } from "./trail-card.ts";

const blocks = await comark().read(await readFile("trails.md", "utf8"));
const issues = blocks.filter((b) => b.name === "trail-card").flatMap((b) => m.safeParse(TrailCard, b).issues);
for (const issue of issues) console.log(issue.message);
process.exitCode = issues.length > 0 ? 1 : 0;
```

With `- Climb 320 m` in the file, the script prints one line and exits with 1:

```txt [Output]
trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

## Or use the command and the skill

With [`markshape.config.ts`](/integrations/cli#the-config), `npx markshape prompt trail-card` prints instructions and `npx markshape` checks every Markdown file:

```txt
$ npx markshape
✖ 1 error in 3 files, 4 blocks

error entry-separator  docs/trails.md:5  trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

The package ships [`skills/markshape/SKILL.md`](https://github.com/words-with-agents/markshape/blob/main/skills/markshape/SKILL.md) to guide agents.

## The loop

Read `markshape prompt`, write Markdown, run `markshape`, apply each fix until exit 0.

## What an agent can read here

Use [`m.write`](/guide/writing) when an agent produces JSON data instead of Markdown, [`toJsonSchema`](/guide/standard-schema#json-schema) for tool schemas, and [`SPEC.md`](https://github.com/words-with-agents/markshape/blob/main/SPEC.md) for the full contract.

## Next

- [Agent instructions](/guide/prompt), add an example and print one block
- [Issues](/guide/issues), look up every issue code
- [Streaming](/guide/streaming), render a block while a model writes it
