<script>
  import { draw, own } from "../draw.ts";

  // The markup below stays on one line: a line break between two inline nodes would reach the page as a space.
  let { of, components = {} } = $props();

  // `$state` gives a value that is already one of its proxies back as it is.
  function isLive(node) {
    const proxy = $state(node);
    return Object.is(proxy, node);
  }
</script>

{#snippet all(drawn)}{#each drawn as one}{#if typeof one === "string"}{one}{:else if "block" in one}{@const Block = own(components, one.block)}{#if Block}<Block {...one.props}>{@render all(one.children)}</Block>{:else}{@render all(one.children)}{/if}{:else if one.children}<svelte:element this={one.tag} {...one.attrs}>{@render all(one.children)}</svelte:element>{:else}<svelte:element this={one.tag} {...one.attrs} />{/if}{/each}{/snippet}{@render all(draw(of, isLive).map(({ drawn }) => drawn))}
