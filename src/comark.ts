// `markshape/comark`: the adapter for Comark fences. Comark's tree is compact tuples,
// `[tag, attrs, ...children]`; this maps it to the neutral nodes the core reads.
import { autoCloseMarkdown, createMarkdownParser, createSerializedMarkdownParser } from "comark";
import type { ComarkParseFn, ElementNode, Node as ComarkChild } from "comark";
import { escapeHtml, isHtmlVoidElement } from "comark/utils";
import { defined } from "./attrs.ts";
import { stringify } from "./stringify.ts";
import type { Adapter, Block, Node } from "./types.ts";

export type { Adapter, Block } from "./types.ts";

/** An element of Comark's tree, as a renderer receives it: `[tag, attrs, ...children]`. */
export type ComarkNode = ElementNode;

/** What `comark()` returns. Comark parses asynchronously, so `read` answers with a promise. */
export interface ComarkAdapter extends Adapter {
  read(source: string, options?: { file?: string; partial?: boolean }): Promise<Block[]>;
  /** The block of a component node a renderer already holds, without parsing again. */
  from(node: ComarkNode): Block;
}

// `autoUnwrap` would drop the paragraph around a block's only line, and `headingIds` would add
// an `id` nobody wrote.
const PARSER = { autoUnwrap: false, headingIds: false } as const;

/** Reads every `::name{attrs}` fence of a Comark source as a block, nested ones included. */
export function comark(): ComarkAdapter {
  // Made on the first read, so `from` and `write` build no parser.
  let whole: ComarkParseFn | undefined;
  let streamed: ComarkParseFn | undefined;
  return {
    name: "comark",
    async read(source, options) {
      const { file, partial } = options ?? {};
      // A finished file is read as written. Only a block a model is still writing gets Comark's
      // auto-close, which also ends the half-typed bold or link at its tail.
      whole ??= createMarkdownParser({ ...PARSER, autoClose: false });
      streamed ??= createSerializedMarkdownParser(PARSER);
      const document = partial ? await streamed(source, { streaming: true }) : await whole(source);
      const nodes = flow(document.nodes);
      const blocks: Block[] = [];
      collect(nodes, file, blocks);
      if (partial) {
        // Auto-close appends one closer per open fence, and the open fences are the outermost
        // blocks on the way down to the last node.
        let open = closers(autoCloseMarkdown(source)) - closers(source);
        for (let node = nodes.at(-1); node && open > 0; node = node.children?.at(-1)) {
          const block = blockOf.get(node);
          if (!block) continue;
          block.open = true;
          open--;
        }
      }
      return blocks;
    },
    write(block) {
      return stringify([toNode(block)]);
    },
    from(node) {
      const [read] = element(node, false);
      const block = read && blockOf.get(read);
      if (!block) throw new TypeError(`comark().from() takes a component node, not <${node[0]}>.`);
      return block;
    },
  };
}

function toNode(block: Block): Node {
  return {
    type: "block",
    attrs: { name: block.name, props: block.props },
    children: block.children,
  };
}

// The block of each `block` node, made where the node is: its name and props are typed there
// and are `unknown` once inside `attrs`.
const blockOf = new WeakMap<Node, Block>();

function collect(nodes: Node[], file: string | undefined, blocks: Block[]): void {
  for (const node of nodes) {
    const block = blockOf.get(node);
    if (block) {
      if (file !== undefined) block.file = file;
      blocks.push(block);
    }
    if (node.children) collect(node.children, file, blocks);
  }
}

function isElement(child: ComarkChild): child is ElementNode {
  return typeof child !== "string" && child[0] !== null;
}

function childrenOf([, , ...children]: ElementNode): ComarkChild[] {
  return children;
}

// The fence closers at the end of a source: lines of colons alone, blank lines aside.
function closers(source: string): number {
  let count = 0;
  for (const line of source.trimEnd().split("\n").reverse()) {
    if (/^\s*:{2,}\s*$/.test(line)) count++;
    else if (line.trim() !== "") break;
  }
  return count;
}

