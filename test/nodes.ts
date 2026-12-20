import { childrenOf } from "../src/nodes.ts";
import type { Node, Nodes } from "../src/types.ts";

const startOf = (node: Node): unknown => (typeof node === "string" ? undefined : node[1].$?.start);

export function withoutLines(nodes: Nodes): Node[] {
  return nodes.map((node) => {
    if (typeof node === "string") return node;
    const [tag, { $, ...attrs }, ...children] = node;
    const { start: _, ...rest } = $ ?? {};
    return [
      tag,
      Object.keys(rest).length ? { ...attrs, $: rest } : attrs,
      ...withoutLines(children),
    ] as Node;
  });
}

export const hasLine = (nodes: Nodes): boolean =>
  nodes.some((node) => startOf(node) !== undefined || hasLine(childrenOf(node)));

export const everyLine = (nodes: Nodes): boolean =>
  nodes.every(
    (node) =>
      typeof node === "string" ||
      (typeof startOf(node) === "number" && everyLine(childrenOf(node))),
  );

export const text = (value: string): Node => value;
export const paragraph = (...children: Node[]): Node => ["p", {}, ...children];
