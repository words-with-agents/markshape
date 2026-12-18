// What the three renderers share: the HTML a node list becomes, as plain data. Each binding turns
// it into its own elements, so the tags, the table layout and the URL rule are written once.
import type { Node, Nodes } from "./types.ts";

/** An HTML element. A void element such as `br` has no `children`. */
interface Tag {
  tag: string;
  attrs: Record<string, unknown>;
  children?: Drawn[];
}

/** A block inside the nodes, drawn by the component registered under its name. */
interface Nested {
  block: string;
  props: Record<string, unknown>;
  children: Drawn[];
}

export type Drawn = string | Tag | Nested;

/** `cell` is `th` inside the first row of a table, which Markdown makes the header. */
export function draw(nodes: Nodes, cell: "td" | "th" = "td"): Drawn[] {
  return nodes.map((node) => drawNode(node, cell));
}

function drawNode(node: Node, cell: "td" | "th"): Drawn {
  const attrs = node.attrs ?? {};
  const value = node.value ?? "";
  const children = draw(node.children ?? [], cell);
  const plain = (tag: string): Tag => ({ tag, attrs: {}, children });
  switch (node.type) {
    // `html` is written by whoever wrote the Markdown, an agent included, so it is shown and never run.
    case "text":
    case "html":
      return value;
    case "strong":
      return plain("strong");
    case "emphasis":
      return plain("em");
    case "delete":
      return plain("del");
    case "inlineCode":
      return { tag: "code", attrs: {}, children: [value] };
    case "link":
      return { tag: "a", attrs: { href: url(attrs.href), title: attrs.title }, children };
    case "image":
      return { tag: "img", attrs: { src: url(attrs.src), alt: attrs.alt, title: attrs.title } };
    case "break":
      return { tag: "br", attrs: {} };
    case "paragraph":
      return plain("p");
    case "heading":
      return plain(`h${String(attrs.depth)}`);
    case "list":
      return plain(attrs.ordered ? "ol" : "ul");
    case "item":
      return typeof attrs.checked === "boolean"
        ? { tag: "li", attrs: {}, children: [checkbox(attrs.checked), ...children] }
        : plain("li");
    case "table": {
      const rows = node.children ?? [];
      return {
        tag: "table",
        attrs: {},
        children: [
          { tag: "thead", attrs: {}, children: draw(rows.slice(0, 1), "th") },
          { tag: "tbody", attrs: {}, children: draw(rows.slice(1)) },
        ],
      };
    }
    case "row":
      return plain("tr");
    case "cell":
      return { tag: cell, attrs: { align: attrs.align }, children };
    case "code": {
      const code = typeof attrs.lang === "string" ? { class: `language-${attrs.lang}` } : {};
      return { tag: "pre", attrs: {}, children: [{ tag: "code", attrs: code, children: [value] }] };
    }
    case "quote":
      return plain("blockquote");
    case "rule":
      return { tag: "hr", attrs: {} };
    case "block": {
      // SAFETY: an adapter puts `{ name, props }` on every block node (the node model in SPEC.md).
      const { name, props } = attrs as { name: string; props: Record<string, unknown> };
      return { block: name, props, children };
    }
  }
}

/** The component registered for a block. A block named `constructor` must not get the one every object has. */
export function own<C>(components: Record<string, C>, block: string): C | undefined {
  return Object.hasOwn(components, block) ? components[block] : undefined;
}

function checkbox(checked: boolean): Tag {
  return { tag: "input", attrs: { type: "checkbox", disabled: true, checked } };
}

/** The URL, unless it would run script. An attribute whose value is `undefined` is not rendered. */
function url(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  // A browser drops spaces, tabs and newlines before it reads the scheme, so `java\nscript:` runs too.
  return /^javascript:/i.test(value.replace(/[\s\p{Cc}]/gu, "")) ? undefined : value;
}
