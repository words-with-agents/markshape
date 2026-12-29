// The reading table over Comark's tree: what kind a tag is, the inline content of a node, and the
// notes markshape keeps beside it. Nothing here changes a node it did not build.
import { isRecord, tryJson } from "./attrs.ts";
import type { Block, Comment, Element, Node, NodeType } from "./types.ts";

import { kinds } from "./vocabulary.ts";

const HTML_KINDS = new Map<string, NodeType>(Object.entries(kinds));

// Tags that sit inside a sentence. An unknown tag is a component, which is a block unless it stands
// in a paragraph.
const PHRASING = new Set(["strong", "em", "del", "code", "a", "img", "br", "span", "input"]);

const EMPTY_NODES: readonly Node[] = [];
const SLOT_NAME = /^[\w-]+$/;
const TAG = /<!--[\s\S]*?-->|<[^>]*>/g;
const CODE_LINES = /(?:^|\s)\{(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)\}/;
const CODE_FILENAME = /\[([^[\]]+)\]/;
const CODE_STEPS = /\[\[.*\]\]/;
const CODE_TITLE = /(?:^|\s)(?:title|filename)=(["'])(.*?)\1/;

export function isElement(node: Node): node is Element {
  return typeof node !== "string" && node[0] !== null;
}

export function childrenOf(node: Node): readonly Node[] {
  if (typeof node === "string" || node[0] === null) return EMPTY_NODES;
  const [, , ...children] = node;
  return children;
}

/**
 * The kind a node is read as. A fence named like an HTML tag (`::code`, `::a`) cannot be told
 * from that tag and is read as it. An alert is a component: `blockquote` with an `as`.
 */
export function typeOf(node: Node): NodeType {
  if (typeof node === "string") return "text";
  if (node[0] === null || node[1].$?.html) return "html";
  if (node[0] === "blockquote" && node[1].as !== undefined) return "block";
  return HTML_KINDS.get(node[0]) ?? "block";
}

// A node that sits inside a sentence: text, a comment, a mark, a link, or HTML that is not a block.
export function isInline(node: Node): boolean {
  if (typeof node === "string" || node[0] === null) return true;
  return node[1].$?.html ? !node[1].$.block : PHRASING.has(node[0]);
}

/** The 1-based line a node starts on, when its reader had one. Comark's own `$.line` is the end line. */
export function lineOf(node: Node): number | undefined {
  const start = typeof node === "string" ? undefined : node[1].$?.start;
  return typeof start === "number" ? start : undefined;
}

/**
 * The name of the slot a node is, as Comark gives `#title`: a `template` with that `name` and no
 * other attribute. A name `#` cannot write is the name of no slot.
 */
export function slotOf(node: Node | undefined): string | undefined {
  if (!node || typeof node === "string" || node[0] !== "template") return undefined;
  const { $: _notes, name, ...rest } = node[1];
  return Object.keys(rest).length === 0 && typeof name === "string" && SLOT_NAME.test(name)
    ? name
    : undefined;
}

/** The node of the slot `#name`, which holds `children`. */
export function slotNode(name: string, children: Node[]): Element {
  return ["template", { name }, ...children];
}

/** The text a reader sees, marks and HTML tags dropped. An image gives its alt text. */
export function plainText(nodes: readonly Node[]): string {
  let out = "";
  for (const node of nodes) {
    if (typeof node === "string") out += node;
    else if (node[0] === null) {
      out += node[1].$?.html ? node[2].replace(TAG, (t) => (/^<br\b/i.test(t) ? " " : "")) : "";
    } else if (node[0] === "br") out += " ";
    else if (node[0] === "img") out += typeof node[1].alt === "string" ? node[1].alt : "";
    else if (node[0] !== "input") out += plainText(childrenOf(node));
  }
  return out;
}

// A task item's checkbox: the first inline node of its paragraph, or of the item itself.
function isCheckbox(node: Node | undefined): node is Element {
  return (
    node !== undefined && isElement(node) && node[0] === "input" && node[1].type === "checkbox"
  );
}

/**
 * The inline content of a heading, a paragraph, an item or a cell. An item holds blocks, so its
 * text is what its first paragraph holds, and what `besideText` gives is not part of it; an item
 * built by hand may hold the text itself. A task's checkbox is not part of the text, nor is the
 * space after it.
 */
// Only the first paragraph is the item's text: a second one is beside it, as a nested list is.
export function inlineOf(node: Node): readonly Node[] {
  const children = childrenOf(node);
  if (children.length === 0) return EMPTY_NODES;
  let inline: readonly Node[];
  if (typeOf(node) !== "item") {
    inline = children;
  } else {
    const out: Node[] = [];
    let first = true;
    for (const child of children) {
      if (typeOf(child) === "paragraph") {
        if (first) out.push(...childrenOf(child));
        first = false;
      } else if (isInline(child)) {
        out.push(child);
      }
    }
    inline = out;
  }
  if (!isCheckbox(inline[0])) return inline;
  const [, next, ...rest] = inline;
  if (typeof next !== "string") return inline.slice(1);
  const label = next.trimStart();
  return label === "" ? rest : [label, ...rest];
}

/** Inline nodes between blocks (as `:badge[New]` holds) belong to one paragraph. */
export function mapFlow<T>(
  nodes: readonly Node[],
  block: (node: Node) => T,
  paragraph: (run: Node[]) => T[],
): T[] {
  const out: T[] = [];
  let run: Node[] = [];
  for (const node of nodes) {
    if (isInline(node)) run.push(node);
    else {
      if (run.length) out.push(...paragraph(run));
      run = [];
      out.push(block(node));
    }
  }
  if (run.length) out.push(...paragraph(run));
  return out;
}

/**
 * The children of a block, each run of inline nodes between blocks (as `:badge[New]` holds)
 * read as one paragraph. A run of blank text is no paragraph.
 */
export function blockChildren(children: readonly Node[]): Node[] {
  // A run of blank text is no paragraph.
  return mapFlow<Node>(
    children,
    (node) => node,
    (run) =>
      run.some((node) => typeof node !== "string" || node.trim()) ? [["p", {}, ...run]] : [],
  );
}

/** What an item holds after its text: a code block, a nested list, a second paragraph. */
export function besideText(item: Node): Node[] {
  const children = childrenOf(item);
  const first = children.find((child) => typeOf(child) === "paragraph");
  return children.filter((child) => child !== first && !isInline(child));
}

/** Joins neighbouring texts and trims both ends, so a split entry reads like parsed Markdown. */
export function tidyInline(nodes: readonly Node[]): Node[] {
  const out: Node[] = [];
  for (const node of nodes) {
    const last = out.at(-1);
    if (typeof node === "string" && typeof last === "string") out[out.length - 1] = last + node;
    else out.push(node);
  }
  if (typeof out[0] === "string") out[0] = out[0].trimStart();
  const end = out.at(-1);
  if (typeof end === "string") out[out.length - 1] = end.trimEnd();
  return out.filter((node) => node !== "");
}

/** The same node without the `$` notes a reader adds, for a value that is data and not a position. */
export function withoutNotes(node: Node): Node {
  if (typeof node === "string") return node;
  if (!isElement(node)) {
    const [, { $: _notes, ...attrs }, text] = node;
    return [null, attrs, text];
  }
  const [tag, { $: _notes, ...attrs }, ...children] = node;
  return [tag, attrs, ...children.map(withoutNotes)];
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** The nodes in a value of unknown shape, each of the right shape. One that is not is left out. */
export function soundNodes(value: unknown): Node[] {
  if (!Array.isArray(value)) return [];
  let out: Node[] | undefined;
  for (let i = 0; i < value.length; i++) {
    const raw: unknown = value[i];
    const node = soundNode(raw);
    if (node === undefined || node !== raw) {
      // SAFETY: indices `0..i-1` already passed `soundNode` unchanged.
      out ??= value.slice(0, i) as Node[];
      if (node !== undefined) out.push(node);
    } else {
      out?.push(node);
    }
  }
  // SAFETY: every element was verified by `soundNode` to be a sound `Node`.
  return out ?? (value as Node[]);
}

function soundNode(item: unknown): Node | undefined {
  if (typeof item === "string") return item;
  if (!Array.isArray(item) || !isRecord(item[1])) return undefined;
  const [tag, attrs, ...rest]: unknown[] = item;
  if (tag === null) {
    // SAFETY: the tag is null, the attributes a record and the text a string.
    return rest.length === 1 && typeof rest[0] === "string" ? (item as Comment) : undefined;
  }
  if (typeof tag !== "string") return undefined;
  const children = soundNodes(rest);
  // An element with nothing to drop stays the reader's own array, so what the reader keyed by it,
  // as the block registry does, is still found from the output.
  if (children.length === rest.length && children.every((child, i) => child === rest[i])) {
    // SAFETY: the tag is a string, the attributes a record and the children sound.
    return item as Element;
  }
  // SAFETY: `attrs` passed `isRecord` above.
  return [tag, attrs as Element[1], ...children];
}

// The block of each element a reader made one of, kept here because its props are typed there and
// `attrs` holds them as written, a binding as `:name`.
const blocks = new WeakMap<Element, Block>();

/** Called by a reader: the element is the block `block`. */
export function registerBlock(element: Element, block: Block): void {
  blocks.set(element, block);
}

// Keep the element identities used by blockOf, but give each read its own mutable containers.
export function copyBlock(block: Block): Block {
  const copy = { ...block, props: { ...block.props }, children: block.children.slice() };
  if (block.bound) copy.bound = { ...block.bound };
  if (block.unbound) copy.unbound = { ...block.unbound };
  if (block.unsafe) copy.unsafe = { ...block.unsafe };
  if (block.written) copy.written = block.written.slice();
  return copy;
}

/** The block a reader made of an element. An element it did not read, or one built by hand, has none. */
export function blockOf(element: Node): Block | undefined {
  return isElement(element) ? blocks.get(element) : undefined;
}

/**
 * The block a component element is. One no reader made, built by hand or by `write`, gives its
 * attributes as written: `$` is left out, `:n="2"` is the number and a binding that is not JSON is
 * a path into data the element does not have, so it is `unbound`.
 */
export function componentOf(element: Element): Block {
  const read = blockOf(element);
  if (read) return read;
  const props: Record<string, unknown> = {};
  const unbound: Record<string, string> = {};
  // An alert's `as` is its name, not a prop.
  const attrs = alertOf(element) === undefined ? Object.entries(element[1]) : [];
  for (const [key, value] of attrs) {
    if (key === "$") continue;
    if (!key.startsWith(":") || typeof value !== "string") props[key.replace(/^:/, "")] = value;
    else {
      const literal = tryJson(value);
      if (literal === undefined) unbound[key.slice(1)] = value;
      else props[key.slice(1)] = literal;
    }
  }
  return {
    name: element[0],
    props,
    children: [...childrenOf(element)],
    ...(Object.keys(unbound).length > 0 && { unbound }),
  };
}

/** The text of everything inside, as a highlighter's spans hold the lines of a code block. */
export function deepText(nodes: readonly Node[]): string {
  let out = "";
  for (const node of nodes) {
    if (typeof node === "string") out += node;
    else if (node[0] !== null) out += deepText(childrenOf(node));
  }
  return out;
}

export interface CodeRead {
  lang?: string;
  /** The info string rebuilt as `[file] {1,3-4} rest`, the way it was written. */
  meta?: string;
  filename?: string;
  highlights?: number[];
  value: string;
}

/** Matching a code fragment needs only the language, even for a long highlighted range. */
export function languageOf(pre: Element): string | undefined {
  const { language } = pre[1];
  return typeof language === "string" ? language : undefined;
}

/** The language, file, highlighted lines and text of a `pre`. */
export function codeOf(pre: Element): CodeRead {
  const attrs = pre[1];
  const lang = languageOf(pre);
  const rest = typeof attrs.meta === "string" ? attrs.meta : undefined;
  const given = Array.isArray(attrs.highlights)
    ? attrs.highlights.filter((line) => typeof line === "number")
    : undefined;
  // Comark leaves `{1,3}` in the meta when a `title="…"` comes first, so the lines are read from
  // there and the meta stays as written.
  const spec = rest ? CODE_LINES.exec(rest)?.[1] : undefined;
  const highlights = given ?? (spec ? linesIn(spec) : undefined);
  const written = typeof attrs.filename === "string" ? attrs.filename : undefined;
  // Comark takes the outer brackets of React's `[[1, 4, "x"]]` steps for a file name.
  const filename = written?.startsWith("[")
    ? undefined
    : (written ??
      (rest
        ? (CODE_FILENAME.exec(rest.replace(CODE_STEPS, ""))?.[1] ?? CODE_TITLE.exec(rest)?.[2])
        : undefined));
  // Comark splits the info string into a filename, highlighted lines and the rest.
  const meta = [
    written !== undefined && `[${written}]`,
    given?.length && `{${ranges(given)}}`,
    rest,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    ...(lang !== undefined && { lang }),
    ...(meta && { meta }),
    ...(filename !== undefined && { filename }),
    ...(highlights?.length && { highlights }),
    value: deepText(childrenOf(pre)),
  };
}

// `[1, 3, 4]` back to `1,3-4`.
function ranges(lines: readonly number[]): string {
  const spans: [number, number][] = [];
  for (const line of lines) {
    const last = spans.at(-1);
    if (last && last[1] + 1 === line) last[1] = line;
    else spans.push([line, line]);
  }
  return spans.map(([start, end]) => (start === end ? `${start}` : `${start}-${end}`)).join(",");
}

/** The kind of an alert, as in `> [!NOTE]`: the `as` of a `blockquote`. */
export function alertOf(node: Node): string | undefined {
  return isElement(node) && node[0] === "blockquote" && typeof node[1].as === "string"
    ? node[1].as
    : undefined;
}

// `1,3-4` as `[1, 3, 4]`.
export function linesIn(spec: string): number[] {
  return spec.split(",").flatMap((span) => {
    const [start = Number.NaN, end = start] = span.split("-").map(Number);
    return Number.isInteger(start) && Number.isInteger(end)
      ? Array.from({ length: Math.max(end - start + 1, 0) }, (_, i) => start + i)
      : [];
  });
}

export function rowsOf(node: Node, mode: "parse" | "stringify"): Node[] {
  return childrenOf(node).flatMap((child) => {
    // Rendering follows literal tags through any wrappers. Parsing reads one section level.
    if (mode === "stringify") return child[0] === "tr" ? [child] : rowsOf(child, mode);
    return typeOf(child) === "row"
      ? [child]
      : childrenOf(child).filter((row) => typeOf(row) === "row");
  });
}

// Comark's task item: the checkbox opens the paragraph, and the text keeps its leading space.
export function taskItem(checked: boolean, blocks: Node[], notes?: Element[1]): Element {
  const box: Element = [
    "input",
    {
      class: "task-list-item-checkbox",
      type: "checkbox",
      ":disabled": "true",
      ...(checked && { ":checked": "true" }),
      ...notes,
    },
  ];
  const [first, ...rest] = blocks;
  if (
    first === undefined ||
    !isElement(first) ||
    (notes ? first[0] !== "p" : typeOf(first) !== "paragraph")
  ) {
    return ["li", { class: "task-list-item", ...notes }, ["p", { ...notes }, box], ...blocks];
  }
  const [text, ...inline] = childrenOf(first);
  const label = typeof text === "string" ? [` ${text}`, ...inline] : [" ", ...childrenOf(first)];
  const attrs = notes ? first[1] : {};
  return ["li", { class: "task-list-item", ...notes }, ["p", attrs, box, ...label], ...rest];
}

/** Whether a task item is checked: its checkbox's `:checked`. An item with no checkbox gives `undefined`. */
export function checkedOf(item: Node): boolean | undefined {
  const children = childrenOf(item);
  const inline =
    children[0] !== undefined && typeOf(children[0]) === "paragraph"
      ? childrenOf(children[0])
      : children;
  return isCheckbox(inline[0]) ? inline[0][1][":checked"] === "true" : undefined;
}
