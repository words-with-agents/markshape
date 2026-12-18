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

/** The text a reader sees, marks and HTML tags dropped. An image gives its alt text. */
export function plainText(nodes: readonly Node[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "break") out += " ";
    else if (node.type === "image")
      out += typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
    else if (node.children) out += plainText(node.children);
    // The plain adapter gives a tag as its own node and Comark gives the whole element as one.
    else if (node.type === "html") out += (node.value ?? "").replace(TAG, breakOrNothing);
    else out += node.value ?? "";
  }
  return out;
}

const TAG = /<!--[\s\S]*?-->|<[^>]*>/g;

function breakOrNothing(tag: string): string {
  return /^<br\b/i.test(tag) ? " " : "";
}

/**
 * The inline content of a heading, a paragraph, an item or a cell. An item holds block nodes, so
 * its text is what its first paragraph holds, and what `besideText` gives is not part of it; an
 * item built by hand may hold the text itself. The others hold inline nodes, where `html` and
 * `block` are a tag and a component inside the sentence.
 */
export function inlineOf(node: Node): Node[] {
  const children = node.children ?? [];
  if (node.type !== "item") return children;
  const first = children.find((child) => child.type === "paragraph");
  return children.flatMap((child) =>
    child === first ? (child.children ?? []) : BLOCK_TYPES.has(child.type) ? [] : [child],
  );
}

/** What an item holds after its text: a code block, a nested list, a second paragraph. */
export function besideText(item: Node): Node[] {
  const children = item.children ?? [];
  const first = children.find((child) => child.type === "paragraph");
  return children.filter((child) => child !== first && BLOCK_TYPES.has(child.type));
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

/** The nodes in a value of unknown shape, each with fields of the right type. */
export function soundNodes(value: unknown): Node[] {
  return Array.isArray(value) ? value.flatMap((item) => soundNode(item) ?? []) : [];
}

function soundNode(item: unknown): Node | undefined {
  if (!isRecord(item) || typeof item.type !== "string") return undefined;
  // SAFETY: the type is deliberately not checked against `NodeType`. One this package does not know
  // matches no fragment and lands in the rich text, where a renderer may know it.
  const node: Node = { type: item.type as Node["type"] };
  if (typeof item.value === "string") node.value = item.value;
  if (Array.isArray(item.children)) node.children = soundNodes(item.children);
  if (isRecord(item.attrs)) node.attrs = item.attrs;
  if (typeof item.line === "number") node.line = item.line;
  const children: unknown = item.children;
  const kept =
    Object.keys(item).every((key) => item[key] === undefined || Object.hasOwn(node, key)) &&
    (!Array.isArray(children) ||
      children.every((child, index) => child === node.children?.[index]));
  // A node with nothing to drop stays the adapter's own object, so what the adapter keyed by it,
  // as `sourceOf` does, is still found from the output.
  // SAFETY: every field of `item` was read into `node` with the type `Node` gives it.
  return kept ? (item as unknown as Node) : node;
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

/** The nodes with no `line`: those of a prop were counted from the start of its own text. */
export function withoutLines(nodes: readonly Node[]): Node[] {
  return nodes.map((node) => {
    const copy: Node = { ...node };
    delete copy.line;
    if (node.children) copy.children = withoutLines(node.children);
    return copy;
  });
}
