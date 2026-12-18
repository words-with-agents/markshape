---
title: markshape
description: One schema per Markdown component checks the Markdown, types the Vue, React or Svelte props, writes the agent instructions and writes Markdown back.
layout: home
seo.title: markshape · One schema per Markdown component
---

::markshape-hero
# One schema per Markdown component

A component whose content lives in Markdown gets described three times: in a reader, in the prop types and in the instructions an agent reads. markshape lets you describe it once.

#agents
```text
Install markshape with npm install markshape. Follow https://markshape.wordswithagents.com/guide/agents to write one schema per Markdown component, check each block with safeParse, and fix every issue by doing what its sentence says.
```

#humans
```sh pm
pnpm add markshape
```

#code
```md
::trail-card{variant="outline"}
## Marmot Ridge

- Distance: **8** km
- Climb 320 m
::
```

#output
<!-- prettier-ignore -->
```text [Output]
trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```
::

## Five things from one schema

::card-group
:::card{title="Checks the Markdown" icon="i-lucide-scan-text" to="/guide/issues"}
Each issue is one sentence that names the fix. What is valid is kept.
:::

:::card{title="Types the props" icon="i-lucide-braces" to="/guide/renderers"}
The same schema types the Vue, React or Svelte component.
:::

:::card{title="Writes the agent instructions" icon="i-lucide-bot" to="/guide/prompt"}
`library().prompt()` prints what an agent reads before it writes a block.
:::

:::card{title="Writes Markdown back" icon="i-lucide-pencil-line" to="/guide/writing"}
`write` turns typed data into a block that parses back to the same data.
:::

:::card{title="Reads a block while it streams" icon="i-lucide-loader" to="/guide/streaming"}
With `partial`, a fragment that has not arrived is pending, not an issue.
:::

:::card{title="Reads three places" icon="i-lucide-plug" to="/integrations/comark"}
Comark fences, plain Markdown files and front matter.
:::
::

Start with [Check your first block](/guide/installation), or read [the schema](/guide/schemas) of the trail card above.
