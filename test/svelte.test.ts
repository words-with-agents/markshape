import { render as renderToString } from "svelte/server";
import { expect, test } from "vite-plus/test";
import { Nodes } from "../src/svelte.ts";
import { nodes, plain } from "./fixtures/nodes.ts";
import TrailCard from "./fixtures/TrailCard.svelte";

for (const [name, { of, html }] of Object.entries(nodes)) {
  test(`renders ${name}`, () => {
    const { body } = renderToString(Nodes, {
      props: { of, components: { "trail-card": TrailCard } },
    });
    expect(plain(body)).toBe(html);
  });
}
