// What the three renderers share: the HTML a node list becomes, as plain data. Each binding turns
// it into its own elements, so the tags, the table layout and the URL rule are written once.
import { alertOf, childrenOf, codeOf, componentOf, typeOf } from "./nodes.ts";
import { rawHtml } from "./stringify.ts";
import type { Attrs, Element, Node, Nodes, RichText } from "./types.ts";

import { own } from "./attrs.ts";

export { own };

export type ComponentProps<T> = {
  [K in keyof T as [NonNullable<T[K]>] extends [RichText] ? never : K]: T[K];
};

interface Tag {
  tag: string;
  attrs: Record<string, unknown>;
  children?: Drawn[];
}

interface Nested {
  block: string;
  props: Record<string, unknown>;
  children: Drawn[];
}

export type Drawn = string | Tag | Nested;

/** A top-level node as drawn, with what the drawing read, which says how long it holds. */
export interface Drawing {
  drawn: Drawn;
  /** Each tuple the drawing read, including flattened list paragraphs. */
  nodes: { node: Exclude<Node, string>; parts: readonly unknown[]; attrs: Attrs; html: unknown }[];
  /** Each block inside, with the name its component is looked up by and a copy of its props. */
  blocks: { element: Element; name: string; props: Record<string, unknown> }[];
}

interface Trace {
  isLive: (value: Exclude<Node, string> | Attrs) => boolean;
  blocks: Drawing["blocks"];
  nodes: Drawing["nodes"];
  /** Whether the drawing can be used again. */
  keep: boolean;
}

// Keyed by the node, so a drawing goes away with it.
const plain = () => false;
const caches = new WeakMap<Trace["isLive"], WeakMap<Element, Drawing>>();

/**
 * Draws each node. An adapter hands back the nodes it finished while the rest streams, and such a
 * node gives the same `Drawing` again, so a renderer can keep what it made of it. `isLive` tells the
 * reactive proxy of a framework, which every render has to read again to be told of its changes.
 */
export function draw(nodes: Nodes, isLive: Trace["isLive"] = plain): Drawing[] {
  // A node that looks plain to one renderer can be reactive to another.
  let drawings = caches.get(isLive);
  if (!drawings) {
    drawings = new WeakMap<Element, Drawing>();
    caches.set(isLive, drawings);
  }
  return drawEach<Drawing>(
    nodes,
    (text) => ({ drawn: text, nodes: [], blocks: [] }),
    (element) => {
      const last = drawings.get(element);
      if (last && holds(last)) return last;
      const trace: Trace = { isLive, nodes: [], blocks: [], keep: true };
      observe(element, trace);
      const drawing = {
        drawn: drawElement(element, trace),
        nodes: trace.nodes,
        blocks: trace.blocks,
      };
      if (trace.keep) drawings.set(element, drawing);
      return drawing;
    },
  );
}

// A streaming read gives a node it kept new props when the data its bindings read has changed.
function holds({ nodes, blocks }: Drawing): boolean {
  for (const { node, parts, attrs, html } of nodes) {
    if (node.length !== parts.length || node[1].$?.html !== html) return false;
    for (let i = 0; i < node.length; i++) if (node[i] !== parts[i]) return false;
    if (!same(node[1], attrs)) return false;
  }
  return blocks.every((block) => {
    const { name, props } = componentOf(block.element);
    return (alertOf(block.element) ?? name) === block.name && same(props, block.props);
  });
}

function same(current: Record<string, unknown>, previous: Record<string, unknown>): boolean {
  let count = 0;
  for (const key in current) {
    if (!Object.hasOwn(current, key)) continue;
    const value = current[key];
    if (!Object.is(value, own(previous, key))) return false;
    if (value === undefined && !Object.hasOwn(previous, key)) return false;
    count++;
  }
  return count === Object.keys(previous).length;
}

