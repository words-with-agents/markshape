import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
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
    expect(render(of)).toBe(html);
  });
}
