// `markshape/markdown`: the adapter for plain Markdown files. A file is one block.
import type { Definition, Image, ImageReference, Nodes as MdastNodes, Parent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { parse, stringify as stringifyYaml } from "yaml";
import { defined, isRecord } from "./attrs.ts";
import { childrenOf, withoutNotes } from "./nodes.ts";
import { richProps, type BlockSchema } from "./model.ts";
import { stringifyPlain } from "./stringify.ts";
import type { Adapter, Block, Element, Node } from "./types.ts";

export { typeOf } from "./nodes.ts";
export type { Adapter, Block } from "./types.ts";

export interface MarkdownOptions {
  /** The name every block gets: a plain file has no place to write one. */
  name: string;
}

/** What `markdown()` returns: an `Adapter` whose `read` answers at once. */
export interface MarkdownAdapter extends Adapter {
  read(
    source: string,
    options?: {
      file?: string;
      partial?: boolean;
      blocks?: readonly BlockSchema[];
      whole?: BlockSchema;
    },
  ): Block[];
}

const FRONT_MATTER = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

// mdast-util-gfm also links URLs it finds in text nodes after parsing, escaped ones included.
// The syntax extension already links the bare ones, and `stringify` relies on the escape.
const mdastExtensions = gfmFromMarkdown().map((extension) => ({ ...extension, transforms: [] }));

// Comark's parser links no `www.` text and strikes `~~x~~` only, so the syntax extensions leave out
// the first and the single-tilde form. `http://`, `ftp://` and email addresses stay linked, as there.
function gfmLikeComark(): ReturnType<typeof gfm> {
  const extension = gfm({ singleTilde: false });
  const text = extension.text ?? {};
  for (const code of [87, 119]) {
    const constructs = [text[code]].flat().filter((construct) => construct?.name !== "wwwAutolink");
    text[code] = constructs;
  }
  return extension;
}

const parseMdast = (source: string) =>
  fromMarkdown(source, { extensions: [gfmLikeComark()], mdastExtensions });

/** Reads a Markdown file as one block, with its front matter as props. */
export function markdown(options: MarkdownOptions): MarkdownAdapter {
  const { name: given } = options;
  return {
    name: "markdown",
    read(source, options) {
      const file = options?.file;
      // A whole-file schema names the block it reads.
      const page = options?.whole;
      const name = page?.name ?? given;
      const schemas = page ? [page, ...(options?.blocks ?? [])] : options?.blocks;
      const frontMatter = FRONT_MATTER.exec(source);
      const body = frontMatter ? source.slice(frontMatter[0].length) : source;
      // Lines count from the top of the file, front matter included.
      const offset = frontMatter ? frontMatter[0].split("\n").length - 1 : 0;
      const children = fromMdast(parseMdast(body), { offset, source: body });
      const origin = file === undefined ? {} : { file };

      const yaml: unknown = frontMatter?.[1] ? parse(frontMatter[1]) : undefined;
      // Front matter that is a list or one value names no prop.
      const props = isRecord(yaml) ? yaml : {};
      for (const key of richProps(schemas, name)) {
        const value = props[key];
        if (typeof value !== "string") continue;
        const [first, ...rest] = fromMdast(parseMdast(value), { source: value });
        // One line of Markdown is one paragraph. Anything else stays the text it was written as.
        if (typeof first !== "string" && first?.[0] === "p" && rest.length === 0)
          props[key] = childrenOf(first).map(withoutNotes);
      }
      return [{ name, props, children, ...origin, line: 1 }];
    },
    write(block) {
      const body = `${stringifyPlain(block.children)}\n`;
      if (Object.keys(block.props).length === 0) return body;
      return `---\n${stringifyYaml(block.props)}---\n\n${body}`;
    },
  };
}

// Text after the marker on its own line is the first line of the alert, as in Comark.
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\n?/i;
const HEADING_ID = /(?:^|\s+)\{#([^\s{}]+)\}$/;

interface Context {
  defs: Map<string, Definition>;
  offset: number;
  source: string | undefined;
}

/**
 * Reads mdast as Comark's tree, so the same Markdown gives the same nodes through `comark()` and
 * `markdown()`. `source` is the text the tree was parsed from: Comark keeps an image's alt as written,
 * marks included, and mdast keeps only its plain text. Every element carries `$.start`, its line plus `offset`; a text is a bare string.
 */
export function fromMdast(tree: Parent, options?: { offset?: number; source?: string }): Node[] {
  const defs = new Map<string, Definition>();
  const collect = (parent: Parent): void => {
    for (const child of parent.children) {
      // The first definition of a label wins, as in CommonMark.
      if (child.type === "definition" && !defs.has(child.identifier))
        defs.set(child.identifier, child);
      if ("children" in child) collect(child);
    }
  };
  collect(tree);
  return convert(tree, { defs, offset: options?.offset ?? 0, source: options?.source });
}

function convert(parent: Parent, context: Context): Node[] {
  return parent.children.flatMap((child) => convertOne(child, context));
}

function convertOne(node: MdastNodes, context: Context): Node[] {
  const start = (node.position?.start.line ?? 1) + context.offset;
  const element = (tag: string, attrs: Record<string, unknown>, ...children: Node[]): Element => [
    tag,
    { ...attrs, $: { start } },
    ...children,
  ];
  const children = (): Node[] => ("children" in node ? convert(node, context) : []);
  switch (node.type) {
    case "heading": {
      const inline = children();
      const last = inline.at(-1);
      // The ` {#id}` that VitePress and others end a heading with is its anchor, not its text.
      const anchor = typeof last === "string" ? HEADING_ID.exec(last) : null;
      if (typeof last !== "string" || !anchor) return [element(`h${node.depth}`, {}, ...inline)];
      const text = last.slice(0, anchor.index);
      return [
        element(
          `h${node.depth}`,
          { id: anchor[1] },
          ...inline.slice(0, -1),
          ...(text ? [text] : []),
        ),
      ];
    }
    case "paragraph":
      return [element("p", {}, ...children())];
    case "list": {
      const tasks = node.children.some((item) => typeof item.checked === "boolean");
      return [
        element(
          node.ordered ? "ol" : "ul",
          {
            ...(node.ordered &&
              node.start !== 1 &&
              node.start != null && { start: String(node.start) }),
            ...(tasks && { class: "contains-task-list" }),
          },
          ...children(),
        ),
      ];
    }
    case "listItem": {
      const blocks = children();
      if (typeof node.checked !== "boolean") return [element("li", {}, ...blocks)];
      const box = element("input", {
        class: "task-list-item-checkbox",
        type: "checkbox",
        ":disabled": "true",
        ...(node.checked && { ":checked": "true" }),
      });
      // The checkbox opens the first paragraph, and the text after it keeps its space.
      const [first, ...rest] = blocks;
      if (typeof first === "string" || first?.[0] !== "p") {
        return [element("li", { class: "task-list-item" }, element("p", {}, box), ...blocks)];
      }
      const [text, ...inline] = childrenOf(first);
      const label =
        typeof text === "string" ? [` ${text}`, ...inline] : [" ", ...childrenOf(first)];
      return [element("li", { class: "task-list-item" }, ["p", first[1], box, ...label], ...rest)];
    }
    case "table": {
      const [head, ...body] = node.children.map((row, index) => {
        const cells = row.children.map((cell, column) => {
          const align = node.align?.[column];
          return [
            index === 0 ? "th" : "td",
            {
              ...(align && { style: `text-align:${align}` }),
              $: { start: (cell.position?.start.line ?? 1) + context.offset },
            },
            ...convert(cell, context),
          ] satisfies Element;
        });
        return [
          "tr",
          { $: { start: (row.position?.start.line ?? 1) + context.offset } },
          ...cells,
        ] satisfies Element;
      });
      return [
        element(
          "table",
          {},
          ...(head ? [element("thead", {}, head)] : []),
          ...(body.length > 0 ? [element("tbody", {}, ...body)] : []),
        ),
      ];
    }
    case "code": {
      // mdast splits the info string at the first space; Comark also ends the language at a `{`.
      const [, lang, brace = ""] = /^([^{]*)(\{.*)?$/s.exec(node.lang ?? "") ?? [];
      const meta = [brace, node.meta].filter(Boolean).join(" ");
      return [
        element(
          "pre",
          codeAttrs(lang, meta),
          element("code", lang ? { class: `language-${lang}` } : {}, node.value),
        ),
      ];
    }
    case "blockquote": {
      // `> [!NOTE]` opens a GitHub alert: the quote is named by its kind, without the marker line.
      const blocks = children();
      const [paragraph, ...rest] = blocks;
      const [first, ...lead] = paragraph === undefined ? [] : childrenOf(paragraph);
      const kind = typeof first === "string" ? ALERT.exec(first) : null;
      if (
        paragraph === undefined ||
        typeof paragraph === "string" ||
        typeof first !== "string" ||
        !kind
      ) {
        return [element("blockquote", {}, ...blocks)];
      }
      const value = first.slice(kind[0].length);
      const head: Node[] =
        value || lead.length > 0 ? [["p", paragraph[1], ...(value ? [value] : []), ...lead]] : [];
      return [element("blockquote", { as: kind[1]?.toLowerCase() }, ...head, ...rest)];
    }
    case "thematicBreak":
      return [element("hr", {})];
    case "html":
      return [[null, { $: { html: 1, start } }, node.value]];
    case "text":
      return [node.value];
    case "strong":
      return [element("strong", {}, ...children())];
    case "emphasis":
      return [element("em", {}, ...children())];
    case "delete":
      return [element("del", {}, ...children())];
    case "inlineCode":
      return [element("code", {}, node.value)];
    case "break":
      return [element("br", {})];
    case "link":
      return [element("a", defined({ href: node.url, title: node.title }), ...children())];
    case "image":
      return [
        element("img", defined({ src: node.url, alt: altOf(node, context), title: node.title })),
      ];
    case "linkReference": {
      const target = context.defs.get(node.identifier);
      return [element("a", defined({ href: target?.url, title: target?.title }), ...children())];
    }
    case "imageReference": {
      const target = context.defs.get(node.identifier);
      return [
        element(
          "img",
          defined({ src: target?.url, alt: altOf(node, context), title: target?.title }),
        ),
      ];
    }
    // Comark reads no footnotes, so a note stays in the text as it was written.
    case "footnoteReference":
      return [`[^${node.label ?? node.identifier}]`];
    case "footnoteDefinition": {
      const [first, ...rest] = children();
      const lead = `[^${node.label ?? node.identifier}]: `;
      return [element("p", {}, lead, ...(first === undefined ? [] : childrenOf(first))), ...rest];
    }
    // A definition is folded into the links that use it.
    default:
      return [];
  }
}

/** An image's alt as written between its brackets: Comark keeps the marks mdast drops. */
function altOf(node: Image | ImageReference, context: Context): string {
  const { source } = context;
  const from = node.position?.start.offset;
  if (source === undefined || from === undefined) return node.alt ?? "";
  let depth = 0;
  for (let at = from + 2; at < source.length; at++) {
    const char = source[at];
    if (char === "\\") at++;
    else if (char === "[") depth++;
    else if (char === "]" && depth-- === 0) return source.slice(from + 2, at);
  }
  return node.alt ?? "";
}

/** The `pre` attributes Comark gives an info string: `ts [file.ts] {1-2} rest`. */
function codeAttrs(lang: string | null | undefined, meta: string | null | undefined) {
  const attrs: Record<string, unknown> = {};
  if (lang) attrs.language = lang;
  let rest = (meta ?? "").trim();
  for (;;) {
    const lines = /^\{([\d,\s-]+)\}/.exec(rest);
    const file = /^\[([^[\]]*)\]/.exec(rest);
    if (lines) attrs.highlights = lineNumbers(lines[1] ?? "");
    else if (file) attrs.filename = file[1];
    else break;
    rest = rest.slice((lines ?? file)![0].length).trim();
  }
  if (rest) attrs.meta = rest;
  return attrs;
}

// `1,3-4` as `[1, 3, 4]`.
function lineNumbers(spans: string): number[] {
  return spans.split(",").flatMap((span) => {
    const [start = Number.NaN, end = start] = span.split("-").map(Number);
    if (!Number.isInteger(start) || !Number.isInteger(end)) return [];
    return Array.from({ length: Math.max(end - start + 1, 0) }, (_, index) => start + index);
  });
}