function observe(node: Exclude<Node, string>, trace: Trace) {
  if (!trace.keep) return;
  const attrs = node[1];
  if (trace.isLive(node) || trace.isLive(attrs) || (attrs.$ && trace.isLive(attrs.$)))
    trace.keep = false;
  else trace.nodes.push({ node, parts: [...node], attrs: { ...attrs }, html: attrs.$?.html });
}

function drawEach<T>(
  nodes: Nodes,
  text: (value: string) => T,
  element: (node: Element) => T,
  trace?: Trace,
): T[] {
  return nodes.flatMap((node, i) => {
    const prev = nodes[i - 1];
    // The space Markdown puts after a task's checkbox is not shown.
    if (typeof node === "string" && prev && typeof prev !== "string" && prev[0] === "input") {
      return [text(node.trimStart())];
    }
    if (typeof node === "string") return [text(node)];
    if (trace) observe(node, trace);
    // A comment is not shown, unless it is raw HTML that Markdown could not read.
    if (node[0] === null) return node[1].$?.html ? [text(node[2])] : [];
    // `html` is written by whoever wrote the Markdown, an agent included, so it is shown and never run.
    if (typeOf(node) === "html") {
      // rawHtml reads descendants outside this traversal.
      if (trace) trace.keep = false;
      return [text(rawHtml(node))];
    }
    return [element(node)];
  });
}

function drawElement(element: Element, trace: Trace): Drawn {
  const [tag, attrs] = element;

  const rawChildren = childrenOf(element);
  const [first, ...rest] = rawChildren;
  // A tight list item holds its text in a paragraph, which is not shown as one.
  let visible = rawChildren;
  if (
    tag === "li" &&
    first !== undefined &&
    typeof first !== "string" &&
    typeOf(first) === "paragraph"
  ) {
    observe(first, trace);
    visible = [...childrenOf(first), ...rest];
  }
  const children = drawEach<Drawn>(
    visible,
    (text) => text,
    (child) => drawElement(child, trace),
    trace,
  );
  switch (typeOf(element)) {
    case "heading":
      return { tag, attrs: { id: attrs.id }, children };
    case "list":
      return { tag, attrs: tag === "ol" ? { start: attrs.start } : {}, children };
    case "link":
      return { tag: "a", attrs: { href: url(attrs.href), title: attrs.title }, children };
    case "image":
      return { tag: "img", attrs: { src: url(attrs.src), alt: attrs.alt, title: attrs.title } };
    case "break":
    case "rule":
      return { tag, attrs: {} };
    case "cell": {
      const align =
        typeof attrs.style === "string" ? /text-align:\s*(\w+)/.exec(attrs.style)?.[1] : undefined;
      return { tag, attrs: { align }, children };
    }
    case "code": {
      const { lang, value } = codeOf(element);
      return {
        tag: "pre",
        attrs: {},
        children: [
          { tag: "code", attrs: lang ? { class: `language-${lang}` } : {}, children: [value] },
        ],
      };
    }
    case "block": {
      // A task item's checkbox is read-only.
      if (tag === "input") {
        return {
          tag: "input",
          attrs: { type: "checkbox", disabled: true, checked: attrs[":checked"] === "true" },
        };
      }
      const { name: written, props: current } = componentOf(element);
      const props = { ...current };
      const name = alertOf(element) ?? written;
      trace.blocks.push({ element, name, props });
      // An object can change and stay the same object, so its component always gets it again.
      if (Object.values(props).some((value) => Object(value) === value)) trace.keep = false;
      return { block: name, props, children };
    }
    default:
      return { tag, attrs: {}, children };
  }
}

/** The URL, unless it would run script. An attribute whose value is `undefined` is not rendered. */
function url(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  // A browser drops spaces, tabs and newlines before it reads the scheme, so `java\nscript:` runs too.
  return /^javascript:/i.test(value.replace(/[\s\p{Cc}]/gu, "")) ? undefined : value;
}
