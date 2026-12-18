// Helpers over the neutral node model.
import { isRecord } from "./attrs.ts";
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

const EMPTY_NODES: readonly Node[] = [];

/** The text a reader sees, marks dropped. An image gives its alt text. */
export function plainText(nodes: readonly Node[]): string {
  if (nodes.length === 1 && nodes[0]?.type === "text") return nodes[0].value ?? "";
  let out = "";
  for (const node of nodes) {
    if (node.type === "text") out += node.value ?? "";
    else if (node.type === "break") out += " ";
    else if (node.type === "image")
      out += typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
    else if (node.children) out += plainText(node.children);
    else out += node.value ?? "";
  }
  return out;
}

/**
 * The inline content of a heading, a paragraph, an item or a cell. An item holds block nodes, so
 * its text is what its paragraphs hold, and a nested list or fence is not part of it; an item built
 * by hand may hold the text itself. The others hold inline nodes, where `html` and `block` are a
 * tag and a component inside the sentence.
 */
export function inlineOf(node: Node): readonly Node[] {
  const children = node.children;
  if (!children || children.length === 0) return EMPTY_NODES;
  if (node.type !== "item") return children;
  if (children.length === 1) {
    const first = children[0];
    if (first?.type === "paragraph") return first.children ?? EMPTY_NODES;
    return first && BLOCK_TYPES.has(first.type) ? EMPTY_NODES : children;
  }
  const out: Node[] = [];
  for (const child of children) {
    if (child.type === "paragraph") {
      if (child.children) out.push(...child.children);
    } else if (!BLOCK_TYPES.has(child.type)) {
      out.push(child);
    }
  }
  return out;
}

/** Joins neighbouring text nodes and trims both ends, so a split entry reads like parsed Markdown. */
export function tidyInline(nodes: readonly Node[]): Node[] {
  if (nodes.length === 0) return [];
  const out: Node[] = [];
  for (const node of nodes) {
    const last = out[out.length - 1];
    if (node.type === "text" && last?.type === "text") {
      out[out.length - 1] = { ...last, value: (last.value ?? "") + (node.value ?? "") };
    } else {
      out.push(node);
    }
  }
  const first = out[0];
  if (first?.type === "text") {
    const raw = first.value ?? "";
    const trimmed = raw.trimStart();
    if (trimmed !== raw) out[0] = { ...first, value: trimmed };
  }
  const end = out[out.length - 1];
  if (end?.type === "text") {
    const raw = end.value ?? "";
    const trimmed = raw.trimEnd();
    if (trimmed !== raw) out[out.length - 1] = { ...end, value: trimmed };
  }
  return out.some((node) => node.type === "text" && node.value === "")
    ? out.filter((node) => node.type !== "text" || node.value !== "")
    : out;
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** The nodes in a value of unknown shape, each with fields of the right type. */
export function soundNodes(value: unknown): Node[] {
  if (!Array.isArray(value)) return [];
  let out: Node[] | undefined;
  for (let i = 0; i < value.length; i++) {
    const raw: unknown = value[i];
    const node = soundNode(raw);
    if (node === undefined || node !== raw) {
      if (out === undefined) {
        // SAFETY: indices `0..i-1` already passed `soundNode` unchanged.
        out = value.slice(0, i) as Node[];
      }
      if (node !== undefined) out.push(node);
    } else if (out !== undefined) {
      out.push(node);
    }
  }
  // SAFETY: every element was verified by `soundNode` to be a sound `Node`.
  return out ?? (value as Node[]);
}

function soundNode(item: unknown): Node | undefined {
  if (!isRecord(item) || typeof item.type !== "string") return undefined;
  let dirty = false;
  let children: Node[] | undefined;
  const rawChildren: unknown = item.children;
  if (Array.isArray(rawChildren)) {
    children = soundNodes(rawChildren);
    if (children !== rawChildren) dirty = true;
  }
  for (const key in item) {
    if (!Object.hasOwn(item, key)) continue;
    const val = item[key];
    if (val === undefined) continue;
    const ok =
      key === "type" ||
      (key === "value" && typeof val === "string") ||
      (key === "children" && children !== undefined) ||
      (key === "attrs" && isRecord(val)) ||
      (key === "line" && typeof val === "number");
    if (!ok) {
      dirty = true;
      break;
    }
  }
  if (!dirty) {
    // A node with nothing to drop stays the adapter's own object, so what the adapter keyed by it,
    // as `sourceOf` does, is still found from the output.
    // SAFETY: every defined own field of `item` matches `Node`'s types.
    return item as unknown as Node;
  }
  // SAFETY: the type is deliberately not checked against `NodeType`. One this package does not know
  // matches no fragment and lands in the rest, where a renderer may know it.
  const node: Node = { type: item.type as Node["type"] };
  if (typeof item.value === "string") node.value = item.value;
  if (children !== undefined) node.children = children;
  if (isRecord(item.attrs)) node.attrs = item.attrs;
  if (typeof item.line === "number") node.line = item.line;
  return node;
}

// The adapter's own name for a node, kept beside it so the node model stays the same for every adapter.
const tags = new WeakMap<Node, string>();

/** Called by an adapter: `tag` is what its syntax tree calls the node, such as Comark's `ul`. */
export function tagNode(node: Node, tag: string): void {
  tags.set(node, tag);
}

export function tagOf(node: Node): string | undefined {
  return tags.get(node);
}
