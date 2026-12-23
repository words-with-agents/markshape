<h1><img src=".github/assets/logo.svg" alt="" height="28"> markshape</h1>

<!-- automd:comark-badges packages=markshape -->

[![npm version](https://comark-ui.onmax.me/badge.svg?source=npm-version&package=markshape&label=markshape&icon=npm)](https://www.npmjs.com/package/markshape)
[![npm downloads](https://comark-ui.onmax.me/badge.svg?source=npm-downloads&package=markshape&period=month&icon=npm)](https://www.npmjs.com/package/markshape)
[![CI](https://comark-ui.onmax.me/badge.svg?source=github-actions&repository=words-with-agents%2Fmarkshape&workflow=pkg-pr-new.yml&icon=github)](https://github.com/words-with-agents/markshape/actions/workflows/pkg-pr-new.yml)
[![license: MIT](https://comark-ui.onmax.me/badge.svg?label=license&value=MIT)](./LICENSE)

<!-- /automd -->

[![docs](https://comark-ui.onmax.me/badge.svg?label=docs&value=markshape.wordswithagents.com)](https://markshape.wordswithagents.com)

Describe each Markdown component once: one schema validates the Markdown, types Vue/React/Svelte props, generates agent instructions and writes Markdown back from data.

[Docs](https://markshape.wordswithagents.com) · [Installation](https://markshape.wordswithagents.com/guide/installation) · [Schemas](https://markshape.wordswithagents.com/guide/schemas) · [For agents](https://markshape.wordswithagents.com/guide/agents)

## Install

The example below uses [Comark fences](https://markshape.wordswithagents.com/integrations/comark). Install both packages on Node.js 22.20+:

```sh
npm install markshape comark@~0.10.1
```

For plain Markdown, install `markshape` alone. Add `vue`, `react` or `svelte` for [renderers](https://markshape.wordswithagents.com/guide/renderers).

## Use

Define schemas in `markshape.config.ts`:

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
      m.list(m.entry({ label: m.text(), value: m.richText() })),
      m.minLength(1),
      m.maxLength(4),
    ),
    body: m.richText(),
  },
});
export type Trail = m.InferOutput<typeof TrailCard>;

export default m.defineConfig({ blocks: [TrailCard] });
```

<!-- prettier-ignore -->
```md
::trail-card{variant="outline" href="/routes/marmot-ridge"}
## Marmot Ridge

Download [the map](/maps/marmot.pdf) before you lose signal.

- Distance: **8** km
- Climb 320 m
::
```

```txt
$ npx markshape
✖ 1 error in 3 files, 4 blocks

error entry-separator  docs/trails.md:5  trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

From [`examples/basic`](./examples/basic). The same schema powers [`safeParse`](https://markshape.wordswithagents.com/guide/issues) (never throws, keeps valid parts), [Vue/React/Svelte types](https://markshape.wordswithagents.com/guide/renderers), [`prompt`](https://markshape.wordswithagents.com/guide/prompt), [`write`](https://markshape.wordswithagents.com/guide/writing), [streaming](https://markshape.wordswithagents.com/guide/streaming), [plain Markdown](https://markshape.wordswithagents.com/integrations/markdown)/[front matter](https://markshape.wordswithagents.com/integrations/frontmatter), [CLI](https://markshape.wordswithagents.com/integrations/cli) (`--json`), and [Vite Doctor](https://markshape.wordswithagents.com/integrations/vite-doctor) (`markshape/doctor`).

For coding agents, load [`skills/markshape/SKILL.md`](./skills/markshape/SKILL.md) (see [For agents](https://markshape.wordswithagents.com/guide/agents)). Contributors: read [`AGENTS.md`](./AGENTS.md). MIT licensed.
