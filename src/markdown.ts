import type { Definition, Nodes as MdastNodes, Parent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { parse, stringify as stringifyYaml } from "yaml";
import { defined, isRecord } from "./attrs.ts";
import { richProps, type BlockSchema } from "./model.ts";
import { childrenOf, withoutNotes } from "./nodes.ts";
import { stringifyPlain } from "./stringify.ts";
import type { Adapter, Block, Element, Node } from "./types.ts";

export { typeOf } from "./nodes.ts";
export type { Adapter, Block } from "./types.ts";

export interface MarkdownOptions {
  name: string;
}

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
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\r?\n?/i;
const HEADING_ID = /(?:^|\s+)\{#([^\s{}]+)\}$/;
const SIMPLE_TAGS: Record<string, string> = {
  paragraph: "p",
  strong: "strong",
  emphasis: "em",
  delete: "del",
  thematicBreak: "hr",
  break: "br",
};

// mdast-util-gfm post-transforms link escaped URLs; keep only syntax-level autolinks.
const mdastExtensions = gfmFromMarkdown().map((ext) => ({ ...ext, transforms: [] }));

// Match Comark: drop `www.` autolinks and require double-tilde strikethrough.
const gfmExt = (() => {
  const ext = gfm({ singleTilde: false });
  const text = ext.text ?? {};
  for (const code of [87, 119]) {
    text[code] = [text[code] ?? []].flat().filter((c) => c.name !== "wwwAutolink");
  }
  return ext;
})();

const parseMdast = (source: string) =>
  fromMarkdown(source, { extensions: [gfmExt], mdastExtensions });

export function markdown({ name: given }: MarkdownOptions): MarkdownAdapter {
  return {
    name: "markdown",
    read(source, opts) {
      const page = opts?.whole;
      const name = page?.name ?? given;
      const schemas = page ? [page, ...(opts?.blocks ?? [])] : opts?.blocks;
      const fm = FRONT_MATTER.exec(source);
      const body = fm ? source.slice(fm[0].length) : source;
      const offset = fm ? fm[0].split("\n").length - 1 : 0;
      const children = fromMdast(parseMdast(body), { offset });
      const yaml: unknown = fm?.[1] ? parse(fm[1]) : undefined;
      const props = isRecord(yaml) ? yaml : {};
      for (const key of richProps(schemas, name)) {
        const value = props[key];
        if (typeof value !== "string") continue;
        const [first, ...rest] = fromMdast(parseMdast(value));
        if (typeof first !== "string" && first?.[0] === "p" && rest.length === 0) {
          props[key] = childrenOf(first).map(withoutNotes);
        }
      }
      return [
        { name, props, children, ...(opts?.file !== undefined && { file: opts.file }), line: 1 },
      ];
    },
    write(block) {
      const body = `${stringifyPlain(block.children)}\n`;
      return Object.keys(block.props).length === 0
        ? body
        : `---\n${stringifyYaml(block.props)}---\n\n${body}`;
    },
  };
}

export function fromMdast(tree: Parent, options?: { offset?: number }): Node[] {
  const offset = options?.offset ?? 0;
  const defs = new Map<string, Definition>();
  const collect = (parent: Parent): void => {
    for (const child of parent.children) {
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
      const simple = Object.hasOwn(SIMPLE_TAGS, node.type) ? SIMPLE_TAGS[node.type] : undefined;
      if (simple) return [el(node, simple, {}, ...kids())];

      switch (node.type) {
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
          if (typeof node.checked !== "boolean") return [el(node, "li", {}, ...blocks)];
          const box = el(node, "input", {
            class: "task-list-item-checkbox",
            type: "checkbox",
            ":disabled": "true",
            ...(node.checked && { ":checked": "true" }),
          });
          const [first, ...rest] = blocks;
          if (!first || typeof first === "string" || first[0] !== "p") {
            return [el(node, "li", { class: "task-list-item" }, el(node, "p", {}, box), ...blocks)];
          }
          const [text, ...inline] = childrenOf(first);
          const label =
            typeof text === "string" ? [` ${text}`, ...inline] : [" ", ...childrenOf(first)];
          return [
            el(node, "li", { class: "task-list-item" }, ["p", first[1], box, ...label], ...rest),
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
        default:
          return [];
      }
    });

  return walk(tree);
}

function codeAttrs(lang: string | null | undefined, meta: string | null | undefined) {
  const attrs: Record<string, unknown> = {};
  if (lang) attrs.language = lang;
  let rest = (meta ?? "").trim();
  for (let match; (match = /^(?:\{([\d,\s-]+)\}|\[([^[\]]*)\])/.exec(rest));) {
    if (match[1] !== undefined) {
      attrs.highlights = match[1].split(",").flatMap((span) => {
        const [start = Number.NaN, end = start] = span.split("-").map(Number);
        return Number.isInteger(start) && Number.isInteger(end)
          ? Array.from({ length: Math.max(end - start + 1, 0) }, (_, i) => start + i)
          : [];
      });
    } else if (match[2] !== undefined) {
      attrs.filename = match[2];
    }
    rest = rest.slice(match[0].length).trim();
  }
  if (rest) attrs.meta = rest;
  return attrs;
}
