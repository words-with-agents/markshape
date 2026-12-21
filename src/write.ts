// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import {
  shapesOf,
  byFragment,
  variantOptions,
  schemaOf,
  view,
  within,
  writtenOrder,
  type Shape,
  type AtomView,
  type BlockSchema,
  type InferInput,
} from "./model.ts";
import { isRecord, propOf } from "./attrs.ts";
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
  if (adapter) return adapter.write(block);
  return stringify([blockNode(block)]);
}

/**
 * The block that reads back as `data`. `prompt` parses it to check an example without a parser.
 * An example is not typed, so every value is looked at before it is used: a wrong one writes
 * nothing, and the parse that follows names what is missing.
 */
export function toBlock(schema: BlockSchema, data: unknown): Block {
  const key = schema.variant?.key;
  const keyVal = key === undefined ? undefined : propOf(data, key);
  const shape = shapesOf(schema).find((one) => {
    if (key === undefined) return true;
    // A variant on a fragment goes by whether the data has it.
    if (schema.variant && byFragment(schema.variant)) {
      return Object.hasOwn(one.fragments ?? {}, key) === (keyVal !== undefined);
    }
    return variantOptions(one, key).some((option) => option === keyVal);
  });
  if (!shape) {
    throw new TypeError(
      `${schema.name} has no variant for the ${String(key)} ${JSON.stringify(keyVal)}.`,
    );
  }

  const children: Node[] = [];
  for (const [name, atom, where] of writtenOrder(shape)) {
    const value = propOf(data, name);
    if (value === undefined) continue;
    const nodes = within(schema, () => fragmentNodes(atom, value));
    if (where === "slot") children.push(slotNode(name, nodes));
    // A section has no fence: it is the nodes of its block, which start with its heading.
    else if (where === "section") children.push(...nodes.flatMap(childrenOf));
    else children.push(...nodes);
  }
  return { name: schema.name, ...writtenProps(shape, data), children };
}

// Markdown holds rich props as text. Component adapters have already read them as nodes.
export function writtenProps(shape: Shape, data: unknown, parsed?: Record<string, unknown>) {
  const props: Record<string, unknown> = {};
  let bound: Record<string, string> | undefined;
  for (const [name, prop] of Object.entries(shape.props ?? {})) {
    const value = propOf(data, name);
    const atom = isStandardSchema(prop) ? undefined : prop;
    // A value equal to the default is left out, so the Markdown says only what the writer chose.
    if (value === undefined || value === atom?.fallback || (parsed && value === null)) continue;
    // An `array` prop with no item reads back from nothing.
    if (atom?.type === "array" && !atom.optional && Array.isArray(value) && !value.length) continue;
    // A rich text prop is written as its line of Markdown.
    props[name] = value;
    if (atom?.type === "richText") {
      if (parsed) props[name] = propOf(parsed, name);
      else if (Array.isArray(value)) props[name] = stringify(tidyInline(soundNodes(value)));
    }
    // The data holds the value and no path, so the prop is bound to its own name in the reader's data.
    if (atom?.type === "bound") (bound ??= {})[name] = name;
  }
  return { props, ...(bound && { bound }) };
}

/** The element a block is written as: a bound prop is the attribute `:name` holding its path. */
export function blockNode(block: Block): Element {
  const attrs: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(block.props)) {
    const path = propOf(block.bound, name);
    if (path === undefined) attrs[name] = value;
    else attrs[`:${name}`] = path;
  }
  return [block.name, attrs, ...block.children];
}

