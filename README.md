<h1><img src=".github/assets/logo.svg" alt="" height="28"> markshape</h1>

<!-- automd:comark-badges packages=markshape -->

[![npm version](https://comark-ui.onmax.me/badge.svg?source=npm-version&package=markshape&label=markshape&icon=npm)](https://www.npmjs.com/package/markshape)
[![npm downloads](https://comark-ui.onmax.me/badge.svg?source=npm-downloads&package=markshape&period=month&icon=npm)](https://www.npmjs.com/package/markshape)
[![CI](https://comark-ui.onmax.me/badge.svg?source=github-actions&repository=words-with-agents%2Fmarkshape&workflow=pkg-pr-new.yml&icon=github)](https://github.com/words-with-agents/markshape/actions/workflows/pkg-pr-new.yml)
[![license: MIT](https://comark-ui.onmax.me/badge.svg?label=license&value=MIT)](./LICENSE)

<!-- /automd -->

[![docs](https://comark-ui.onmax.me/badge.svg?label=docs&value=markshape.wordswithagents.com)](https://markshape.wordswithagents.com)

A component whose content lives in Markdown gets described three times: in a hand-written reader, in the component's prop types, and in the instructions an agent reads. markshape lets you describe it once, and that one schema checks the Markdown, types the props, writes the instructions and writes Markdown back from data.

> [!WARNING]
> markshape is not released. The repository holds the scaffold and [`SPEC.md`](./SPEC.md), the contract the code is being built against. Nothing below runs yet, and the docs site is not up.

[Docs](https://markshape.wordswithagents.com) · [Installation](https://markshape.wordswithagents.com/guide/installation) · [For agents](https://markshape.wordswithagents.com/guide/agents)

## Install

The package is not on npm yet. Once it is:

```sh
npm install markshape
```

Node.js 22.20 or later.

## Use

This is the schema `SPEC.md` describes, for a trail card written as a Comark fence. It is the planned API, not a run of the package.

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

```md
::trail-card{variant="outline" href="/routes/marmot-ridge"}

## Marmot Ridge

- Distance: **8** km
- Climb: 320 m
  ::
```

## For agents

Read [`SPEC.md`](./SPEC.md) for the signatures and the scenarios, and [`AGENTS.md`](./AGENTS.md) before changing the code. The skill and the For agents page come with the command line.

## License

MIT
