<script lang="ts">
  import { Nodes, type Props } from "markshape/svelte";
  import type { Trail } from "../docs.test.ts";

  let { variant, href, title, stats, children }: Props<Trail> = $props();
</script>

<article data-variant={variant}>
  <h2>{#if href}<a {href}>{title}</a>{:else}{title}{/if}</h2>
  <dl>{#each stats as s (s.label)}<div><dt>{s.label}</dt><dd><Nodes of={s.value} /></dd></div>{/each}</dl>
  {@render children?.()}
</article>
