import { createElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vite-plus/test";
import { checkRenderer } from "./render.ts";
import { Nodes, type NodesProps } from "../src/react.ts";
import type { Node } from "../src/types.ts";
import { plain } from "./fixtures/nodes.ts";

function TrailCard({ variant, children }: { variant?: string; children?: ReactNode }): ReactNode {
  return createElement("article", { "data-variant": variant }, children);
}

checkRenderer((of) => {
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

test("React gets the same element for a node until the component it uses changes", () => {
  const of: Node[] = [
    ["p", {}, "Pack water"],
    ["trail-card", { variant: "plain" }, "Marmot Ridge"],
  ];
  // SAFETY: `Nodes` returns a fragment, whose children are the elements of the nodes.
  const elements = (components: NodesProps["components"]) =>
    (Nodes({ of, components }) as ReactElement<{ children: ReactNode[] }>).props.children;
  const Other = () => createElement("aside");

  const first = elements({ "trail-card": TrailCard });
  const again = elements({ "trail-card": TrailCard, unused: Other });
  expect(again[0]).toBe(first[0]);
  expect(again[1]).toBe(first[1]);

  const changed = elements({ "trail-card": Other });
  expect(changed[0]).toBe(first[0]);
  expect(renderToStaticMarkup(changed[1])).toBe("<aside></aside>");
  expect(renderToStaticMarkup(elements({})[1])).toBe("Marmot Ridge");
});
