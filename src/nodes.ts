// Helpers over the neutral node model.
import type { Node } from "./types.ts";

const BLOCK_TYPES = new Set([
  "heading",
  "paragraph",
  "list",
  "item",
  "table",
  "row",
  "cell",
  "code",
  "quote",
  "rule",
  "html",
  "block",
]);

/** The text a reader sees, marks dropped. An image gives its alt text. */
export function plainText(nodes: readonly Node[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "break") out += " ";
    else if (node.type === "image")
      out += typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
    else if (node.children) out += plainText(node.children);
    else out += node.value ?? "";
  }
  return out;
}

/**
 * The inline content of a heading, a paragraph, an item or a cell. An adapter may put an item's
 * text straight in the item or inside a paragraph, so both read the same.
 */
export function inlineOf(node: Node): Node[] {
  return (node.children ?? []).flatMap((child) =>
    child.type === "paragraph"
      ? (child.children ?? [])
      : BLOCK_TYPES.has(child.type)
        ? []
        : [child],
  );
}

/** Joins neighbouring text nodes and trims both ends, so a split entry reads like parsed Markdown. */
export function tidyInline(nodes: readonly Node[]): Node[] {
  const out: Node[] = [];
  for (const node of nodes) {
    const last = out.at(-1);
    if (node.type === "text" && last?.type === "text") {
      out[out.length - 1] = { ...last, value: (last.value ?? "") + (node.value ?? "") };
    } else {
      out.push(node);
    }
  }
  const first = out[0];
  if (first?.type === "text") out[0] = { ...first, value: (first.value ?? "").trimStart() };
  const end = out.at(-1);
  if (end?.type === "text") out[out.length - 1] = { ...end, value: (end.value ?? "").trimEnd() };
  return out.filter((node) => node.type !== "text" || node.value !== "");
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The nodes in a value of unknown shape, each with fields of the right type. */
export function soundNodes(value: unknown): Node[] {
  if (!Array.isArray(value)) return [];
  const nodes: Node[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.type !== "string") continue;
    // SAFETY: the type is deliberately not checked against `NodeType`. One this package does not know
    // matches no fragment and lands in the rest, where a renderer may know it.
    const node: Node = { type: item.type as Node["type"] };
    if (typeof item.value === "string") node.value = item.value;
    if (Array.isArray(item.children)) node.children = soundNodes(item.children);
    if (isRecord(item.attrs)) node.attrs = item.attrs;
    if (typeof item.line === "number") node.line = item.line;
    nodes.push(node);
  }
  return nodes;
}
