// What `markshape/json-render` and `markshape/openui` share: a block schema as the fields of a
// component, and a component tree as blocks and back. Both libraries hold Markdown as a string, so
// every `richText()` is a string of Markdown here and nodes in the block.
import { isRecord } from "./attrs.ts";
import { itemLimits, labels, mustBeWritten, propSchema, type JsonSchema } from "./json-schema.ts";
import { markdown } from "./markdown.ts";
import { metaOf, nestedOf, richProps, view, type AtomView, type BlockSchema } from "./model.ts";
import {
  childrenOf,
  componentOf,
  isElement,
  registerBlock,
  soundNodes,
  typeOf,
  withoutNotes,
} from "./nodes.ts";
import { nodesOf, safeParse } from "./parse.ts";
import { isRequired, isStandardSchema } from "./standard.ts";
import { stringifyPlain } from "./stringify.ts";
import type { Block, Node } from "./types.ts";
import { blockNode, fragmentNodes, propOf, toBlock } from "./write.ts";

/** The component that holds the prose between the blocks, which neither library has a place for. */
export const MARKDOWN = "Markdown";
export const MARKDOWN_DESCRIPTION = "Prose between the components, as Markdown.";

const RICH: JsonSchema = { type: "string", contentMediaType: "text/markdown" };
const STRING: JsonSchema = { type: "string" };

/** One component of a tree: its own values in `props`, and the components inside it by field. */
export interface Element {
  type: string;
  /** The key of a json-render element, or the name of an OpenUI statement. It is the block's `id` prop. */
  id?: string;
  props: Record<string, unknown>;
  slots: Record<string, Element[]>;
  open?: boolean;
  bound?: Record<string, string>;
  unbound?: Record<string, string>;
}

/** Something in a source the adapter could not turn into a block. `read` leaves it out. */
export interface AdapterError {
  code: string;
  message: string;
  /** The key of the element, or the name of the statement. */
  element?: string;
}

/** A prop or a fragment of a block, as one field of its component. */
export interface Field {
  key: string;
  /** Left out for a prop that another library's validator reads. */
  atom?: AtomView;
  fragment: boolean;
  /** Empty for a slot. */
  json: JsonSchema;
  required: boolean;
  /** Set when the field holds components: the nested blocks of a fragment, or the `richText()` body. */
  slot?: { body: boolean; many: boolean; types?: string[] };
}

export type Library = ReadonlyMap<string, BlockSchema>;