const PHRASING = new Set(["strong", "em", "del", "code", "a", "img", "br", "span", "input"]);

function isPhrasing(child: ElementNode): boolean {
  return child[1].$?.html ? !child[1].$.block : PHRASING.has(child[0]);
}

// Children of a block, an item or a quote. Comark's own renderers unwrap a lone paragraph, so a
// node handed to `from` can hold bare text where a parsed one holds a paragraph.
function flow(children: readonly ComarkChild[]): Node[] {
  const nodes: Node[] = [];
  let run: ComarkChild[] = [];
  const flush = (): void => {
    const content = phrasing(run);
    run = [];
    if (content.some((node) => node.type !== "text" || node.value?.trim()))
      nodes.push({ type: "paragraph", children: content });
  };
  for (const child of children) {
    if (!isElement(child) || isPhrasing(child)) {
      run.push(child);
      continue;
    }
    flush();
    nodes.push(...element(child, false));
  }
  flush();
  return nodes;
}

function phrasing(children: readonly ComarkChild[]): Node[] {
  return children.flatMap((child) => {
    if (typeof child === "string") return [{ type: "text", value: child }];
    if (!isElement(child)) return [{ type: "html", value: `<!--${child[2]}-->` }];
    return element(child, true);
  });
}

// A fence named like an HTML tag (`::code`, `::a`) cannot be told from that tag and is read as it.
function element(node: ElementNode, inline: boolean): Node[] {
  const [tag, attrs, ...children] = node;
  if (attrs.$?.html) return [{ type: "html", value: html(node) }];
  switch (tag) {
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return [{ type: "heading", attrs: { depth: Number(tag[1]) }, children: phrasing(children) }];
    case "p":
      return [{ type: "paragraph", children: phrasing(children) }];
    case "ul":
    case "ol":
      return [
        {
          type: "list",
          attrs: { ordered: tag === "ol" },
          children: children.filter(isElement).flatMap((child) => element(child, false)),
        },
      ];
    case "li":
      return [item(children)];
    case "table":
      return [{ type: "table", children: rows(children) }];
    case "pre":
      return [code(node)];
    case "blockquote":
      return [{ type: "quote", children: flow(children) }];
    case "hr":
      return [{ type: "rule" }];
    case "strong":
      return [{ type: "strong", children: phrasing(children) }];
    case "em":
      return [{ type: "emphasis", children: phrasing(children) }];
    case "del":
      return [{ type: "delete", children: phrasing(children) }];
    case "code":
      return [{ type: "inlineCode", value: plain(children) }];
    case "br":
      return [{ type: "break" }];
    case "a":
      return [
        {
          type: "link",
          attrs: defined({ href: attrs.href, title: attrs.title }),
          children: phrasing(children),
        },
      ];
    case "img":
      return [
        {
          type: "image",
          attrs: defined({ src: attrs.src, alt: attrs.alt ?? "", title: attrs.title }),
        },
      ];
    // `[text]{.class}` has no node of its own: its text stays, its attributes go.
    case "span":
      return phrasing(children);
    // A task checkbox is read where its item is.
    case "input":
      return [];
    default: {
      const block: Block = {
        name: tag,
        props: props(attrs),
        children: inline ? phrasing(children) : flow(children),
      };
      const read = toNode(block);
      blockOf.set(read, block);
      sources.set(read, node);
      return [read];
    }
  }
}

function item(children: ComarkChild[]): Node {
  // A task's checkbox is the first node of the item, or of its paragraph.
  const [first, ...below] = children;
  const paragraph = first !== undefined && isElement(first) && first[0] === "p" ? first : undefined;
  const [box, after, ...others] = paragraph ? childrenOf(paragraph) : children;
  if (box === undefined || !isElement(box) || box[0] !== "input") {
    return { type: "item", children: flow(children) };
  }
  // The space between the box and the text is not part of the text.
  const label = typeof after === "string" ? after.trimStart() : after;
  const content = label === undefined ? others : [label, ...others];
  const wrapped: ElementNode = ["p", {}, ...content];
  return {
    type: "item",
    attrs: { checked: box[1][":checked"] === "true" },
    children: flow(paragraph ? [wrapped, ...below] : content),
  };
}

