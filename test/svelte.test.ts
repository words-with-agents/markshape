import { render as renderToString } from "svelte/server";
import { expect, test } from "vite-plus/test";
import { Nodes } from "../src/svelte.ts";
import { nodes, plain } from "./fixtures/nodes.ts";
import TrailCard from "./fixtures/TrailCard.svelte";

function render(of: (typeof nodes)[string]["of"]): string {
  const { body } = renderToString(Nodes, {
    props: { of, components: { "trail-card": TrailCard } },
  });
  return plain(body);
}

for (const [name, { of, html }] of Object.entries(nodes)) {
  test(`renders ${name}`, () => {
    expect(render(of)).toBe(html);
  });
}
