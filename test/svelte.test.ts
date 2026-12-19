import { render as renderToString } from "svelte/server";
import { expect, test } from "vite-plus/test";
import { createMarkdownParser } from "comark";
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

test("shows raw HTML from a parsed page as text", async () => {
  const { nodes: of } = await createMarkdownParser()(
    "<div>raw</div>\n\n<!-- hidden -->\n\nHi <b>there</b>",
  );
  const html = render(of);

  expect(html).toContain("&lt;div>raw&lt;/div>");
  expect(html).toContain("&lt;b>there&lt;/b>");
  expect(html).not.toMatch(/<(div|b)>|hidden/);
});
