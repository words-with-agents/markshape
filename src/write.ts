// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import {
  shapesOf,
  variantOptions,
  view,
  type AtomView,
  type BlockSchema,
  type InferOutput,
} from "./model.ts";
import { inlineOf, isRecord, soundNodes, tidyInline } from "./nodes.ts";
import { isStandardSchema } from "./standard.ts";
import type { Adapter, Block, Node } from "./types.ts";

/** Without an adapter it writes a Comark fence. */
export function write<S extends BlockSchema>(
  schema: S,
  data: InferOutput<S>,
  options?: { adapter?: Adapter },
): string {
  return printBlock(toBlock(schema, data), options?.adapter);
}

export function printBlock(block: Block, adapter: Adapter | undefined): string {
  return adapter ? adapter.write(block) : fence(block, 2);
}

/**
 * The block that reads back as `data`. `library` parses it to check an example without a parser.
 * An example is not typed, so every value is looked at before it is used: a wrong one writes
 * nothing, and the parse that follows names what is missing.
 */
export function toBlock(schema: BlockSchema, data: unknown): Block {
  const values = fields(data);
  const key = schema.variant?.key;
  const shape = shapesOf(schema).find(
    (one) =>
      key === undefined || variantOptions(one, key).some((option) => option === values.get(key)),
  );
  if (!shape) {
    throw new TypeError(
      `${schema.name} has no variant for the ${String(key)} ${JSON.stringify(values.get(key ?? ""))}.`,
    );
  }

  const props: Record<string, unknown> = {};
  for (const [name, prop] of Object.entries(shape.props ?? {})) {
    const value = values.get(name);
    // A value equal to the default is left out, so the Markdown says only what the writer chose.
    if (value === undefined || (!isStandardSchema(prop) && value === prop.fallback)) continue;
    props[name] = value;
  }
  const children = Object.entries(shape.fragments ?? {}).flatMap(([name, fragment]) =>
    values.get(name) === undefined ? [] : fragmentNodes(view(fragment), values.get(name)),
  );
  return { name: schema.name, props, children };
}

function fields(value: unknown): Map<string, unknown> {
  return new Map(isRecord(value) ? Object.entries(value) : []);
}

