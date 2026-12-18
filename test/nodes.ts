import type { Node, Nodes } from "../src/types.ts";

/** The nodes without their lines, to compare what two adapters read. */
export function withoutLines(nodes: Nodes): Node[] {
  return nodes.map((node) => {
    const copy: Node = { ...node };
    delete copy.line;
    if (node.children) copy.children = withoutLines(node.children);
    return copy;
  });
}

export function hasLine(nodes: Nodes): boolean {
  return nodes.some((node) => node.line !== undefined || hasLine(node.children ?? []));
}

export function everyLine(nodes: Nodes): boolean {
  return nodes.every((node) => typeof node.line === "number" && everyLine(node.children ?? []));
}

export const text = (value: string): Node => ({ type: "text", value });
export const paragraph = (...children: Node[]): Node => ({ type: "paragraph", children });