/** `trail-card` is the component `TrailCard`. */
function componentName(block: string): string {
  return block
    .split(/[^\dA-Za-z]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

/** The blocks by component name, with the blocks nested in them. */
export function libraryOf(blocks: readonly BlockSchema[]): Library {
  const library = new Map<string, BlockSchema>();
  const add = (schema: BlockSchema): void => {
    const name = componentName(schema.name);
    if (library.get(name) === schema) return;
    if (schema.variant) {
      throw new TypeError(
        `${schema.name} has variants, and a component has one set of props. Write one block per shape.`,
      );
    }
    if (name === MARKDOWN || library.has(name)) {
      throw new TypeError(
        `Two components would be named ${name}: ${name === MARKDOWN ? "the prose between the blocks" : `the block ${library.get(name)?.name}`} and the block ${schema.name}. Rename the block.`,
      );
    }
    library.set(name, schema);
    for (const fragment of Object.values(schema.fragments)) nestedOf(view(fragment)).forEach(add);
  };
  blocks.forEach(add);
  return library;
}

/** The props of a block, then its fragments. */
export function fieldsOf(schema: BlockSchema): Field[] {
  const fields: Field[] = [];
  for (const [key, prop] of Object.entries(schema.props)) {
    fields.push(
      isStandardSchema(prop)
        ? { key, fragment: false, json: propSchema(prop), required: isRequired(prop) }
        : {
            key,
            atom: view(prop),
            fragment: false,
            json: propSchema(prop),
            required: mustBeWritten(prop),
          },
    );
  }
  for (const [key, fragment] of Object.entries(schema.fragments)) {
    const atom = view(fragment);
    const nested = nestedOf(atom);
    const field = { key, atom, fragment: true };
    if (atom.type === "richText") {
      const types = atom.blocks && [...atom.blocks.map(componentName), MARKDOWN];
      fields.push({
        ...field,
        json: {},
        required: false,
        slot: { body: true, many: true, ...(types && { types }) },
      });
    } else if (nested.length > 0) {
      fields.push({
        ...field,
        json: {},
        required: mustBeWritten(atom),
        slot: {
          body: false,
          many: atom.type === "array",
          types: nested.map((one) => componentName(one.name)),
        },
      });
    } else {
      fields.push({ ...field, json: dataSchema(atom), required: mustBeWritten(atom) });
    }
  }
  return fields;
}

/** The description of a block, and the JSON Schema of every field that is not a slot. */
export function describe(schema: BlockSchema): { description?: string; props: JsonSchema } {
  const { description, ...meta } = metaOf(schema);
  const fields = fieldsOf(schema).filter((field) => !field.slot);
  return {
    ...(description !== undefined && { description }),
    props: {
      ...labels(meta),
      type: "object",
      properties: Object.fromEntries(fields.map((field) => [field.key, field.json])),
      required: fields.filter((field) => field.required).map((field) => field.key),
    },
  };
}

export const MARKDOWN_PROPS: JsonSchema = {
  type: "object",
  properties: { content: RICH },
  required: ["content"],
};

/** The example of a block as the props of its component, when it has one. */
export function exampleOf(schema: BlockSchema): Record<string, unknown> | undefined {
  return isRecord(schema.example) ? valuesOf(schema, schema.example, print) : undefined;
}

function object(shape: Readonly<Record<string, AtomView>>): JsonSchema {
  const parts = Object.entries(shape);
  return {
    type: "object",
    properties: Object.fromEntries(parts.map(([key, part]) => [key, dataSchema(part)])),
    required: parts.filter(([, part]) => !part.optional).map(([key]) => key),
  };
}

/** A fragment as the data `write` takes for it, with a string of Markdown where that has nodes. */
function dataSchema(atom: AtomView): JsonSchema {
  return { ...valueSchema(atom), ...labels(metaOf(atom)) };
}

function valueSchema(atom: AtomView): JsonSchema {
  const part = atom.part && view(atom.part);
  switch (atom.type) {
    case "richText":
    case "quote":
      return RICH;
    case "heading":
    case "paragraph":
      return part ? dataSchema(part) : RICH;
    case "list":
      return {
        type: "array",
        items: part?.schema ? describe(part.schema).props : part ? dataSchema(part) : RICH,
        ...itemLimits(atom),
      };
    case "array":
      return {
        type: "array",
        items: atom.item ? dataSchema(view(atom.item)) : {},
        ...itemLimits(atom),
      };
    case "entry":
      return object(atom.shape ?? {});
    case "table": {
      const row = object(atom.columns ?? {});
      if (!atom.rest) return { type: "array", items: row, ...itemLimits(atom) };
      const rest: JsonSchema = { type: "object" };
      return {
        type: "object",
        properties: {
          headers: { type: "array", items: STRING },
          rows: { type: "array", items: { ...row, properties: { ...row.properties, rest } } },
        },
        required: ["headers", "rows"],
      };
    }
    case "code":
      return {
        type: "object",
        properties: { lang: STRING, meta: STRING, value: STRING },
        required: ["value"],
      };
    case "link":
      return {
        type: "object",
        properties: { href: STRING, text: STRING, title: STRING },
        required: ["href", "text"],
      };
    case "image":
      return {
        type: "object",
        properties: { src: STRING, alt: STRING, title: STRING },
        required: ["src", "alt"],
      };
    default:
      return propSchema(atom);
  }
}

/** Turns the Markdown of a value from a string into nodes, or back. `inline` is one line of it. */
type Rich = (value: unknown, inline: boolean) => unknown;

const reader = /* @__PURE__ */ markdown({ name: "" });

const parse: Rich = (value, inline) => {
  if (typeof value !== "string") return value;
  const nodes = (reader.read(value)[0]?.children ?? []).map(withoutNotes);
  if (!inline) return nodes;
  const [line, ...rest] = nodes;
  // One line of Markdown is one paragraph. Anything else stays the text it was written as.
  return line !== undefined && typeOf(line) === "paragraph" && rest.length === 0
    ? childrenOf(line)
    : value;
};

const print: Rich = (value) => (Array.isArray(value) ? stringifyPlain(soundNodes(value)) : value);

/** The props and the data fragments of a block, each `richText()` in them through `rich`. */
function valuesOf(
  schema: BlockSchema,
  data: Record<string, unknown>,
  rich: Rich,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { key, atom, slot } of fieldsOf(schema)) {
    const value = propOf(data, key);
    // OpenUI writes `null` where an argument is left out.
    if (slot || value === undefined || value === null) continue;
    out[key] = atom ? convert(atom, value, rich, true) : value;
  }
  return out;
}

function shaped(
  shape: Readonly<Record<string, AtomView>> | undefined,
  value: unknown,
  rich: Rich,
  rest?: AtomView,
): unknown {
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => {
      const part = propOf(shape, key) ?? rest;
      return [key, part ? convert(view(part), one, rich, true) : one];
    }),
  );
}

