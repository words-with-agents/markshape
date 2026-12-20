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
import { isRecord } from "./attrs.ts";
import { childrenOf, slotNode, soundNodes, tidyInline, typeOf } from "./nodes.ts";
import { isStandardSchema } from "./standard.ts";
import { stringify } from "./stringify.ts";
import type { Adapter, Block, Element, Node } from "./types.ts";

export function write<S extends BlockSchema>(
  schema: S,
  data: InferInput<S>,
  options?: { adapter?: Adapter },
): string {
  return printBlock(toBlock(schema, data), options?.adapter);
}

export function printBlock(block: Block, adapter: Adapter | undefined): string {
  return adapter ? adapter.write(block) : stringify([blockNode(block)]);
}

export function toBlock(schema: BlockSchema, data: unknown): Block {
  const record = isRecord(data) ? data : undefined;
  const key = schema.variant?.key;
  const shape = shapesOf(schema).find((one) => {
    if (key === undefined) return true;
    const keyVal = propOf(record, key);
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
  for (const [name, prop] of Object.entries(shape.props ?? {})) {
    const value = propOf(record, name);
    const std = isStandardSchema(prop);
    if (value === undefined || (!std && value === prop.fallback)) continue;
    if (
      !std &&
      prop.type === "array" &&
      !prop.optional &&
      Array.isArray(value) &&
      value.length === 0
    )
      continue;
    props[name] =
      !std && prop.type === "richText" && Array.isArray(value)
        ? stringify(tidyInline(soundNodes(value)))
        : value;
    if (!std && prop.type === "bound") (bound ??= {})[name] = name;
  }

  const children: Node[] = [];
  for (const [name, atom, where] of writtenOrder(shape)) {
    const value = propOf(record, name);
    if (value === undefined) continue;
    const nodes = within(schema, () => fragmentNodes(atom, value));
    if (where === "slot") children.push(slotNode(name, nodes));
    else if (where === "section") children.push(...nodes.flatMap(childrenOf));
    else children.push(...nodes);
  }
  return bound
    ? { name: schema.name, props, children, bound }
    : { name: schema.name, props, children };
}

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
    const headers = propOf(data, "headers");
    resolved = (Array.isArray(headers) ? headers : []).map((value) => {
      const header = String(value);
      const named = byLower.get(header.toLowerCase());
      return { header, column: named ?? ([header, free] as const), rest: !named };
    });
  }
  const sourceRows = free ? propOf(data, "rows") : value;
  const rowList = Array.isArray(sourceRows) ? sourceRows : [];

  const rows: Node[][][] = [resolved.map(({ header }) => [header])];
  for (const row of rowList) {
    const rec = isRecord(row) ? row : undefined;
    const restVal = free ? propOf(rec, "rest") : undefined;
    const restRec = isRecord(restVal) ? restVal : undefined;
    rows.push(
      resolved.map(({ column: [key, part], rest }) => {
        const cell = propOf(rest ? restRec : rec, key);
        return cell === undefined ? [] : partNodes(part, cell);
      }),
    );
  }
  const [header = [], ...body] = rows;
  const toRow = (cells: Node[][], cell: string): Node => [
    "tr",
    {},
    ...cells.map((children): Node => [cell, {}, ...children]),
  ];
  const tbody: Node[] =
    body.length > 0 ? [["tbody", {}, ...body.map((cells) => toRow(cells, "td"))]] : [];
  return ["table", {}, ["thead", {}, toRow(header, "th")], ...tbody];
}

export function propOf<T>(
  record: Readonly<Record<string, T>> | undefined,
  key: string,
): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

function partNodes(atom: AtomView, value: unknown): Node[] {
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type === "image" || atom.type === "link") return [figureNode(atom.type, value)];
  if (atom.type !== "entry") return [String(value)];
  const record = isRecord(value) ? value : undefined;
  const nodes: Node[] = [];
  for (const [key, part] of Object.entries(atom.shape ?? {})) {
    const entryVal = propOf(record, key);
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
  const itemSchema = part && schemaOf(part);
  if (atom.type === "list" && itemSchema) {
    const children = list.map((item): Node => {
      const checked = propOf(isRecord(item) ? item : undefined, "checked");
      const blocks = toBlock(itemSchema, item).children;
      return typeof checked === "boolean" ? taskItem(checked, blocks) : ["li", {}, ...blocks];
    });
    return [[atom.ordered ? "ol" : "ul", {}, ...children]];
  }
  if (atom.type === "list" && part) {
    return [
      [
        atom.ordered ? "ol" : "ul",
        {},
        ...list.map((item): Node => ["li", {}, ["p", {}, ...partNodes(part, item)]]),
      ],
    ];
  }
  if (atom.type === "array" && atom.item) {
    const item = view(atom.item);
    return list.flatMap((one) => fragmentNodes(item, one));
  }
  if (atom.type === "array" && atom.schemas) {
    const { schemas } = atom;
    return list.map((item) => {
      const name = propOf(isRecord(item) ? item : undefined, "block");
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
    const lang = propOf(record, "lang");
    const meta = propOf(record, "meta");
    const attrs = {
      ...(typeof lang === "string" && lang !== "" && { language: lang }),
      ...(typeof meta === "string" && meta !== "" && { meta }),
    };
    return [["pre", attrs, ["code", {}, String(propOf(record, "value"))]]];
  }
  return [["p", {}, figureNode(atom.type, value)]];
}

function taskItem(checked: boolean, blocks: Node[]): Node {
  const box: Node = [
    "input",
    {
      class: "task-list-item-checkbox",
      type: "checkbox",
      ":disabled": "true",
      ...(checked && { ":checked": "true" }),
    },
  ];
  const [first, ...rest] = blocks;
  if (first === undefined || typeOf(first) !== "paragraph") {
    return ["li", { class: "task-list-item" }, ["p", {}, box], ...blocks];
  }
  const [text = "", ...inline] = childrenOf(first);
  const label = typeof text === "string" ? [` ${text}`, ...inline] : [" ", text, ...inline];
  return ["li", { class: "task-list-item" }, ["p", {}, box, ...label], ...rest];
}

function figureNode(type: string, value: unknown): Node {
  const record = isRecord(value) ? value : undefined;
  const attrs = record
    ? Object.fromEntries(Object.entries(record).filter(([k]) => k !== "text"))
    : {};
  return type === "image" ? ["img", attrs] : ["a", attrs, String(propOf(record, "text"))];
}
