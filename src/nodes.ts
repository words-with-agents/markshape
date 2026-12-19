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
const SLOT_NAME = /^[\w-]+$/;

/**
 * The name of the slot a node is, as Comark gives `#title`: a `template` block with that `name`
 * and no other prop. A name `#` cannot write is the name of no slot.
 */
export function slotOf(node: Node | undefined): string | undefined {
  if (node?.type !== "block" || node.attrs?.name !== "template") return undefined;
  const props = node.attrs.props;
  if (!isRecord(props) || Object.keys(props).length !== 1) return undefined;
  return typeof props.name === "string" && SLOT_NAME.test(props.name) ? props.name : undefined;
}

/** The node of the slot `#name`, which holds `children`. */
export function slotNode(name: string, children: Node[]): Node {
  return { type: "block", attrs: { name: "template", props: { name } }, children };
}

/** The text a reader sees, marks and HTML tags dropped. An image gives its alt text. */
export function plainText(nodes: readonly Node[]): string {
  if (nodes.length === 1 && nodes[0]?.type === "text") return nodes[0].value ?? "";
  let out = "";
  for (const node of nodes) {
    if (node.type === "text") out += node.value ?? "";
    else if (node.type === "break") out += " ";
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
export function inlineOf(node: Node): readonly Node[] {
  const children = node.children;
  if (!children || children.length === 0) return EMPTY_NODES;
  if (node.type !== "item") return children;
  if (children.length === 1) {
    const only = children[0];
    if (only?.type === "paragraph") return only.children ?? EMPTY_NODES;
    return only && BLOCK_TYPES.has(only.type) ? EMPTY_NODES : children;
  }
  // Only the first paragraph is the item's text: a second one is beside it, as a nested list is.
  const out: Node[] = [];
  let first = true;
  for (const child of children) {
    if (child.type === "paragraph") {
      if (first && child.children) out.push(...child.children);
      first = false;
    } else if (!BLOCK_TYPES.has(child.type)) {
      out.push(child);
    }
  }
  return out;
}

/** The children of a block, with inline nodes alone (as `:badge[New]` holds) read as one paragraph. */
export function blockChildren(children: Node[]): Node[] {
  if (children.length === 0 || children.some((child) => BLOCK_TYPES.has(child.type)))
    return children;
  return [{ type: "paragraph", children }];
}

/** What an item holds after its text: a code block, a nested list, a second paragraph. */
export function besideText(item: Node): Node[] {
  const children = item.children ?? [];
  const first = children.find((child) => child.type === "paragraph");
  return children.filter((child) => child !== first && BLOCK_TYPES.has(child.type));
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
  // matches no fragment and lands in the rich text, where a renderer may know it.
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

/** The nodes with no `line`: those of a prop were counted from the start of its own text. */
export function withoutLines(nodes: readonly Node[]): Node[] {
  return nodes.map((node) => {
    const copy: Node = { ...node };
    delete copy.line;
    if (node.children) copy.children = withoutLines(node.children);
    return copy;
  });
}