function convert(atom: AtomView, value: unknown, rich: Rich, inline: boolean): unknown {
  const part = atom.part && view(atom.part);
  const each = (one: (item: unknown) => unknown): unknown =>
    Array.isArray(value) ? value.map(one) : value;
  switch (atom.type) {
    case "richText":
      return rich(value, inline);
    case "quote":
      return rich(value, false);
    case "heading":
    case "paragraph":
      return part ? convert(part, value, rich, true) : value;
    case "list": {
      const schema = part?.schema;
      if (schema) return each((item) => (isRecord(item) ? valuesOf(schema, item, rich) : item));
      return each((item) => (part ? convert(part, item, rich, true) : item));
    }
    case "array": {
      const item = atom.item && view(atom.item);
      return each((one) => (item ? convert(item, one, rich, inline) : one));
    }
    case "entry":
      return shaped(atom.shape, value, rich);
    case "table": {
      const { columns, rest } = atom;
      if (!rest) return each((row) => shaped(columns, row, rich));
      if (!isRecord(value) || !Array.isArray(value.rows)) return value;
      const rows = value.rows.map((row: unknown) => {
        const named = shaped(columns, row, rich);
        return isRecord(named) ? { ...named, rest: shaped({}, named.rest, rich, rest) } : named;
      });
      return { ...value, rows };
    }
    default:
      return value;
  }
}

// The key of each `Markdown` element, by the first node its content gave, so `write` gives it back.
// Parsed Markdown starts with a block element, never with a bare string.
const ids = new WeakMap<object, string>();

/** The block a tree stands for, then every block nested in it, in document order. */
export function toBlocks(element: Element, library: Library): Block[] {
  const found: Block[] = [];
  blockOf(element, library, found);
  return found;
}