function rows(children: ComarkChild[]): Node[] {
  return children.flatMap((child): Node[] => {
    if (!isElement(child)) return [];
    const [tag, attrs, ...inner] = child;
    if (tag === "thead" || tag === "tbody") return rows(inner);
    if (tag === "tr") return [{ type: "row", children: rows(inner) }];
    const align = /text-align:\s*(left|right|center)/.exec(
      typeof attrs.style === "string" ? attrs.style : "",
    )?.[1];
    return [{ type: "cell", ...(align && { attrs: { align } }), children: phrasing(inner) }];
  });
}

function code(node: ElementNode): Node {
  const [, attrs, inner] = node;
  // A highlighter such as Shiki replaces the text with one `span.line` per line, each holding its
  // tokens and its own line break, so the source is the text of everything inside.
  const value = inner !== undefined && isElement(inner) ? deepText(childrenOf(inner)) : "";
  // Comark splits the info string into a filename, highlighted lines and the rest; `meta` is
  // the string as it was written.
  const meta = [
    typeof attrs.filename === "string" && `[${attrs.filename}]`,
    Array.isArray(attrs.highlights) && `{${ranges(attrs.highlights)}}`,
    attrs.meta,
  ].filter(Boolean);
  const read: Node = {
    type: "code",
    value,
    attrs: defined({ lang: attrs.language, meta: meta.join(" ") || undefined }),
  };
  sources.set(read, node);
  return read;
}

// A neutral node has no token spans, so the element a `code` or `block` node was read from stays
// reachable: that is where a renderer finds Shiki's lines and the theme's `class` and `style`.
const sources = new WeakMap<Node, ElementNode>();

/** The Comark element a `code` or `block` node was read from, with its highlighted lines if it has them. */
export function sourceOf(node: Node): ComarkNode | undefined {
  return sources.get(node);
}

function deepText(children: readonly ComarkChild[]): string {
  let out = "";
  for (const child of children) {
    if (typeof child === "string") out += child;
    else if (isElement(child)) out += deepText(childrenOf(child));
  }
  return out;
}

// Code holds text alone.
function plain(children: readonly ComarkChild[]): string {
  return children.filter((child) => typeof child === "string").join("");
}

// `[1, 3, 4]` back to `1,3-4`.
function ranges(lines: readonly unknown[]): string {
  const spans: [start: number, end: number][] = [];
  for (const line of lines) {
    if (typeof line !== "number") continue;
    const last = spans.at(-1);
    if (last && last[1] + 1 === line) last[1] = line;
    else spans.push([line, line]);
  }
  return spans.map(([start, end]) => (start === end ? `${start}` : `${start}-${end}`)).join(",");
}

function props(attrs: ElementNode[1]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "$") continue;
    if (key.startsWith(":")) out[key.slice(1)] = typeof value === "string" ? binding(value) : value;
    else out[key] = value;
  }
  return out;
}

// `:count="3"` is the number and a bare `featured` arrives as `:featured="true"`.
function binding(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    // Not JSON: the binding names a value in the page's data, such as `frontmatter.title`.
    return value;
  }
}

// Raw HTML is one `html` node, so the element Comark parsed is written back as its source.
function html(node: ElementNode): string {
  const [tag, attrs, ...children] = node;
  let open = `<${tag}`;
  for (const [key, value] of Object.entries(attrs)) {
    if (key !== "$")
      open += value === true || value === "" ? ` ${key}` : ` ${key}="${escapeHtml(String(value))}"`;
  }
  if (isHtmlVoidElement(tag)) return `${open}>`;
  const inner = children.map((child) => {
    if (typeof child === "string") return child;
    if (!isElement(child)) return `<!--${child[2]}-->`;
    return child[1].$?.html ? html(child) : stringify(element(child, true));
  });
  return `${open}>${inner.join("")}</${tag}>`;
}
