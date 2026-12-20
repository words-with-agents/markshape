import { render as renderToString } from "svelte/server";
import { checkRenderer } from "./render.ts";
import { Nodes } from "../src/svelte.ts";
import { nodes, plain } from "./fixtures/nodes.ts";
import TrailCard from "./fixtures/TrailCard.svelte";

function render(of: (typeof nodes)[string]["of"]): string {
  const { body } = renderToString(Nodes, {
    props: { of, components: { "trail-card": TrailCard } },
  });
  return plain(body);
}

checkRenderer(render);