function blockOf(element: Element, library: Library, found: Block[]): Block {
  const schema = library.get(element.type);
  if (!schema) throw new TypeError(`No block is the component ${element.type}.`);
  const fields = fieldsOf(schema);
  const values = valuesOf(schema, element.props, parse);
  // `toBlock` leaves out a default and names the bound props. A `richText()` prop is still its
  // line of Markdown there, and an adapter gives nodes.
  const written = toBlock(
    schema,
    Object.fromEntries(
      fields
        .filter(({ key, fragment }) => !fragment && propOf(element.props, key) !== null)
        .map(({ key }) => [key, propOf(element.props, key)]),
    ),
  );
  for (const key of richProps([schema], schema.name)) {
    if (Object.hasOwn(written.props, key)) written.props[key] = propOf(values, key);
  }
  const bound = { ...written.bound, ...element.bound };
  const children: Node[] = [];
  const block: Block = {
    name: schema.name,
    props: { ...(element.id !== undefined && { id: element.id }), ...written.props },
    children,
    ...(element.open && { open: true }),
    ...(Object.keys(bound).length > 0 && { bound }),
    ...(element.unbound && { unbound: element.unbound }),
  };
  found.push(block);
  for (const { key, atom, fragment, slot } of fields) {
    if (!fragment || !atom) continue;
    if (!slot) {
      const value = propOf(values, key);
      if (value !== undefined) children.push(...fragmentNodes(atom, value));
      continue;
    }
    for (const child of propOf(element.slots, key) ?? []) {
      if (child.type !== MARKDOWN) {
        const nested = blockOf(child, library, found);
        const node = blockNode(nested);
        // `bound` is not in the attributes, so `elementsOf` finds it through the block.
        registerBlock(node, nested);
        children.push(node);
        continue;
      }
      const nodes = soundNodes(parse(child.props.content, false));
      const [first] = nodes;
      if (first !== undefined && isElement(first) && child.id !== undefined)
        ids.set(first, child.id);
      children.push(...nodes);
    }
  }
  return block;
}

/** Reserve ids first so a generated key cannot take the id of a later sibling. */
export function elementKeys(root: Element) {
  const owners = new Map<string, Element>();
  const reserve = (element: Element): void => {
    if (element.id !== undefined && !owners.has(element.id)) owners.set(element.id, element);
    for (const children of Object.values(element.slots)) children.forEach(reserve);
  };
  reserve(root);

  const counts = new Map<string, number>();
  return (element: Element, preferred: string | undefined, prefix: string): string => {
    if (preferred !== undefined && (!owners.has(preferred) || owners.get(preferred) === element)) {
      owners.set(preferred, element);
      return preferred;
    }
    let count = (counts.get(prefix) ?? 0) + 1;
    while (owners.has(prefix + count)) count++;
    counts.set(prefix, count);
    const key = prefix + count;
    owners.set(key, element);
    return key;
  };
}

/** The tree of a block: what `safeParse` reads from it, with each nested block as a component of its own. */
export function toElement(block: Block, library: Library): Element {
  const type = componentName(block.name);
  const schema = library.get(type);
  if (!schema) {
    throw new TypeError(
      `The block ${block.name} is not one of ${[...library.values()].map((one) => one.name).join(", ")}.`,
    );
  }
  const { output } = safeParse(schema, block);
  const data: Record<string, unknown> = isRecord(output) ? output : {};
  const { id, ...written } = block.props;
  const props = valuesOf(schema, data, print);
  const slots: Record<string, Element[]> = {};
  for (const { key, fragment, slot } of fieldsOf(schema)) {
    // A default the block does not write stays out of the component too.
    if (!fragment && !Object.hasOwn(written, key)) delete props[key];
    if (slot) slots[key] = elementsOf(nodesOf(data, key), library);
  }
  return {
    type,
    ...(typeof id === "string" && { id }),
    props,
    slots,
    ...(block.bound && { bound: block.bound }),
    ...(block.unbound && { unbound: block.unbound }),
  };
}

/** The nested blocks among `nodes` as components, and each run of anything else as one `Markdown`. */
function elementsOf(nodes: readonly Node[], library: Library): Element[] {
  const out: Element[] = [];
  let run: Node[] = [];
  const flush = (): void => {
    const [first] = run;
    if (!first) return;
    const id = isElement(first) ? ids.get(first) : undefined;
    out.push({
      type: MARKDOWN,
      ...(id !== undefined && { id }),
      props: { content: stringifyPlain(run) },
      slots: {},
    });
    run = [];
  };
  for (const node of nodes) {
    if (isElement(node) && typeOf(node) === "block") {
      const block = componentOf(node);
      if (library.has(componentName(block.name))) {
        flush();
        out.push(toElement(block, library));
        continue;
      }
    }
    if (isElement(node) && ids.has(node)) flush();
    run.push(node);
  }
  flush();
  return out;
}
