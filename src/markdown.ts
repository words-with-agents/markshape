// `markshape/markdown`: the adapter for plain Markdown files. A file is one block.
import type { Definition, Nodes as MdastNodes, Parent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { parse, stringify as stringifyYaml } from "tinyaml/yaml";
import { own, defined, isRecord } from "./attrs.ts";
import { richProps, type BlockSchema } from "./model.ts";
import { childrenOf, linesIn, taskItem, withoutNotes } from "./nodes.ts";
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

type ParseOptions = Parameters<typeof fromMarkdown>[1];
let parseOptions: ParseOptions | undefined;

const parseMdast = (source: string) => {
  if (!parseOptions) {
    // mdast-util-gfm post-transforms link escaped URLs; keep only syntax-level autolinks.
    const mdastExtensions = gfmFromMarkdown().map((ext) => ({ ...ext, transforms: [] }));
    // Match Comark: drop `www.` autolinks and require double-tilde strikethrough.
    const gfmExt = gfm({ singleTilde: false });
    const text = gfmExt.text ?? {};
    for (const code of [87, 119]) {
      text[code] = [text[code] ?? []].flat().filter((c) => c.name !== "wwwAutolink");
    }
    parseOptions = { extensions: [gfmExt], mdastExtensions };
  }
  return fromMarkdown(source, parseOptions);
};

const hasDefinition = (parent: Parent): boolean =>
  parent.children.some(
    (node) =>
      node.type === "definition" ||
      node.type === "footnoteDefinition" ||
      ("children" in node && hasDefinition(node)),
  );

// The parser carries state out of a list, a quote and indented code into what follows, even past a
// blank line: after an empty item, `[x] a` is a task. After any other node a blank line ends it all.
const LEAKS = new Set<string>(["list", "blockquote", "code"]);

// Reads a body that grows from one call to the next: the nodes before the last clean break are kept,
// and only the text after it is parsed again.
function growingBody(): (source: string, body: string, offset: number) => Node[] {
  const nothing: readonly Node[] = [];
  const none = { source: "", offset: 0, end: 0, lines: 0, nodes: nothing };
  let done = none;
  return function read(source, body, offset) {
    // The parser drops a byte order mark that starts a text, so a cut would lose one there.
    if (body.includes("\uFEFF")) {
      done = none;
      return fromMdast(parseMdast(body), { offset });
    }
    if (done.offset !== offset || !source.startsWith(done.source)) done = none;
    const tree = parseMdast(body.slice(done.end));
    if (hasDefinition(tree)) {
      // A definition changes links anywhere in the file, so nothing before it is finished.
      const whole = done.end > 0 ? parseMdast(body) : tree;
      done = none;
      return fromMdast(whole, { offset });
    }
    const nodes = [...done.nodes, ...fromMdast(tree, { offset: offset + done.lines })];
    const cut = tree.children.findLastIndex((node, i) => {
      const before = tree.children[i - 1];
      return (
        before?.position &&
        node.position &&
        !LEAKS.has(before.type) &&
        node.position.start.line - before.position.end.line > 1
      );
    });
    const start = tree.children[cut]?.position?.start;
    if (start?.offset !== undefined) {
      done = {
        source,
        offset,
        // From the start of the line: the indent of a node is not in its position.
        end: done.end + start.offset - start.column + 1,
        lines: done.lines + start.line - 1,
        nodes: nodes.slice(0, done.nodes.length + cut),
      };
    } else if (done.end > 0) {
      // An edit can restart the stream even when the last chunk added no clean break.
      done.source = source;
    }
    return nodes;
  };
}

/** Reads a Markdown file as one block, with its front matter as props. */
export function markdown({ name: given }: MarkdownOptions): MarkdownAdapter {
  let readGrowing = growingBody();
  return {
    name: "markdown",
    read(source, opts) {
      // A whole-file schema names the block it reads.
      const page = opts?.whole;
      const name = page?.name ?? given;
      const schemas = page ? [page, ...(opts?.blocks ?? [])] : opts?.blocks;
      const fm = FRONT_MATTER.exec(source);
      const body = fm ? source.slice(fm[0].length) : source;
      // Lines count from the top of the file, front matter included.
      const offset = fm ? fm[0].split("\n").length - 1 : 0;
      if (!opts?.partial) readGrowing = growingBody();
      const readBody = (): Node[] =>
        opts?.partial ? readGrowing(source, body, offset) : fromMdast(parseMdast(body), { offset });
      const yaml: unknown = fm?.[1] ? parse(fm[1]) : undefined;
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
      const lazy = page?.type === "frontmatter";
      const block: Block = {
        name,
        props,
        children: lazy ? [] : readBody(),
        ...(opts?.file !== undefined && { file: opts.file }),
        line: 1,
      };
      if (lazy) {
        // A front matter schema needs the body only for the label of an issue, and most files have none.
        let children: Node[] | undefined;
        Object.defineProperty(block, "children", {
          get: () => (children ??= readBody()),
          set: (nodes: Node[]) => {
            children = nodes;
          },
        });
      }
      return [block];
    },
    write(block) {
      const body = `${stringifyPlain(block.children)}\n`;
      return Object.keys(block.props).length === 0
        ? body
        : `---\n${stringifyYaml(block.props)}---\n\n${body}`;
    },
  };
}

/**
 * Reads mdast as Comark's tree, so the same Markdown gives the same nodes through `comark()` and
 * `markdown()`. Every element carries `$.start`, its line plus `offset`; a text is a bare string.
 */
export function fromMdast(tree: Parent, options?: { offset?: number }): Node[] {
  const offset = options?.offset ?? 0;
  const defs = new Map<string, Definition>();
  const collect = (parent: Parent): void => {
    for (const child of parent.children) {
      // The first definition of a label wins, as in CommonMark.
      if (child.type === "definition" && !defs.has(child.identifier)) {
        defs.set(child.identifier, child);
      }
      if ("children" in child) collect(child);
    }
  };
  collect(tree);

  const el = (
    target: { position?: MdastNodes["position"] },
    tag: string,
    attrs: Record<string, unknown>,
    ...kids: Node[]
  ): Element => [
    tag,
    { ...attrs, $: { start: (target.position?.start.line ?? 1) + offset } },
    ...kids,
  ];

  const walk = (parent: Parent): Node[] =>
    parent.children.flatMap((node): Node[] => {
      const kids = (): Node[] => ("children" in node ? walk(node) : []);
      const simple = own(SIMPLE_TAGS, node.type);
      if (simple) return [el(node, simple, {}, ...kids())];

      switch (node.type) {
        // The ` {#id}` that VitePress and others end a heading with is its anchor, not its text.
        case "heading": {
          const inline = kids();
          const last = inline.at(-1);
          const anchor = typeof last === "string" ? HEADING_ID.exec(last) : null;
          if (typeof last !== "string" || !anchor)
            return [el(node, `h${node.depth}`, {}, ...inline)];
          const text = last.slice(0, anchor.index);
          return [
            el(
              node,
              `h${node.depth}`,
              { id: anchor[1] },
              ...inline.slice(0, -1),
              ...(text ? [text] : []),
            ),
          ];
        }
        case "list": {
          const tasks = node.children.some((item) => typeof item.checked === "boolean");
          return [
            el(
              node,
              node.ordered ? "ol" : "ul",
              {
                ...(node.ordered &&
                  node.start !== 1 &&
                  node.start != null && { start: String(node.start) }),
                ...(tasks && { class: "contains-task-list" }),
              },
              ...kids(),
            ),
          ];
        }
        case "listItem": {
          const blocks = kids();
          return [
            typeof node.checked === "boolean"
              ? taskItem(node.checked, blocks, {
                  $: { start: (node.position?.start.line ?? 1) + offset },
                })
              : el(node, "li", {}, ...blocks),
          ];
        }
        case "table": {
          const [head, ...body] = node.children.map((row, i) =>
            el(
              row,
              "tr",
              {},
              ...row.children.map((cell, col) =>
                el(
                  cell,
                  i === 0 ? "th" : "td",
                  node.align?.[col] ? { style: `text-align:${node.align[col]}` } : {},
                  ...walk(cell),
                ),
              ),
            ),
          );
          return [
            el(
              node,
              "table",
              {},
              ...(head ? [el(node, "thead", {}, head)] : []),
              ...(body.length > 0 ? [el(node, "tbody", {}, ...body)] : []),
            ),
          ];
        }
        // mdast splits the info string at the first space; Comark also ends the language at a `{`.
        case "code": {
          const [, lang, brace = ""] = /^([^{]*)(\{.*)?$/s.exec(node.lang ?? "") ?? [];
          const meta = [brace, node.meta].filter(Boolean).join(" ");
          return [
            el(
              node,
              "pre",
              codeAttrs(lang, meta),
              el(node, "code", lang ? { class: `language-${lang}` } : {}, node.value),
            ),
          ];
        }
        // `> [!NOTE]` opens a GitHub alert: the quote is named by its kind, without the marker line.
        case "blockquote": {
          const blocks = kids();
          const [p, ...rest] = blocks;
          const [first, ...lead] = p ? childrenOf(p) : [];
          const kind = typeof first === "string" ? ALERT.exec(first) : null;
          if (!p || typeof p === "string" || p[0] !== "p" || typeof first !== "string" || !kind) {
            return [el(node, "blockquote", {}, ...blocks)];
          }
          const value = first.slice(kind[0].length);
          const head: Node[] =
            value || lead.length > 0 ? [["p", p[1], ...(value ? [value] : []), ...lead]] : [];
          return [el(node, "blockquote", { as: kind[1]?.toLowerCase() }, ...head, ...rest)];
        }
        case "html":
          return [
            [
              null,
              { $: { html: 1, start: (node.position?.start.line ?? 1) + offset } },
              node.value,
            ],
          ];
        case "text":
          return [node.value];
        case "inlineCode":
          return [el(node, "code", {}, node.value)];
        case "link":
        case "linkReference": {
          const target = node.type === "linkReference" ? defs.get(node.identifier) : node;
          return [el(node, "a", defined({ href: target?.url, title: target?.title }), ...kids())];
        }
        case "image":
        case "imageReference": {
          const target = node.type === "imageReference" ? defs.get(node.identifier) : node;
          return [
            el(
              node,
              "img",
              defined({ src: target?.url, alt: node.alt ?? "", title: target?.title }),
            ),
          ];
        }
        // Comark reads no footnotes, so a note stays in the text as it was written.
        case "footnoteReference":
          return [`[^${node.label ?? node.identifier}]`];
        case "footnoteDefinition": {
          const [first, ...rest] = kids();
          return [
            el(
              node,
              "p",
              {},
              `[^${node.label ?? node.identifier}]: `,
              ...(first ? childrenOf(first) : []),
            ),
            ...rest,
          ];
        }
        // A definition is folded into the links that use it.
        default:
          return [];
      }
    });

  return walk(tree);
}

/** The `pre` attributes Comark gives an info string: `ts [file.ts] {1-2} rest`. */
function codeAttrs(lang: string | null | undefined, meta: string | null | undefined) {
  const attrs: Record<string, unknown> = {};
  if (lang) attrs.language = lang;
  let rest = (meta ?? "").trim();
  for (let match; (match = /^(?:\{([\d,\s-]+)\}|\[([^[\]]*)\])/.exec(rest));) {
    if (match[1] !== undefined) attrs.highlights = linesIn(match[1]);
    else if (match[2] !== undefined) attrs.filename = match[2];
    rest = rest.slice(match[0].length).trim();
  }
  if (rest) attrs.meta = rest;
  return attrs;
}
