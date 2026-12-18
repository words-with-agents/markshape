---
title: Types and renderers
description: Type a Vue, React or Svelte component from a markshape schema and render inline Markdown with the Nodes component.
navigation.order: 5
navigation.group: Tasks
icon: i-lucide-component
---

The output of a schema is the data of your component. `m.InferOutput` gives its type, and each renderer entry has a `Nodes` component for the inline Markdown and the body.

```ts [trail-card.ts]
export type Trail = m.InferOutput<typeof TrailCard>;
// {
//   href?: string;
//   variant: "plain" | "outline";
//   title: string;
//   stats: { label: string; value: Nodes }[];
//   body: Rest;
// }
```

`vue`, `react` and `svelte` are optional peers. Install the one whose entry you import.

## Parse, then render

markshape does not parse inside the component. Parse where you load the Markdown, check `success`, and pass the output down.

```ts
const [block] = await comark().read(source);
const result = m.safeParse(TrailCard, block);
if (result.success) render(result.output);
```

## Vue

Pass the output as one prop and render nodes with `Nodes`.

```vue [TrailCard.vue]
<script setup lang="ts">
import { Nodes } from "markshape/vue";
import type { Trail } from "./trail-card";

defineProps<{ trail: Trail }>();
</script>

<template>
  <article :data-variant="trail.variant">
    <h2>
      <a v-if="trail.href" :href="trail.href">{{ trail.title }}</a>
      <template v-else>{{ trail.title }}</template>
    </h2>
    <dl>
      <div v-for="s in trail.stats" :key="s.label">
        <dt>{{ s.label }}</dt>
        <dd><Nodes :of="s.value" /></dd>
      </div>
    </dl>
    <Nodes :of="trail.body" />
  </article>
</template>
```

::note
`defineProps<Trail>()` does not compile in a single-file component: the Vue compiler cannot resolve a type that comes from `m.InferOutput`. Wrap it in a prop, as above, or write the component with `defineComponent`.
::

## React

`Props<T>` is the output with the `m.rest()` key replaced by `children`. Spread the output and pass the body through `Nodes`.

```tsx [TrailCard.tsx]
import { Nodes, type Props } from "markshape/react";
import type { Trail } from "./trail-card.ts";

export function TrailCard({ variant, href, title, stats, children }: Props<Trail>) {
  return (
    <article data-variant={variant}>
      <h2>{href ? <a href={href}>{title}</a> : title}</h2>
      <dl>
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd><Nodes of={s.value} /></dd>
          </div>
        ))}
      </dl>
      {children}
    </article>
  );
}
```

```tsx [page.tsx]
const { body, ...props } = result.output;

<TrailCard {...props}>
  <Nodes of={body} />
</TrailCard>;
```

## Svelte

`Props<T>` is the same shape, with `children` as a snippet.

```svelte [TrailCard.svelte]
<script lang="ts">
  import { Nodes, type Props } from "markshape/svelte";
  import type { Trail } from "./trail-card.ts";

  let { variant, href, title, stats, children }: Props<Trail> = $props();
</script>

<article data-variant={variant}>
  <h2>{#if href}<a {href}>{title}</a>{:else}{title}{/if}</h2>
  <dl>{#each stats as s (s.label)}<div><dt>{s.label}</dt><dd><Nodes of={s.value} /></dd></div>{/each}</dl>
  {@render children?.()}
</article>
```

## The same HTML

For the card on the [Introduction](/guide) page, the three components render the same markup. It is one line, wrapped here:

```html [Output]
<article data-variant="outline">
  <h2><a href="/routes/marmot-ridge">Marmot Ridge</a></h2>
  <dl>
    <div><dt>Distance</dt><dd><strong>8</strong> km</dd></div>
    <div><dt>Climb</dt><dd>320 m</dd></div>
  </dl>
  <p>Download <a href="/maps/marmot.pdf">the map</a> before you lose signal.</p>
</article>
```

## Nodes

`Nodes` takes two props in every binding.

| Prop | Holds |
| --- | --- |
| `of` | a list of nodes: the output of `m.inline()`, `m.quote()` or `m.rest()` |
| `components` | the component of each block that can sit inside the nodes, by block name |

A body can hold another block. `Nodes` renders it with the component you register under its name. That component gets the block's props as written, not parsed, and the block's content as children (the default slot in Vue, the `children` snippet in Svelte).

```tsx
<Nodes of={page.body} components={{ "trail-card": Card }} />
```

With a `Card` that renders `<article data-variant={variant}>{children}</article>`:

```html [Output]
<p>Pick one.</p><article data-variant="outline"><h2>Marmot Ridge</h2><ul><li><p>Distance: <strong>8</strong> km</p></li></ul></article>
```

A block with no registered component still shows its content. To check a nested block against its schema, read it with [`comark().read`](/integrations/comark#nested-fences), which returns nested fences too.

## Props in each binding

| Entry | `Props<T>` |
| --- | --- |
| `markshape/vue` | `T` as it is |
| `markshape/react` | `T` without the `m.rest()` key, plus `children?: ReactNode` |
| `markshape/svelte` | `T` without the `m.rest()` key, plus `children?: Snippet` |

Each entry also exports the types `Nodes`, `Node` and `Rest`.

## Next

- [Streaming](/guide/streaming), render a block before it is complete
- [Writing Markdown](/guide/writing), turn nodes back into Markdown
- [Comark](/integrations/comark), read fences from a file
