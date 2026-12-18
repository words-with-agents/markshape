<script>
  import Nodes from "../../src/svelte/Nodes.svelte";

  let { title, tabs, lead } = $props();
</script>

<!-- One line, so the HTML holds no space between the elements. -->
<section><h2>{title}</h2>{#if lead}<p>{lead.label}</p>{/if}{#each tabs as tab}<div data-label={tab.label}><Nodes of={tab.body} /></div>{/each}</section>
