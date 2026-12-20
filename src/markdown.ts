// `markshape/markdown`: the adapter for plain Markdown files. A file is one block.
import type { Definition, Nodes as MdastNodes, Parent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { parse, stringify as stringifyYaml } from "yaml";
import { defined, isRecord, own } from "./attrs.ts";
import { richProps, type BlockSchema } from "./model.ts";
import { childrenOf, lineNumbers, taskItem, withoutNotes } from "./nodes.ts";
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
// Text after the marker on its own line is the first line of the alert, as in Comark.
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\r?\n?/i;
const HEADING_ID = /(?:^|\s+)\{#([^\s{}]+)\}$/;
const SIMPLE_TAGS = {
  paragraph: "p",
  strong: "strong",
  emphasis: "em",
  delete: "del",
  thematicBreak: "hr",
  break: "br",
} satisfies Record<string, string>;

// mdast-util-gfm also links URLs it finds in text nodes after parsing, escaped ones included.
// The syntax extension already links the bare ones, and `stringify` relies on the escape.
const mdastExtensions = gfmFromMarkdown().map((extension) => ({ ...extension, transforms: [] }));

// Comark's parser links no `www.` text and strikes `~~x~~` only, so the syntax extensions leave out
// the first and the single-tilde form. `http://`, `ftp://` and email addresses stay linked, as there.
function gfmLikeComark(): ReturnType<typeof gfm> {
  const extension = gfm({ singleTilde: false });
  const text = extension.text ?? {};
  for (const code of [87, 119]) {
    text[code] = [text[code] ?? []].flat().filter((construct) => construct.name !== "wwwAutolink");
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
      const { file, whole: page } = options ?? {};
      // A whole-file schema names the block it reads.
      const name = page?.name ?? given;
      const schemas = page ? [page, ...(options?.blocks ?? [])] : options?.blocks;
      const frontMatter = FRONT_MATTER.exec(source);
      const body = frontMatter ? source.slice(frontMatter[0].length) : source;
      // Lines count from the top of the file, front matter included.
      const offset = frontMatter ? frontMatter[0].split("\n").length - 1 : 0;
      const children = fromMdast(parseMdast(body), { offset });
      const yaml: unknown = frontMatter?.[1] ? parse(frontMatter[1]) : undefined;
      // Front matter that is a list or one value names no prop.
      const props = isRecord(yaml) ? yaml : {};
      for (const key of richProps(schemas, name)) {
        const value = props[key];
        if (typeof value !== "string") continue;
        const [first, ...rest] = fromMdast(parseMdast(value));
        // One line of Markdown is one paragraph. Anything else stays the text it was written as.
        if (typeof first !== "string" && first?.[0] === "p" && rest.length === 0) {
          props[key] = childrenOf(first).map(withoutNotes);
        }
      }
      return [{ name, props, children, ...(file !== undefined && { file }), line: 1 }];
    },
    write(block) {
      const body = `${stringifyPlain(block.children)}\n`;
      return Object.keys(block.props).length === 0
        ? body
        : `---\n${stringifyYaml(block.props)}---\n\n${body}`;
    },
  };
}

interface Context {
  defs: Map<string, Definition>;
  offset: number;
}

/**
 * Reads mdast as Comark's tree, so the same Markdown gives the same nodes through `comark()` and
 * `markdown()`. Every element carries `$.start`, its line plus `offset`; a text is a bare string.
 */
export function fromMdast(tree: Parent, options?: { offset?: number }): Node[] {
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
  return convert(tree, { defs, offset: options?.offset ?? 0 });
}

function convert(parent: Parent, context: Context): Node[] {
  return parent.children.flatMap((child) => convertOne(child, context));
}

function convertOne(node: MdastNodes, context: Context): Node[] {
  const start = (node.position?.start.line ?? 1) + context.offset;
  const note = { $: { start } };
  const el = (tag: string, attrs: Record<string, unknown>, ...kids: Node[]): Element => [
    tag,
    { ...attrs, ...note },
    ...kids,
  ];
  const kids = (): Node[] => ("children" in node ? convert(node, context) : []);
  const simple = own(SIMPLE_TAGS, node.type);
  if (simple) return [el(simple, {}, ...kids())];
  switch (node.type) {
    case "heading": {
      const inline = kids();
      const last = inline.at(-1);
      // The ` {#id}` that VitePress and others end a heading with is its anchor, not its text.
      const anchor = typeof last === "string" ? HEADING_ID.exec(last) : null;
      if (typeof last !== "string" || !anchor) return [el(`h${node.depth}`, {}, ...inline)];
      const text = last.slice(0, anchor.index);
      return [
        el(`h${node.depth}`, { id: anchor[1] }, ...inline.slice(0, -1), ...(text ? [text] : [])),
      ];
    }
    case "list": {
      const tasks = node.children.some((item) => typeof item.checked === "boolean");
      return [
        el(
          node.ordered ? "ol" : "ul",
          {
            ...(node.ordered &&
              node.start != null &&
              node.start !== 1 && { start: String(node.start) }),
            ...(tasks && { class: "contains-task-list" }),
          },
          ...kids(),
        ),
      ];
    }
    case "listItem":
      return [
        typeof node.checked === "boolean"
          ? taskItem(node.checked, kids(), note)
          : el("li", {}, ...kids()),
      ];
    case "table": {
      const [head, ...body] = node.children.map(
        (row, index) =>
          [
            "tr",
            { $: { start: (row.position?.start.line ?? 1) + context.offset } },
            ...row.children.map((cell, column): Element => {
              const align = node.align?.[column];
              return [
                index === 0 ? "th" : "td",
                {
                  ...(align && { style: `text-align:${align}` }),
                  $: { start: (cell.position?.start.line ?? 1) + context.offset },
                },
                ...convert(cell, context),
              ];
            }),
          ] satisfies Element,
      );
      return [
        el(
          "table",
          {},
          ...(head ? [el("thead", {}, head)] : []),
          ...(body.length > 0 ? [el("tbody", {}, ...body)] : []),
        ),
      ];
    }
    case "code": {
      // mdast splits the info string at the first space; Comark also ends the language at a `{`.
      const [, lang, brace = ""] = /^([^{]*)(\{.*)?$/s.exec(node.lang ?? "") ?? [];
      const meta = [brace, node.meta].filter(Boolean).join(" ");
      return [
        el(
          "pre",
          codeAttrs(lang, meta),
          el("code", lang ? { class: `language-${lang}` } : {}, node.value),
        ),
      ];
    }
    case "blockquote": {
      // `> [!NOTE]` opens a GitHub alert: the quote is named by its kind, without the marker line.
      const blocks = kids();
      const [paragraph, ...rest] = blocks;
      const [first, ...lead] = paragraph === undefined ? [] : childrenOf(paragraph);
      const kind = typeof first === "string" ? ALERT.exec(first) : null;
      if (
        !paragraph ||
        typeof paragraph === "string" ||
        paragraph[0] !== "p" ||
        typeof first !== "string" ||
        !kind
      ) {
        return [el("blockquote", {}, ...blocks)];
      }
      const value = first.slice(kind[0].length);
      const head: Node[] =
        value || lead.length > 0 ? [["p", paragraph[1], ...(value ? [value] : []), ...lead]] : [];
      return [el("blockquote", { as: kind[1]?.toLowerCase() }, ...head, ...rest)];
    }
    case "html":
      return [[null, { $: { html: 1, start } }, node.value]];
    case "text":
      return [node.value];
    case "inlineCode":
      return [el("code", {}, node.value)];
    case "link":
    case "linkReference": {
      const target = node.type === "link" ? node : context.defs.get(node.identifier);
      return [el("a", defined({ href: target?.url, title: target?.title }), ...kids())];
    }
    case "image":
    case "imageReference": {
      const target = node.type === "image" ? node : context.defs.get(node.identifier);
      return [el("img", defined({ src: target?.url, alt: node.alt ?? "", title: target?.title }))];
    }
    // Comark reads no footnotes, so a note stays in the text as it was written.
    case "footnoteReference":
      return [`[^${node.label ?? node.identifier}]`];
    case "footnoteDefinition": {
      const [first, ...rest] = kids();
      return [
        el("p", {}, `[^${node.label ?? node.identifier}]: `, ...(first ? childrenOf(first) : [])),
        ...rest,
      ];
    }
    // A definition is folded into the links that use it.
    default:
      return [];
  }
}

/** The `pre` attributes Comark gives an info string: `ts [file.ts] {1-2} rest`. */
function codeAttrs(lang: string | null | undefined, meta: string | null | undefined) {
  const attrs: Record<string, unknown> = lang ? { language: lang } : {};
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
