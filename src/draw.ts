// What the three renderers share: the HTML a node list becomes, as plain data. Each binding turns
// it into its own elements, so the tags, the table layout and the URL rule are written once.
import { alertOf, childrenOf, codeOf, componentOf, typeOf } from "./nodes.ts";
import { rawHtml } from "./stringify.ts";
import type { Element, Node, Nodes } from "./types.ts";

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

export function draw(nodes: Nodes): Drawn[] {
  return nodes.flatMap((node, i) => {
    // The space Markdown puts after a task's checkbox is not shown.
    const drawn = drawNode(node);
    return typeof node === "string" && isCheckbox(nodes[i - 1]) ? [node.trimStart()] : drawn;
  });
}

function isCheckbox(node: Node | undefined): boolean {
  return node !== undefined && typeof node !== "string" && node[0] === "input";
}

function drawNode(node: Node): Drawn[] {
  // A comment is not shown, unless it is raw HTML that Markdown could not read.
  if (typeof node !== "string" && node[0] === null) return node[1].$?.html ? [node[2]] : [];
  switch (typeOf(node)) {
    case "text":
      // SAFETY: `typeOf` reads a string as text.
      return [node as string];
    // `html` is written by whoever wrote the Markdown, an agent included, so it is shown and never run.
    case "html":
      return [rawHtml(node)];
    default:
      // SAFETY: a string and a comment are handled above.
      return [drawElement(node as Element)];
  }
}

function drawElement(element: Element): Drawn {
  const [tag, attrs] = element;
  const children = draw(tag === "li" ? unwrapFirst(childrenOf(element)) : childrenOf(element));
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
    case "cell":
      return { tag, attrs: { align: alignOf(attrs.style) }, children };
    case "code": {
      const { lang, value } = codeOf(element);
      const code = lang === undefined ? {} : { class: `language-${lang}` };
      return { tag: "pre", attrs: {}, children: [{ tag: "code", attrs: code, children: [value] }] };
    }
    case "block":
      return drawBlock(element, children);
    default:
      return { tag, attrs: {}, children };
  }
}

// A tight list item holds its text in a paragraph, which is not shown as one.
function unwrapFirst(children: readonly Node[]): Node[] {
  const [first, ...rest] = children;
  return first !== undefined && typeOf(first) === "paragraph"
    ? [...childrenOf(first), ...rest]
    : [...children];
}

function drawBlock(element: Element, children: Drawn[]): Drawn {
  // A task item's checkbox is read-only.
  if (element[0] === "input") {
    return {
      tag: "input",
      attrs: { type: "checkbox", disabled: true, checked: element[1][":checked"] === "true" },
    };
  }
  const { name, props } = componentOf(element);
  return { block: alertOf(element) ?? name, props, children };
}

function alignOf(style: unknown): string | undefined {
  return typeof style === "string" ? /text-align:\s*(\w+)/.exec(style)?.[1] : undefined;
}

/** The component registered for a block. A block named `constructor` must not get the one every object has. */
export function own<C>(components: Record<string, C>, block: string): C | undefined {
  return Object.hasOwn(components, block) ? components[block] : undefined;
}

/** The URL, unless it would run script. An attribute whose value is `undefined` is not rendered. */
function url(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  // A browser drops spaces, tabs and newlines before it reads the scheme, so `java\nscript:` runs too.
  return /^javascript:/i.test(value.replace(/[\s\p{Cc}]/gu, "")) ? undefined : value;
}
