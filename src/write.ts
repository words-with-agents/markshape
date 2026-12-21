// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import {
  byFragment,
  schemaOf,
  shapesOf,
  variantOptions,
  view,
  within,
  writtenOrder,
  type AtomView,
  type BlockSchema,
  type InferInput,
} from "./model.ts";
// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import { own, isRecord } from "./attrs.ts";
// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import { childrenOf, slotNode, soundNodes, taskItem, tidyInline } from "./nodes.ts";
// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import { isStandardSchema } from "./standard.ts";
// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import { stringify } from "./stringify.ts";
import type { Adapter, Block, Element, Node } from "./types.ts";

/** Without an adapter it writes a Comark fence. */
export function write<S extends BlockSchema>(
  schema: S,
  data: InferInput<S>,
  options?: { adapter?: Adapter },
): string {
  return printBlock(toBlock(schema, data), options?.adapter);
}

/**
 * The fence is printed here and not by `markshape/comark`, whose module loads Comark's parser.
 * `stringify` writes a component as a fence, which is all that adapter's `write` does too.
 */
export function printBlock(block: Block, adapter: Adapter | undefined): string {
  return adapter ? adapter.write(block) : stringify([blockNode(block)]);
}

/**
 * The block that reads back as `data`. `prompt` parses it to check an example without a parser.
 * An example is not typed, so every value is looked at before it is used: a wrong one writes
 * nothing, and the parse that follows names what is missing.
 */
export function toBlock(schema: BlockSchema, data: unknown): Block {
  const record = isRecord(data) ? data : undefined;
  const key = schema.variant?.key;
  const shape = shapesOf(schema).find((one) => {
    if (key === undefined) return true;
    const keyVal = own(record, key);
    // A variant on a fragment goes by whether the data has it.
    if (schema.variant && byFragment(schema.variant)) {
      return Object.hasOwn(one.fragments ?? {}, key) === (keyVal !== undefined);
    }
    return variantOptions(one, key).some((option) => option === keyVal);
  });
  if (!shape) {
    throw new TypeError(
      `${schema.name} has no variant for the ${String(key)} ${JSON.stringify(key === undefined ? undefined : own(record, key))}.`,
    );
  }

  const props: Record<string, unknown> = {};
  let bound: Record<string, string> | undefined;
  for (const [name, prop] of Object.entries(shape.props ?? {})) {
    const value = own(record, name);
    const atom = isStandardSchema(prop) ? undefined : prop;
    // A value equal to the default is left out, so the Markdown says only what the writer chose.
    if (value === undefined || value === atom?.fallback) continue;
    // An `array` prop with no item reads back from nothing.
    if (atom?.type === "array" && !atom.optional && Array.isArray(value) && value.length === 0)
      continue;
    // A rich text prop is written as its line of Markdown.
    props[name] =
      atom?.type === "richText" && Array.isArray(value)
        ? stringify(tidyInline(soundNodes(value)))
        : value;
    // The data holds the value and no path, so the prop is bound to its own name in the reader's data.
    if (atom?.type === "bound") (bound ??= {})[name] = name;
  }

  const children: Node[] = [];
  for (const [name, atom, where] of writtenOrder(shape)) {
    const value = own(record, name);
    if (value === undefined) continue;
    const nodes = within(schema, () => fragmentNodes(atom, value));
    if (where === "slot") children.push(slotNode(name, nodes));
    // A section has no fence: it is the nodes of its block, which start with its heading.
    else if (where === "section") children.push(...nodes.flatMap(childrenOf));
    else children.push(...nodes);
  }
  return { name: schema.name, props, children, ...(bound && { bound }) };
}

/** The element a block is written as: a bound prop is the attribute `:name` holding its path. */
export function blockNode(block: Block): Element {
  const attrs: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(block.props)) {
    const path = block.bound && Object.hasOwn(block.bound, name) ? block.bound[name] : undefined;
    attrs[path === undefined ? name : `:${name}`] = path ?? value;
  }
  return [block.name, attrs, ...block.children];
}

