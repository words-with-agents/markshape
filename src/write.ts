// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import {
  shapesOf,
  byFragment,
  variantOptions,
  schemaOf,
  view,
  within,
  writtenOrder,
  type AtomView,
  type BlockSchema,
  type InferInput,
} from "./model.ts";
import { isRecord } from "./attrs.ts";
import { slotNode, soundNodes, tidyInline } from "./nodes.ts";
import { isStandardSchema } from "./standard.ts";
import { stringify } from "./stringify.ts";
import type { Adapter, Block, Node } from "./types.ts";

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
 * `stringify` writes a `block` node as a fence, which is all that adapter's `write` does too.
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
  const record = isRecord(data) ? data : undefined;
  const key = schema.variant?.key;
  const shape = shapesOf(schema).find((one) => {
    if (key === undefined) return true;
    const keyVal = propOf(record, key);
    // A variant on a fragment goes by whether the data has it.
    if (schema.variant && byFragment(schema.variant)) {
      return Object.hasOwn(one.fragments ?? {}, key) === (keyVal !== undefined);
    }
    return variantOptions(one, key).some((option) => option === keyVal);
  });
  if (!shape) {
    throw new TypeError(
      `${schema.name} has no variant for the ${String(key)} ${JSON.stringify(key === undefined ? undefined : propOf(record, key))}.`,
    );
  }

  const props: Record<string, unknown> = {};
  let bound: Record<string, string> | undefined;
  if (shape.props) {
    for (const name in shape.props) {
      if (!Object.hasOwn(shape.props, name)) continue;
      const prop = shape.props[name];
      if (!prop) continue;
      const value = propOf(record, name);
      // A value equal to the default is left out, so the Markdown says only what the writer chose.
      if (value === undefined || (!isStandardSchema(prop) && value === prop.fallback)) continue;
      // An `array` prop with no item reads back from nothing.
      if (!isStandardSchema(prop) && prop.type === "array" && !prop.optional && isEmpty(value))
        continue;
      // A rich text prop is written as its line of Markdown.
      const rich = !isStandardSchema(prop) && prop.type === "richText" && Array.isArray(value);
      props[name] = rich ? stringify(tidyInline(soundNodes(value))) : value;
      // The data holds the value and no path, so the prop is bound to its own name in the reader's data.
      if (!isStandardSchema(prop) && prop.type === "bound") {
        bound ??= {};
        bound[name] = name;
      }
    }
  }
  const children: Node[] = [];
  for (const [name, atom, where] of writtenOrder(shape)) {
    const value = propOf(record, name);
    if (value === undefined) continue;
    const nodes = within(schema, () => fragmentNodes(atom, value));
    if (where === "slot") children.push(slotNode(name, nodes));
    // A section has no fence: it is the nodes of its block, which start with its heading.
    else if (where === "section") children.push(...nodes.flatMap((node) => node.children ?? []));
    else children.push(...nodes);
  }
  return bound
    ? { name: schema.name, props, children, bound }
    : { name: schema.name, props, children };
}

export function blockNode(block: Block): Node {
  return {
    type: "block",
    attrs: { name: block.name, props: block.props, ...(block.bound && { bound: block.bound }) },
    children: block.children,
  };
}

function tableRow(cells: Node[][]): Node {
  return { type: "row", children: cells.map((children) => ({ type: "cell", children })) };
}

/** A table whose columns come from `headers`: each is a named column, or a key of the row's `rest`. */
function freeTable(atom: AtomView, free: AtomView, value: unknown): Node {
  const data = isRecord(value) ? value : undefined;
  const columns = new Map<string, readonly [string, AtomView]>();
  if (atom.columns) {
    for (const key in atom.columns) {
      if (!Object.hasOwn(atom.columns, key)) continue;
      const part = atom.columns[key];
      if (part) columns.set(key.toLowerCase(), [key, view(part)]);
    }
  }
  const headers = items(propOf(data, "headers")).map(String);
  const resolved = headers.map((header) => [header, columns.get(header.toLowerCase())] as const);
  const rows: Node[] = [tableRow(headers.map((header) => [textNode(header)]))];
  for (const row of items(propOf(data, "rows"))) {
    const rowRecord = isRecord(row) ? row : undefined;
    const restVal = propOf(rowRecord, "rest");
    const restRecord = isRecord(restVal) ? restVal : undefined;
    const cells: Node[][] = [];
    for (const [header, named] of resolved) {
      const cell = named ? propOf(rowRecord, named[0]) : propOf(restRecord, header);
      cells.push(cell === undefined ? [] : partNodes(named ? named[1] : free, cell));
    }
    rows.push(tableRow(cells));
  }
  return { type: "table", children: rows };
}

