// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import { isRecord, own } from "./attrs.ts";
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
import { childrenOf, slotNode, soundNodes, taskItem, tidyInline } from "./nodes.ts";
import { isStandardSchema } from "./standard.ts";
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
    // A value equal to the default is left out, so the Markdown says only what the writer chose.
    if (value === undefined || (!isStandardSchema(prop) && value === prop.fallback)) continue;
    // An `array` prop with no item reads back from nothing.
    if (
      !isStandardSchema(prop) &&
      prop.type === "array" &&
      !prop.optional &&
      Array.isArray(value) &&
      value.length === 0
    ) {
      continue;
    }
    // A rich text prop is written as its line of Markdown.
    const rich = !isStandardSchema(prop) && prop.type === "richText" && Array.isArray(value);
    props[name] = rich ? stringify(tidyInline(soundNodes(value))) : value;
    // The data holds the value and no path, so the prop is bound to its own name in the reader's data.
    if (!isStandardSchema(prop) && prop.type === "bound") (bound ??= {})[name] = name;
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
    const path = own(block.bound, name);
    attrs[path === undefined ? name : `:${name}`] = path ?? value;
  }
  return [block.name, attrs, ...block.children];
}

const items = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

function tableNode(rows: Node[][][]): Node {
  const [header = [], ...body] = rows;
  const row = (cells: Node[][], cell: string): Node => [
    "tr",
    {},
    ...cells.map((children): Node => [cell, {}, ...children]),
  ];
  const tbody: Node[] =
    body.length > 0 ? [["tbody", {}, ...body.map((cells) => row(cells, "td"))]] : [];
  return ["table", {}, ["thead", {}, row(header, "th")], ...tbody];
}

function buildTable(atom: AtomView, value: unknown): Node {
  const columns = Object.entries(atom.columns ?? {}).map(
    ([key, part]) => [key, view(part)] as const,
  );
  if (!atom.rest) {
    return tableNode([
      columns.map(([key]) => [key]),
      ...items(value).map((row) => {
        const rec = isRecord(row) ? row : undefined;
        return columns.map(([key, part]) => {
          const cell = own(rec, key);
          return cell === undefined ? [] : partNodes(part, cell);
        });
      }),
    ]);
  }
  const free = view(atom.rest);
  const byLower = new Map(columns.map(([key, part]) => [key.toLowerCase(), [key, part] as const]));
  const data = isRecord(value) ? value : undefined;
  const headers = items(own(data, "headers")).map(String);
  const resolved = headers.map((header) => [header, byLower.get(header.toLowerCase())] as const);
  return tableNode([
    headers.map((header) => [header]),
    ...items(own(data, "rows")).map((row) => {
      const rec = isRecord(row) ? row : undefined;
      const restVal = own(rec, "rest");
      const restRec = isRecord(restVal) ? restVal : undefined;
      return resolved.map(([header, named]) => {
        const cell = named ? own(rec, named[0]) : own(restRec, header);
        return cell === undefined ? [] : partNodes(named ? named[1] : free, cell);
      });
    }),
  ]);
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
  switch (atom.type) {
    case "richText":
      return soundNodes(value);
    case "quote":
      return [["blockquote", {}, ...soundNodes(value)]];
    case "heading":
      return [[`h${atom.depth ?? 2}`, {}, ...(part ? partNodes(part, value) : [])]];
    case "paragraph":
      return [["p", {}, ...(part ? partNodes(part, value) : [])]];
    case "list": {
      const tag = atom.ordered ? "ol" : "ul";
      const itemSchema = part && schemaOf(part);
      const children = items(value).map((item): Node => {
        if (!itemSchema) return ["li", {}, ["p", {}, ...(part ? partNodes(part, item) : [])]];
        const checked = own(isRecord(item) ? item : undefined, "checked");
        const blocks = toBlock(itemSchema, item).children;
        return typeof checked === "boolean" ? taskItem(checked, blocks) : ["li", {}, ...blocks];
      });
      return [[tag, {}, ...children]];
    }
    case "array": {
      if (atom.item) return items(value).flatMap((one) => fragmentNodes(view(atom.item!), one));
      if (atom.schemas) {
        return items(value).map((item) => {
          const name = own(isRecord(item) ? item : undefined, "block");
          const schema = atom.schemas!.find((one) => one.name === name);
          if (schema) return blockNode(toBlock(schema, item));
          throw new TypeError(
            `An item has the block ${JSON.stringify(name)}, and its array takes ${atom.schemas!.map((one) => one.name).join(", ")}. Set \`block\` to one of them.`,
          );
        });
      }
      const nested = schemaOf(atom);
      return nested ? items(value).map((item) => blockNode(toBlock(nested, item))) : [];
    }
    case "block": {
      const nested = schemaOf(atom);
      return nested ? [blockNode(toBlock(nested, value))] : [];
    }
    case "table":
      return [buildTable(atom, value)];
    case "code": {
      const rec = isRecord(value) ? value : undefined;
      const lang = own(rec, "lang");
      const meta = own(rec, "meta");
      // A code block's `filename` and `highlights` are read from `meta`, which is what gets written.
      const attrs = {
        ...(typeof lang === "string" && lang !== "" && { language: lang }),
        ...(typeof meta === "string" && meta !== "" && { meta }),
      };
      return [["pre", attrs, ["code", {}, String(own(rec, "value"))]]];
    }
    default:
      return [["p", {}, figureNode(atom.type, value)]];
  }
}

/** The inline node of `image()` or `link()`, which is alone in its paragraph, item or cell. */
function figureNode(type: string, value: unknown): Node {
  const rec = isRecord(value) ? value : undefined;
  const attrs = Object.fromEntries(Object.entries(rec ?? {}).filter(([key]) => key !== "text"));
  return type === "image" ? ["img", attrs] : ["a", attrs, String(own(rec, "text"))];
}