/** A free table gets its order and spelling from the headers, a fixed one from the schema. */
function tableNode(atom: AtomView, value: unknown): Node {
  const columns = Object.entries(atom.columns ?? {});
  const free = atom.rest && view(atom.rest);
  const named = new Map(columns.map((entry) => [entry[0].toLowerCase(), entry]));
  const headers = free ? items(propOf(value, "headers")).map(String) : columns.map(([key]) => key);
  const fields = headers.map((header, i) => {
    const column = free ? named.get(header.toLowerCase()) : columns[i];
    return column ? { key: column[0], part: view(column[1]) } : { key: header };
  });
  const head: Node = ["tr", {}, ...headers.map((header): Node => ["th", {}, header])];
  const rows = Array.from(items(free ? propOf(value, "rows") : value), (row): Node => {
    const rest = free && propOf(row, "rest");
    const cells = fields.map(({ key, part }): Node => {
      const cell = propOf(part ? row : rest, key);
      const atom = part ?? free;
      return ["td", {}, ...(cell === undefined || !atom ? [] : partNodes(atom, cell))];
    });
    return ["tr", {}, ...cells];
  });
  const table: Element = ["table", {}, ["thead", {}, head]];
  if (rows.length) table.push(["tbody", {}, ...rows]);
  return table;
}

function items(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function partNodes(atom: AtomView, value: unknown): Node[] {
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type === "image" || atom.type === "link") return [figureNode(atom.type, value)];
  if (atom.type !== "entry") return [String(value)];
  const nodes: Node[] = [];
  for (const [key, part] of Object.entries(atom.shape ?? {})) {
    const field = propOf(value, key);
    if (field === undefined) break;
    if (nodes.length) nodes.push(`${atom.separator ?? ":"} `);
    nodes.push(...partNodes(view(part), field));
  }
  return tidyInline(nodes);
}

export function fragmentNodes(atom: AtomView, value: unknown): Node[] {
  const part = atom.part && view(atom.part);
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type === "quote") return [["blockquote", {}, ...soundNodes(value)]];
  if (atom.type === "heading" && part) {
    return [[`h${atom.depth ?? 2}`, {}, ...partNodes(part, value)]];
  }
  if (atom.type === "paragraph" && part) return [["p", {}, ...partNodes(part, value)]];
  if (atom.type === "list" && part) {
    const schema = schemaOf(part);
    const children = items(value).map((item): Node => {
      // An item holds block nodes, as it does when an adapter reads it.
      if (!schema) return ["li", {}, ["p", {}, ...partNodes(part, item)]];
      const checked = propOf(item, "checked");
      const blocks = toBlock(schema, item).children;
      return typeof checked === "boolean" ? taskItem(checked, blocks) : ["li", {}, ...blocks];
    });
    return [[atom.ordered ? "ol" : "ul", {}, ...children]];
  }
  if (atom.type === "array" && atom.item) {
    const item = view(atom.item);
    return items(value).flatMap((one) => fragmentNodes(item, one));
  }
  if (atom.type === "array" && atom.schemas) {
    const { schemas } = atom;
    return items(value).map((item) => {
      const name = propOf(item, "block");
      const schema = schemas.find((one) => one.name === name);
      if (schema) return blockNode(toBlock(schema, item));
      throw new TypeError(
        `An item has the block ${JSON.stringify(name)}, and its array takes ${schemas.map((one) => one.name).join(", ")}. Set \`block\` to one of them.`,
      );
    });
  }
  const nested = schemaOf(atom);
  if (atom.type === "array" && nested) {
    return items(value).map((item) => blockNode(toBlock(nested, item)));
  }
  if (atom.type === "block" && nested) return [blockNode(toBlock(nested, value))];
  if (atom.type === "table") return [tableNode(atom, value)];
  if (atom.type === "code") {
    const lang = propOf(value, "lang");
    const meta = propOf(value, "meta");
    // A code block's `filename` and `highlights` are read from `meta`, which is what gets written.
    const attrs = {
      ...(typeof lang === "string" && lang !== "" && { language: lang }),
      ...(typeof meta === "string" && meta !== "" && { meta }),
    };
    return [["pre", attrs, ["code", {}, String(propOf(value, "value"))]]];
  }
  return [["p", {}, figureNode(atom.type, value)]];
}

/** The inline node of `image()` or `link()`, which is alone in its paragraph, item or cell. */
function figureNode(type: string, value: unknown): Node {
  const { text, ...attrs } = isRecord(value) ? value : {};
  return type === "image" ? ["img", attrs] : ["a", attrs, String(text)];
}
