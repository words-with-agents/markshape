// `markshape/markdown`: the adapter for plain Markdown files. A file is one block, or one block
// per `##` section.
import type { Definition, Nodes as MdastNodes, Parent, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { parse, stringify as stringifyYaml } from "yaml";
import { defined, isRecord } from "./attrs.ts";
import { richProps, type BlockSchema } from "./model.ts";
import { withoutLines } from "./nodes.ts";
import { stringifyPlain } from "./stringify.ts";
import type { Adapter, Block, Node } from "./types.ts";

export type { Adapter, Block } from "./types.ts";

export interface MarkdownOptions {
  /** The name every block gets: a plain file has no place to write one. */
  name: string;
  /** `"h2"` reads each `##` section as one block. Without it the file is one block. */
  split?: "h2";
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

/** Reads a Markdown file as one block, with its front matter as props, or as one block per `##` section. */
export function markdown(options: MarkdownOptions): MarkdownAdapter {
  const { name: given, split } = options;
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
      const root = fromMarkdown(body, { extensions: [gfm()], mdastExtensions });
      const children = convert(root, definitions(root), offset);
      const origin = file === undefined ? {} : { file };

      if (split) {
        const blocks: Block[] = [];
        for (const node of children) {
          if (node.type === "heading" && node.attrs?.depth === 2) {
            blocks.push({ name, props: {}, children: [], ...origin, line: node.line });
          }
          // Text before the first `##` belongs to no section.
          blocks.at(-1)?.children.push(node);
        }
        return blocks;
      }
      const yaml: unknown = frontMatter?.[1] ? parse(frontMatter[1]) : undefined;
      // Front matter that is a list or one value names no prop.
      const props = isRecord(yaml) ? yaml : {};
      for (const key of richProps(schemas, name)) {
        const value = props[key];
        if (typeof value !== "string") continue;
        const line = fromMarkdown(value, { extensions: [gfm()], mdastExtensions });
        const [first, ...rest] = convert(line, definitions(line), 0);
        // One line of Markdown is one paragraph. Anything else stays the text it was written as.
        if (first?.type === "paragraph" && rest.length === 0)
          props[key] = withoutLines(first.children ?? []);
      }
      return [{ name, props, children, ...origin, line: 1 }];
    },
    write(block) {
      const body = `${stringifyPlain(block.children)}\n`;
      if (split || Object.keys(block.props).length === 0) return body;
      return `---\n${stringifyYaml(block.props)}---\n\n${body}`;
    },
  };
}

type Definitions = Map<string, Definition>;

// The first line of a GitHub alert.
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\n|$)/i;

function definitions(root: Root): Definitions {
  const found: Definitions = new Map();
  const walk = (parent: Parent): void => {
    for (const child of parent.children) {
      // The first definition of a label wins, as in CommonMark.
      if (child.type === "definition" && !found.has(child.identifier))
        found.set(child.identifier, child);
      if ("children" in child) walk(child);
    }
  };
  walk(root);
  return found;
}

function convert(parent: Parent, defs: Definitions, offset: number): Node[] {
  return parent.children.flatMap((child) => convertOne(child, defs, offset));
}

function convertOne(node: MdastNodes, defs: Definitions, offset: number): Node[] {
  const line = (node.position?.start.line ?? 1) + offset;
  const children = "children" in node ? convert(node, defs, offset) : [];
  switch (node.type) {
    case "heading": {
      // The ` {#id}` that VitePress and others end a heading with is its anchor, not its text.
      const last = children.at(-1);
      const anchor = last?.type === "text" && /(?:^|\s+)\{#([^\s{}]+)\}$/.exec(last.value ?? "");
      if (!anchor) return [{ type: "heading", attrs: { depth: node.depth }, children, line }];
      const value = last?.value?.slice(0, anchor.index);
      return [
        {
          type: "heading",
          attrs: { depth: node.depth, id: anchor[1] },
          children: [...children.slice(0, -1), ...(value ? [{ ...last, value }] : [])],
          line,
        },
      ];
    }
    case "paragraph":
      return [{ type: "paragraph", children, line }];
    case "list":
      return [{ type: "list", attrs: { ordered: node.ordered === true }, children, line }];
    case "listItem":
      return [
        {
          type: "item",
          ...(typeof node.checked === "boolean" && { attrs: { checked: node.checked } }),
          children,
          line,
        },
      ];
    case "table":
      return [
        {
          type: "table",
          line,
          children: children.map((row) => ({
            ...row,
            children: row.children?.map((cell, column) => {
              const align = node.align?.[column];
              return align ? { ...cell, attrs: { align } } : cell;
            }),
          })),
        },
      ];
    case "tableRow":
      return [{ type: "row", children, line }];
    case "tableCell":
      return [{ type: "cell", children, line }];
    case "code":
      return [
        {
          type: "code",
          value: node.value,
          attrs: defined({ lang: node.lang, meta: node.meta }),
          line,
        },
      ];
    case "blockquote": {
      // `> [!NOTE]` opens a GitHub alert: a block named by its kind, with the rest of the quote.
      const [paragraph, ...rest] = children;
      const [first, ...lead] = paragraph?.children ?? [];
      const kind = first?.type === "text" && ALERT.exec(first.value ?? "");
      if (!kind) return [{ type: "quote", children, line }];
      const value = first?.value?.slice(kind[0].length);
      const head: Node[] =
        value || lead.length > 0
          ? [{ ...paragraph, type: "paragraph", children: [{ ...first, value }, ...lead] }]
          : [];
      return [
        {
          type: "block",
          attrs: { name: kind[1]?.toLowerCase() },
          children: [...head, ...rest],
          line,
        },
      ];
    }
    case "thematicBreak":
      return [{ type: "rule", line }];
    case "html":
      return [{ type: "html", value: node.value, line }];
    case "text":
      return [{ type: "text", value: node.value, line }];
    case "strong":
      return [{ type: "strong", children, line }];
    case "emphasis":
      return [{ type: "emphasis", children, line }];
    case "delete":
      return [{ type: "delete", children, line }];
    case "inlineCode":
      return [{ type: "inlineCode", value: node.value, line }];
    case "break":
      return [{ type: "break", line }];
    case "link":
      return [
        { type: "link", attrs: defined({ href: node.url, title: node.title }), children, line },
      ];
    case "image":
      return [
        {
          type: "image",
          attrs: defined({ src: node.url, alt: node.alt ?? "", title: node.title }),
          line,
        },
      ];
    case "linkReference": {
      const target = defs.get(node.identifier);
      return [
        {
          type: "link",
          attrs: defined({ href: target?.url, title: target?.title }),
          children,
          line,
        },
      ];
    }
    case "imageReference": {
      const target = defs.get(node.identifier);
      return [
        {
          type: "image",
          attrs: defined({ src: target?.url, alt: node.alt ?? "", title: target?.title }),
          line,
        },
      ];
    }
    // The node model has no footnotes, so a note stays in the text as it was written.
    case "footnoteReference":
      return [{ type: "text", value: `[^${node.label ?? node.identifier}]`, line }];
    case "footnoteDefinition":
      return [
        {
          type: "paragraph",
          children: [
            { type: "text", value: `[^${node.label ?? node.identifier}]: `, line },
            ...(children[0]?.children ?? []),
          ],
          line,
        },
        ...children.slice(1),
      ];
    // A definition is folded into the links that use it.
    default:
      return [];
  }
}
