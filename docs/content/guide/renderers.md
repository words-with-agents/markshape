---
title: Types and renderers
description: Type a Vue, React or Svelte component from a markshape schema and render inline Markdown with the Nodes component.
navigation.order: 5
navigation.group: Tasks
icon: i-lucide-component
---

`m.InferOutput<typeof Schema>` types a component from its schema, and each renderer entry (`markshape/vue`, `markshape/react`, `markshape/svelte`) exports `Nodes`, `Props<T>`, and the node types (`Nodes`, `Node`, `RichText`). Install the framework peer whose entry you import.

Parse where you load the Markdown, check `result.success`, then pass the output to your component:

```ts
export type Trail = m.InferOutput<typeof TrailCard>;
const [block] = await comark().read(source);
const result = m.safeParse(TrailCard, block);
if (result.success) render(result.output);
```

## Vue

Declare single-file component props with `propsOf(Schema)`, which builds required/optional props and defaults directly from the schema and leaves the `m.richText()` fragment to the default slot:

```vue [TrailCard.vue]
<script setup lang="ts">
import { Nodes, propsOf } from "markshape/vue";
import { TrailCard } from "./trail-card";

defineProps(propsOf(TrailCard));
</script>

<template>
  <article :data-variant="variant">
    <h2><a v-if="href" :href="href">{{ title }}</a><template v-else>{{ title }}</template></h2>
    <dl>
      <div v-for="s in stats" :key="s.label"><dt>{{ s.label }}</dt><dd><Nodes :of="s.value" /></dd></div>
    </dl>
    <slot />
  </article>
</template>
```

Pass the rest of `output` with `v-bind` and render `body` in the default slot:

```vue [Page.vue]
<script setup lang="ts">
const { body, ...props } = result.output;
</script>

<template>
  <TrailCard v-bind="props"><Nodes :of="body" /></TrailCard>
</template>
```

`propsOf` marks required props/fragments as required, `m.optional(atom, fallback)` with `default: fallback`, Standard Schema props with their JSON Schema type (not required), variant keys as not required, and omits the `m.richText()` body.

::warning
`defineProps<Trail>()` fails in Vue SFC compilation with `Unresolvable type: TSConditionalType` because Vue's compiler cannot resolve `m.InferOutput`. Use `propsOf(TrailCard)` or wrap in one prop (`defineProps<{ trail: Trail }>()`).
::

## React

`Props<T>` replaces the `m.richText()` key with `children?: ReactNode`:

```tsx [TrailCard.tsx]
import { Nodes, type Props } from "markshape/react";
import type { Trail } from "./trail-card.ts";

export function TrailCard({ variant, href, title, stats, children }: Props<Trail>) {
  return (
    <article data-variant={variant}>
      <h2>{href ? <a href={href}>{title}</a> : title}</h2>
      <dl>
        {stats.map((s) => (
          <div key={s.label}><dt>{s.label}</dt><dd><Nodes of={s.value} /></dd></div>
        ))}
      </dl>
      {children}
    </article>
  );
}
```

Render with `const { body, ...props } = result.output; <TrailCard {...props}><Nodes of={body} /></TrailCard>`.

## Svelte

`Props<T>` adds `children?: Snippet`:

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

All three render identical HTML for the card on [Introduction](/guide).

## Nodes

`Nodes` takes `of` (a node list from `m.richText()` or `m.quote()`) and optional `components` (a map from block name to component for nested blocks inside the nodes). Registered components receive the block's written props and its children (default slot in Vue, `children` snippet in Svelte); unregistered blocks render their content.

```tsx
<Nodes of={page.body} components={{ "trail-card": Card }} />
```

While a page streams, `Nodes` redraws only the nodes that changed. Replace a node instead of changing it in place, and keep the list in `shallowRef` (Vue) or `$state.raw` (Svelte): a deep `ref` or `$state` shows every change inside a node, and redraws all of them each time.

Because nodes are Comark's tuple tree, Comark's renderers (such as `<MarkdownDocument :value="{ nodes }">`) also render them. [Nested blocks](/guide/schemas#nested-blocks) stay as props (object or array) whose own `m.richText()` fields render via `Nodes`.

## TypeScript

`Props<T>` and `propsOf` catch unknown or missing props at compile time, matching `prop-unknown` and `prop-missing` in Markdown:

```ts
const title: Props<Trail>["title"] = undefined; // error: string required
const href: Props<Trail>["href"] = undefined;   // ok: optional
```

## Next

- [Streaming](/guide/streaming), render a block before it is complete
- [Writing Markdown](/guide/writing), turn nodes back into Markdown
- [Comark](/integrations/comark), read fences from a file
