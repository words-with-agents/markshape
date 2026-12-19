import type { Node, Nodes } from "../src/types.ts";

/** The `$.start` line of a tuple, if it has one. */
const startOf = (node: Node): unknown => (typeof node === "string" ? undefined : node[1].$?.start);

const childrenOf = (node: Node): Nodes => (typeof node === "string" ? [] : node.slice(2));

/** The nodes without their lines, to compare what two adapters read. */
export function withoutLines(nodes: Nodes): Node[] {
  return nodes.map((node) => {
    if (typeof node === "string") return node;
    const [tag, { $, ...attrs }, ...children] = node;
    const { start: _start, ...rest } = $ ?? {};
    return [
      tag,
      Object.keys(rest).length ? { ...attrs, $: rest } : attrs,
      ...withoutLines(children),
    ];
  });
}

export function hasLine(nodes: Nodes): boolean {
  return nodes.some((node) => startOf(node) !== undefined || hasLine(childrenOf(node)));
}

/** Every element has a line; a bare string is text and cannot carry one. */
export function everyLine(nodes: Nodes): boolean {
  return nodes.every(
    (node) =>
      typeof node === "string" ||
      (typeof startOf(node) === "number" && everyLine(childrenOf(node))),
  );
}

export const text = (value: string): Node => value;
export const paragraph = (...children: Node[]): Node => ["p", {}, ...children];
