import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vite-plus/test";
import { Nodes } from "../src/react.ts";
import { nodes, plain } from "./fixtures/nodes.ts";

function TrailCard({ variant, children }: { variant?: string; children?: ReactNode }): ReactNode {
  return createElement("article", { "data-variant": variant }, children);
}

for (const [name, { of, html }] of Object.entries(nodes)) {
  test(`renders ${name}`, () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(
      plain(
        renderToStaticMarkup(createElement(Nodes, { of, components: { "trail-card": TrailCard } })),
      ),
    ).toBe(html);
    expect(error.mock.calls).toEqual([]);
    error.mockRestore();
  });
}
