<h1><img src=".github/assets/logo.svg" alt="" height="28"> markshape</h1>

<!-- automd:comark-badges packages=markshape -->

[![npm version](https://comark-ui.onmax.me/badge.svg?source=npm-version&package=markshape&label=markshape&icon=npm)](https://www.npmjs.com/package/markshape)
[![npm downloads](https://comark-ui.onmax.me/badge.svg?source=npm-downloads&package=markshape&period=month&icon=npm)](https://www.npmjs.com/package/markshape)
[![CI](https://comark-ui.onmax.me/badge.svg?source=github-actions&repository=words-with-agents%2Fmarkshape&workflow=pkg-pr-new.yml&icon=github)](https://github.com/words-with-agents/markshape/actions/workflows/pkg-pr-new.yml)
[![license: MIT](https://comark-ui.onmax.me/badge.svg?label=license&value=MIT)](./LICENSE)

<!-- /automd -->

[![docs](https://comark-ui.onmax.me/badge.svg?label=docs&value=markshape.wordswithagents.com)](https://markshape.wordswithagents.com)

A component whose content lives in Markdown gets described three times: in a hand-written reader, in the component's prop types, and in the instructions an agent reads. A prop changes in one and the other two drift. markshape lets you describe the component once. That one schema checks the Markdown, types the props, writes the instructions and writes Markdown back from data.

[Docs](https://markshape.wordswithagents.com) · [Installation](https://markshape.wordswithagents.com/guide/installation) · [Schemas](https://markshape.wordswithagents.com/guide/schemas) · [For agents](https://markshape.wordswithagents.com/guide/agents)

## Install

<!-- markshape:later the npx line is checked against a run of the published command by the CLI unit -->

```sh
npx markshape
```

```sh
npm install markshape
```

Node.js 22.20 or later. The [Comark adapter](https://markshape.wordswithagents.com/integrations/comark) needs `comark`, and each [renderer](https://markshape.wordswithagents.com/guide/renderers) needs `vue`, `react` or `svelte`.

## Use

Write the schema of a block. This one is a trail card: a heading, then one stat per bullet as `Label: value`.

```ts
import * as m from "markshape";

export const TrailCard = m.block("trail-card", {
  description: "Trail name, then one stat per line as Label: value.",
  props: {
    href: m.optional(m.pipe(m.string(), m.url())),
    variant: m.optional(m.picklist(["plain", "outline"]), "plain"),
  },
  fragments: {
    title: m.heading(),
    stats: m.pipe(
      m.list(m.entry({ label: m.text(), value: m.inline() })),
      m.minLength(1),
      m.maxLength(4),
    ),
    body: m.rest(),
  },
});
export type Trail = m.InferOutput<typeof TrailCard>;
```

Then check a block. The second stat of this one has no colon:

```ts
import { comark } from "markshape/comark";

const [block] = await comark().read(`::trail-card{variant="outline"}
## Marmot Ridge

- Distance: **8** km
- Climb 320 m
::`);
const result = m.safeParse(TrailCard, block);

console.log(result.issues[0].message);
console.log(result.output.title, result.output.stats.length);
```

<!-- markshape:later replace this script and its output with `npx markshape` on a file and the output of that run, once the CLI unit lands -->

```txt
trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
Marmot Ridge 1
```

`safeParse` never throws. It names the fix in one sentence and keeps what is valid, so the title and the first stat are still in `output`. The same schema also gives you:

- [Types](https://markshape.wordswithagents.com/guide/renderers) for a Vue, React or Svelte component, and a `Nodes` component for the inline Markdown.
- [Agent instructions](https://markshape.wordswithagents.com/guide/prompt) from `m.library([TrailCard]).prompt()`.
- [Markdown from data](https://markshape.wordswithagents.com/guide/writing) with `m.write`, which parses back to the same data.
- [Streaming](https://markshape.wordswithagents.com/guide/streaming): a block a model is still writing renders what has arrived.
- Checks for [plain Markdown files](https://markshape.wordswithagents.com/integrations/markdown) and [front matter](https://markshape.wordswithagents.com/integrations/frontmatter), such as a `SKILL.md`.

## For agents

Read the [For agents](https://markshape.wordswithagents.com/guide/agents) page: it has a prompt to paste, the script that prints the instructions for your blocks, and the loop that checks what you wrote. Before changing this repository, read [`AGENTS.md`](./AGENTS.md).

## License

MIT
