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
//   body: RichText;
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

A single-file component declares its props with `propsOf`, which builds them from the schema. Each prop and each fragment is a prop, typed as in `Trail`, and the `m.richText()` key is the default slot.

```vue [TrailCard.vue]
<script setup lang="ts">
import { Nodes, propsOf } from "markshape/vue";
import { TrailCard } from "./trail-card";

defineProps(propsOf(TrailCard));
</script>

<template>
  <article :data-variant="variant">
    <h2>
      <a v-if="href" :href="href">{{ title }}</a>
      <template v-else>{{ title }}</template>
    </h2>
    <dl>
      <div v-for="s in stats" :key="s.label">
        <dt>{{ s.label }}</dt>
        <dd><Nodes :of="s.value" /></dd>
      </div>
    </dl>
    <slot />
  </article>
</template>
```

Bind the output without its body, and pass the body through `Nodes`.

```vue [Page.vue]
<script setup lang="ts">
const { body, ...props } = result.output;
</script>

<template>
  <TrailCard v-bind="props">
    <Nodes :of="body" />
  </TrailCard>
</template>
```

`propsOf` reads the schema, so it also declares what a type cannot:

| In the schema | The Vue prop |
| --- | --- |
| a prop or a fragment | required |
| `m.optional(atom)` | not required |
| `m.optional(atom, fallback)` | not required, with the fallback as its default |
| a Standard Schema prop | the type its JSON Schema names, or any value; not required |
| `m.richText()` | no prop: it is the default slot |
| a key of a variant | not required, since another variant may not have it |

::warning
`defineProps<Trail>()` does not compile in a single-file component. Vue's compiler builds the props from the syntax of the type, follows `Trail` to `m.InferOutput` and stops with `Unresolvable type: TSConditionalType`. Use `propsOf`. To keep the output in one prop, `defineProps<{ trail: Trail }>()` compiles, and the template then reads `trail.title`.
::

## React

`Props<T>` is the output with the `m.richText()` key replaced by `children`. Spread the output and pass the body through `Nodes`.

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
| `of` | a list of nodes: the output of `m.richText()`, `m.quote()` or `m.richText()` |
| `components` | the component of each block that can sit inside the nodes, by block name |

A body can hold another block. `Nodes` renders it with the component you register under its name. That component gets the block's props as written, not parsed, and the block's content as children (the default slot in Vue, the `children` snippet in Svelte).

```tsx
<Nodes of={page.body} components={{ "trail-card": Card }} />
```

With a `Card` that renders `<article data-variant={variant}>{children}</article>`:

```html [Output]
<p>Pick one.</p><article data-variant="outline"><h2>Marmot Ridge</h2><ul><li><p>Distance: <strong>8</strong> km</p></li></ul></article>
```

The nodes are Comark's tuples, so Comark's own renderers can draw them too: `<MarkdownDocument :value="{ nodes }">` in Vue. Use `Nodes` when you want `components` by block name.

A block with no registered component still shows its content. To check a nested block against its schema, read it with [`comark().read`](/integrations/comark#nested-fences), which returns nested fences too.

## Props in each binding

| Entry | `Props<T>` |
| --- | --- |
| `markshape/vue` | `T` without the `m.richText()` key, which is the default slot |
| `markshape/react` | `T` without the `m.richText()` key, plus `children?: ReactNode` |
| `markshape/svelte` | `T` without the `m.richText()` key, plus `children?: Snippet` |

A [nested block](/guide/schemas#nested-blocks) stays a prop: an object for a block schema, a list for `m.array`. Its own `m.richText()` key is a list of nodes, which the component draws with `Nodes`.

Each entry also exports the types `Nodes`, `Node` and `RichText`. `markshape/vue` has `propsOf` too, because a single-file component cannot take `Props<T>` in `defineProps`.

## TypeScript

The props come from the schema, so a component that disagrees with it does not compile. Reading a prop the schema lacks is an error, here in React:

```tsx
function TrailCard({ title, stars }: Props<Trail>) {
  //                        ^ Property 'stars' does not exist on type 'Props<Trail>'.
}
```

A required prop or fragment is not optional in `Props<Trail>`, and one wrapped in `m.optional` with no fallback is:

```ts
const title: Props<Trail>["title"] = undefined;
//    ^ Type 'undefined' is not assignable to type 'string'.
const href: Props<Trail>["href"] = undefined; // compiles: `href` is `string | undefined`
```

`propsOf` gives a Vue component the same two errors on `props`. In the Markdown, the same schema reports an unknown prop as [`prop-unknown`](/guide/issues#codes) and a missing one as `prop-missing`.

## Next

- [Streaming](/guide/streaming), render a block before it is complete
- [Writing Markdown](/guide/writing), turn nodes back into Markdown
- [Comark](/integrations/comark), read fences from a file
