import { render as renderToString } from "svelte/server";
import { checkRenderer } from "./render.ts";
import { Nodes } from "../src/svelte.ts";
import { plain } from "./fixtures/nodes.ts";
import TrailCard from "./fixtures/TrailCard.svelte";

checkRenderer((of) => {
  const { body } = renderToString(Nodes, {
    props: { of, components: { "trail-card": TrailCard } },
  });
  return plain(body);
});