function items(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function textNode(value: unknown): Node {
  return { type: "text", value: String(value) };
}

function partNodes(atom: AtomView, value: unknown): Node[] {
  if (atom.type === "inline") return soundNodes(value);
  if (atom.type !== "entry") return [textNode(value)];
  const record = fields(value);
  const nodes: Node[] = [];
  for (const [key, part] of Object.entries(atom.shape ?? {})) {
    if (record.get(key) === undefined) break;
    if (nodes.length > 0) nodes.push(textNode(`${atom.separator ?? ":"} `));
    nodes.push(...partNodes(view(part), record.get(key)));
  }
  return tidyInline(nodes);
}

function fragmentNodes(atom: AtomView, value: unknown): Node[] {
  const part = atom.part && view(atom.part);
  if (atom.type === "rest") return soundNodes(value);
  if (atom.type === "quote") return [{ type: "quote", children: soundNodes(value) }];
  if (atom.type === "heading" && part) {
    return [
      { type: "heading", attrs: { depth: atom.depth ?? 2 }, children: partNodes(part, value) },
    ];
  }
  if (atom.type === "paragraph" && part) {
    return [{ type: "paragraph", children: partNodes(part, value) }];
  }
  if (atom.type === "list" && part) {
    const children = items(value).map((item): Node => ({
      type: "item",
      children: partNodes(part, item),
    }));
    return [{ type: "list", attrs: { ordered: atom.ordered === true }, children }];
  }
  if (atom.type === "table") {
    const columns = Object.entries(atom.columns ?? {});
    const row = (cells: Node[][]): Node => ({
      type: "row",
      children: cells.map((children) => ({ type: "cell", children })),
    });
    return [
      {
        type: "table",
        children: [
          row(columns.map(([key]) => [textNode(key)])),
          ...items(value).map((record) =>
            row(
              columns.map(([key, column]) =>
                partNodes(view(column), fields(record).get(key) ?? ""),
              ),
            ),
          ),
        ],
      },
    ];
  }
  const { value: source, text, ...attrs } = Object.fromEntries(fields(value));
  if (atom.type === "code") return [{ type: "code", value: String(source), attrs }];
  const inner: Node =
    atom.type === "image"
      ? { type: "image", attrs }
      : { type: "link", attrs, children: [textNode(text)] };
  return [{ type: "paragraph", children: [inner] }];
}

// A private stringifier, enough for the fence `write` gives without an adapter. `stringify` of
// `./stringify.ts` replaces `markdown` below when that module lands.
function fence(block: Block, colons: number): string {
  const attrs = Object.entries(block.props).map(([key, value]) => attribute(key, value));
  const mark = ":".repeat(colons);
  const body = markdown(block.children, colons);
  return [
    `${mark}${block.name}${attrs.length > 0 ? `{${attrs.join(" ")}}` : ""}`,
    ...(body === "" ? [] : [body]),
    mark,
  ].join("\n");
}

function attribute(key: string, value: unknown): string {
  if (value === true) return key;
  if (typeof value === "string")
    return value.includes('"') ? `${key}='${value}'` : `${key}="${value}"`;
  if (typeof value === "number" || value === false) return `${key}="${String(value)}"`;
  // A prop with a Standard Schema validator can hold a list or an object, which Comark reads as JSON.
  return `:${key}='${JSON.stringify(value)}'`;
}

function markdown(nodes: readonly Node[], colons: number): string {
  return nodes.map((node) => blockMarkdown(node, colons)).join("\n\n");
}

function blockMarkdown(node: Node, colons: number): string {
  const children = node.children ?? [];
  const { depth, ordered, lang, meta, name, props } = node.attrs ?? {};
  switch (node.type) {
    case "heading":
      return `${"#".repeat(typeof depth === "number" ? depth : 2)} ${inlineMarkdown(children)}`;
    case "list":
      return children
        .map(
          (item, index) =>
            `${ordered === true ? `${index + 1}.` : "-"} ${inlineMarkdown(inlineOf(item))}`,
        )
        .join("\n");
    case "table":
      return children
        .map(
          (row) =>
            `| ${(row.children ?? []).map((cell) => inlineMarkdown(inlineOf(cell))).join(" | ")} |`,
        )
        .toSpliced(1, 0, `|${" --- |".repeat(children[0]?.children?.length ?? 0)}`)
        .join("\n");
    case "code":
      return `\`\`\`${[lang, meta].filter((part) => typeof part === "string").join(" ")}\n${node.value ?? ""}\n\`\`\``;
    case "quote":
      return markdown(children, colons)
        .split("\n")
        .map((line) => `> ${line}`.trimEnd())
        .join("\n");
    case "rule":
      return "---";
    case "html":
      return node.value ?? "";
    case "block":
      // A fence inside a fence takes one more colon than the one around it.
      return fence(
        {
          name: typeof name === "string" ? name : "",
          props: typeof props === "object" && props !== null ? { ...props } : {},
          children,
        },
        colons + 1,
      );
    default:
      return inlineMarkdown(node.type === "paragraph" ? children : [node]);
  }
}

function inlineMarkdown(nodes: readonly Node[]): string {
  return nodes
    .map((node) => {
      const inner = inlineMarkdown(node.children ?? []);
      const { href, src, alt, title } = node.attrs ?? {};
      const end = typeof title === "string" ? ` "${title}"` : "";
      switch (node.type) {
        case "strong":
          return `**${inner}**`;
        case "emphasis":
          return `*${inner}*`;
        case "delete":
          return `~~${inner}~~`;
        case "inlineCode":
          return `\`${node.value ?? ""}\``;
        case "link":
          return `[${inner}](${String(href)}${end})`;
        case "image":
          return `![${String(alt)}](${String(src)}${end})`;
        case "break":
          return "\\\n";
        default:
          return node.value ?? inner;
      }
    })
    .join("");
}
