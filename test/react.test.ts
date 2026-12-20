import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, vi } from "vite-plus/test";
import { checkRenderer } from "./render.ts";
import { Nodes } from "../src/react.ts";
import { plain } from "./fixtures/nodes.ts";

function TrailCard({ variant, children }: { variant?: string; children?: ReactNode }): ReactNode {
  return createElement("article", { "data-variant": variant }, children);
}

checkRenderer((of) => {
  // React reports a problem with the elements it was given, such as a list with no keys, here.
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const html = renderToStaticMarkup(
      createElement(Nodes, { of, components: { "trail-card": TrailCard } }),
    );
    expect(error.mock.calls).toEqual([]);
    return plain(html);
  } finally {
    error.mockRestore();
  }
});
