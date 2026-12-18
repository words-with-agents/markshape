import { expect, test } from "vite-plus/test";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import type { Node } from "../src/types.ts";
import { Nodes } from "../src/vue.ts";
import { nodes, plain } from "./fixtures/nodes.ts";

const TrailCard = defineComponent(
  (props: { variant?: string }, { slots }) =>
    () =>
      h("article", { "data-variant": props.variant }, slots.default?.()),
  { name: "TrailCard", props: ["variant"] },
);

async function render(of: readonly Node[]): Promise<string> {
  const app = createSSRApp(Nodes, { of, components: { "trail-card": TrailCard } });
  return plain(await renderToString(app));
}

for (const [name, { of, html }] of Object.entries(nodes)) {
  test(`renders ${name}`, async () => {
    expect(await render(of)).toBe(html);
  });
}
