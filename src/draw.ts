// What the three renderers share: the HTML a node list becomes, as plain data. Each binding turns
// it into its own elements, so the tags, the table layout and the URL rule are written once.
import { alertOf, childrenOf, codeOf, componentOf, typeOf } from "./nodes.ts";
import { rawHtml } from "./stringify.ts";
import type { Element, Nodes, RichText } from "./types.ts";

export { own } from "./attrs.ts";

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

export function draw(nodes: Nodes): Drawn[] {
  return nodes.flatMap((node, i) => {
    const prev = nodes[i - 1];
    // The space Markdown puts after a task's checkbox is not shown.
    if (typeof node === "string" && prev && typeof prev !== "string" && prev[0] === "input") {
      return [node.trimStart()];
    }
    if (typeof node === "string") return [node];
    // A comment is not shown, unless it is raw HTML that Markdown could not read.
    if (node[0] === null) return node[1].$?.html ? [node[2]] : [];
    // `html` is written by whoever wrote the Markdown, an agent included, so it is shown and never run.
    if (typeOf(node) === "html") return [rawHtml(node)];
    return [drawElement(node)];
  });
}

function drawElement(element: Element): Drawn {
  const [tag, attrs] = element;
  const rawChildren = childrenOf(element);
  const [first, ...rest] = rawChildren;
  // A tight list item holds its text in a paragraph, which is not shown as one.
  const children = draw(
    tag === "li" && first !== undefined && typeOf(first) === "paragraph"
      ? [...childrenOf(first), ...rest]
      : rawChildren,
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
      const { name, props } = componentOf(element);
      return { block: alertOf(element) ?? name, props, children };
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
