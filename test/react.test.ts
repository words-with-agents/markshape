import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vite-plus/test";
import { createMarkdownParser } from "comark";
import { Nodes } from "../src/react.ts";
import { nodes, plain } from "./fixtures/nodes.ts";

function TrailCard({ variant, children }: { variant?: string; children?: ReactNode }): ReactNode {
  return createElement("article", { "data-variant": variant }, children);
}

function render(of: (typeof nodes)[string]["of"]): string {
  return plain(
    renderToStaticMarkup(createElement(Nodes, { of, components: { "trail-card": TrailCard } })),
  );
}

for (const [name, { of, html }] of Object.entries(nodes)) {
  test(`renders ${name}`, () => {
    // React reports a problem with the elements it was given, such as a list with no keys, here.
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(render(of)).toBe(html);
    expect(error.mock.calls).toEqual([]);
    error.mockRestore();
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