function writeTable(atom: AtomView, value: unknown): Node {
  const free = atom.rest ? view(atom.rest) : undefined;
  const cols = Object.entries(atom.columns ?? {}).map(([k, p]) => [k, view(p)] as const);
  const data = free && isRecord(value) ? value : undefined;
  let resolved = cols.map((column) => ({ header: column[0], column, rest: false }));
  if (free) {
    const byLower = new Map(cols.map((column) => [column[0].toLowerCase(), column]));
    const headers = own(data, "headers");
    resolved = (Array.isArray(headers) ? headers : []).map((value) => {
      const header = String(value);
      const named = byLower.get(header.toLowerCase());
      return { header, column: named ?? ([header, free] as const), rest: !named };
    });
  }
  const sourceRows = free ? own(data, "rows") : value;
  const rowList = Array.isArray(sourceRows) ? sourceRows : [];

  const toRow = (cells: Node[][], cell: string): Node => [
    "tr",
    {},
    ...cells.map((children): Node => [cell, {}, ...children]),
  ];
  const body = Array.from(rowList, (row) => {
    const rec = isRecord(row) ? row : undefined;
    const restVal = free ? own(rec, "rest") : undefined;
    const restRec = isRecord(restVal) ? restVal : undefined;
    return toRow(
      resolved.map(({ column: [key, part], rest }) => {
        const cell = own(rest ? restRec : rec, key);
        return cell === undefined ? [] : partNodes(part, cell);
      }),
      "td",
    );
  });
  return [
    "table",
    {},
    [
      "thead",
      {},
      toRow(
        resolved.map(({ header }) => [header]),
        "th",
      ),
    ],
    ...(body.length > 0 ? [["tbody", {}, ...body] satisfies Node] : []),
  ];
}

function partNodes(atom: AtomView, value: unknown): Node[] {
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type === "image" || atom.type === "link") return [figureNode(atom.type, value)];
  if (atom.type !== "entry") return [String(value)];
  const record = isRecord(value) ? value : undefined;
  const nodes: Node[] = [];
  for (const [key, part] of Object.entries(atom.shape ?? {})) {
    const entryVal = own(record, key);
    if (entryVal === undefined) break;
    if (nodes.length > 0) nodes.push(`${atom.separator ?? ":"} `);
    nodes.push(...partNodes(view(part), entryVal));
  }
  return tidyInline(nodes);
}

export function fragmentNodes(atom: AtomView, value: unknown): Node[] {
  const part = atom.part && view(atom.part);
  const list = Array.isArray(value) ? value : [];
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type === "quote") return [["blockquote", {}, ...soundNodes(value)]];
  if (atom.type === "heading" && part)
    return [[`h${atom.depth ?? 2}`, {}, ...partNodes(part, value)]];
  if (atom.type === "paragraph" && part) return [["p", {}, ...partNodes(part, value)]];
  if (atom.type === "list" && part) {
    const itemSchema = schemaOf(part);
    const children = list.map((item): Node => {
      // An item holds block nodes, as it does when an adapter reads it.
      if (!itemSchema) return ["li", {}, ["p", {}, ...partNodes(part, item)]];
      const checked = own(isRecord(item) ? item : undefined, "checked");
      const blocks = toBlock(itemSchema, item).children;
      return typeof checked === "boolean" ? taskItem(checked, blocks) : ["li", {}, ...blocks];
    });
    return [[atom.ordered ? "ol" : "ul", {}, ...children]];
  }
  if (atom.type === "array" && atom.item) {
    const item = view(atom.item);
    return list.flatMap((one) => fragmentNodes(item, one));
  }
  if (atom.type === "array" && atom.schemas) {
    const { schemas } = atom;
    return list.map((item) => {
      const name = own(isRecord(item) ? item : undefined, "block");
      const schema = schemas.find((one) => one.name === name);
      if (schema) return blockNode(toBlock(schema, item));
      throw new TypeError(
        `An item has the block ${JSON.stringify(name)}, and its array takes ${schemas.map((one) => one.name).join(", ")}. Set \`block\` to one of them.`,
      );
    });
  }
  const nested = schemaOf(atom);
  if (atom.type === "array" && nested) return list.map((item) => blockNode(toBlock(nested, item)));
  if (atom.type === "block" && nested) return [blockNode(toBlock(nested, value))];
  if (atom.type === "table") return [writeTable(atom, value)];
  if (atom.type === "code") {
    const record = isRecord(value) ? value : undefined;
    const lang = own(record, "lang");
    const meta = own(record, "meta");
    // A code block's `filename` and `highlights` are read from `meta`, which is what gets written.
    const attrs = {
      ...(typeof lang === "string" && lang !== "" && { language: lang }),
      ...(typeof meta === "string" && meta !== "" && { meta }),
    };
    return [["pre", attrs, ["code", {}, String(own(record, "value"))]]];
  }
  return [["p", {}, figureNode(atom.type, value)]];
}

/** The inline node of `image()` or `link()`, which is alone in its paragraph, item or cell. */
function figureNode(type: string, value: unknown): Node {
  const record = isRecord(value) ? value : undefined;
  const attrs = record
    ? Object.fromEntries(Object.entries(record).filter(([k]) => k !== "text"))
    : {};
  return type === "image" ? ["img", attrs] : ["a", attrs, String(own(record, "text"))];
}