export function propOf<T>(
  record: Readonly<Record<string, T>> | undefined,
  key: string,
): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

function isEmpty(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

function items(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function textNode(value: unknown): Node {
  return { type: "text", value: String(value) };
}

function partNodes(atom: AtomView, value: unknown): Node[] {
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type === "image" || atom.type === "link") return [figureNode(atom.type, value)];
  if (atom.type !== "entry") return [textNode(value)];
  const record = isRecord(value) ? value : undefined;
  const nodes: Node[] = [];
  if (atom.shape) {
    for (const key in atom.shape) {
      if (!Object.hasOwn(atom.shape, key)) continue;
      const part = atom.shape[key];
      if (!part) continue;
      const entryVal = propOf(record, key);
      if (entryVal === undefined) break;
      if (nodes.length > 0) nodes.push(textNode(`${atom.separator ?? ":"} `));
      nodes.push(...partNodes(view(part), entryVal));
    }
  }
  return tidyInline(nodes);
}

export function fragmentNodes(atom: AtomView, value: unknown): Node[] {
  const part = atom.part && view(atom.part);
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type === "quote") return [{ type: "quote", children: soundNodes(value) }];
  if (atom.type === "heading" && part) {
    return [
      { type: "heading", attrs: { depth: atom.depth ?? 2 }, children: partNodes(part, value) },
    ];
  }
  if (atom.type === "paragraph" && part) {
    return [{ type: "paragraph", children: partNodes(part, value) }];
  }
  const itemSchema = part && schemaOf(part);
  if (atom.type === "list" && itemSchema) {
    const children = items(value).map((item): Node => {
      const checked = propOf(isRecord(item) ? item : undefined, "checked");
      return {
        type: "item",
        ...(typeof checked === "boolean" && { attrs: { checked } }),
        children: toBlock(itemSchema, item).children,
      };
    });
    return [{ type: "list", attrs: { ordered: atom.ordered === true }, children }];
  }
  if (atom.type === "list" && part) {
    const children = items(value).map((item): Node => ({
      type: "item",
      // An item holds block nodes, as it does when an adapter reads it.
      children: [{ type: "paragraph", children: partNodes(part, item) }],
    }));
    return [{ type: "list", attrs: { ordered: atom.ordered === true }, children }];
  }
  if (atom.type === "array" && atom.item) {
    const item = view(atom.item);
    return items(value).flatMap((one) => fragmentNodes(item, one));
  }
  if (atom.type === "array" && atom.schemas) {
    const { schemas } = atom;
    return items(value).map((item) => {
      const name = propOf(isRecord(item) ? item : undefined, "block");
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
  if (atom.type === "table" && atom.rest) return [freeTable(atom, view(atom.rest), value)];
  if (atom.type === "table") {
    const columns: [string, AtomView][] = [];
    if (atom.columns) {
      for (const key in atom.columns) {
        if (!Object.hasOwn(atom.columns, key)) continue;
        const column = atom.columns[key];
        if (column) columns.push([key, view(column)]);
      }
    }
    const rows: Node[] = [tableRow(columns.map(([key]) => [textNode(key)]))];
    for (const record of items(value)) {
      const rec = isRecord(record) ? record : undefined;
      const cells: Node[][] = [];
      for (const [key, column] of columns) {
        const cell = propOf(rec, key);
        cells.push(cell === undefined ? [] : partNodes(column, cell));
      }
      rows.push(tableRow(cells));
    }
    return [{ type: "table", children: rows }];
  }
  if (atom.type === "code") {
    const record = isRecord(value) ? value : undefined;
    return [{ type: "code", value: String(propOf(record, "value")), attrs: attrsOf(record) }];
  }
  return [{ type: "paragraph", children: [figureNode(atom.type, value)] }];
}

/** The fields of a code block, an image or a link that are attributes of its node. */
function attrsOf(record: Record<string, unknown> | undefined): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};
  if (record) {
    for (const key in record) {
      if (!Object.hasOwn(record, key)) continue;
      // A code block's `filename` and `highlights` are read from `meta`, which is what gets written.
      if (key === "value" || key === "text" || key === "filename" || key === "highlights") continue;
      attrs[key] = record[key];
    }
  }
  return attrs;
}

/** The inline node of `image()` or `link()`, which is alone in its paragraph, item or cell. */
function figureNode(type: string, value: unknown): Node {
  const record = isRecord(value) ? value : undefined;
  const attrs = attrsOf(record);
  return type === "image"
    ? { type: "image", attrs }
    : { type: "link", attrs, children: [textNode(propOf(record, "text"))] };
}
