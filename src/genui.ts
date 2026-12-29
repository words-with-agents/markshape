// What `markshape/json-render` and `markshape/openui` share: a block schema as the fields of a
// component, and a component tree as blocks and back.
// Both libraries hold Markdown as a string, so every `richText()` is a string of Markdown here and
// nodes in the block.
import { isRecord, mapValues, own } from "./attrs.ts";
import {
  itemLimits,
  labels,
  mustBeWritten,
  objectSchema,
  propFields,
  propSchema,
  type JsonSchema,
} from "./json-schema.ts";
import { markdown } from "./markdown.ts";
import { metaOf, nestedOf, richProps, view, type AtomView, type BlockSchema } from "./model.ts";
import {
  childrenOf,
  componentOf,
  copyBlock,
  isElement,
  registerBlock,
  soundNodes,
  typeOf,
  withoutNotes,
} from "./nodes.ts";
import { nodesOf, safeParse } from "./parse.ts";
import { stringifyPlain } from "./stringify.ts";
import type { Block, Node } from "./types.ts";
import { blockNode, fragmentNodes, toBlock } from "./write.ts";

/** The component that holds the prose between the blocks, which neither library has a place for. */
export const MARKDOWN = "Markdown";
export const MARKDOWN_DESCRIPTION = "Prose between the components, as Markdown.";
const RICH: JsonSchema = { type: "string", contentMediaType: "text/markdown" };
const STRING: JsonSchema = { type: "string" };
export const MARKDOWN_PROPS: JsonSchema = {
  type: "object",
  properties: { content: RICH },
  required: ["content"],
};
const OBJECT_SCHEMAS = {
  code: {
    type: "object",
    properties: { lang: STRING, meta: STRING, value: STRING },
    required: ["value"],
  },
  link: {
    type: "object",
    properties: { href: STRING, text: STRING, title: STRING },
    required: ["href", "text"],
  },
  image: {
    type: "object",
    properties: { src: STRING, alt: STRING, title: STRING },
    required: ["src", "alt"],
  },
} satisfies Record<string, JsonSchema>;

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
  fragment?: boolean;
  /** Empty for a slot. */
  json: JsonSchema;
  required: boolean;
  /** Set when the field holds components: the nested blocks of a fragment, or the `richText()` body. */
  slot?: { body: boolean; many: boolean; types?: string[] };
}

export type Library = ReadonlyMap<string, BlockSchema>;

/** What a read found, which a partial read of the same source with more after it goes on from. */
export interface Progress<T> {
  /** The lines at the start of the source that more text cannot change. */
  base: string;
  /** What those lines say. */
  value: T;
  /** The nodes of each string of Markdown, as the parser gave them. */
  prose: Map<string, readonly Node[]>;
  /** The blocks of `value`, until a line changes it. */
  found?: Found[];
}

interface Found {
  block: Block;
  nested: Map<number, number>;
}

/** `trail-card` is the component `TrailCard`. */
const componentName = (block: string): string =>
  block
    .split(/[^\dA-Za-z]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");

export const listNames = (names: readonly string[]): string =>
  `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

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
  const fields: Field[] = propFields(schema);
  for (const [key, fragment] of Object.entries(schema.fragments)) {
    const atom = view(fragment);
    const nested = nestedOf(atom);
    const body = atom.type === "richText";
    let slot: Field["slot"];
    if (body || nested.length) {
      const types = body
        ? atom.blocks && [...atom.blocks.map(componentName), MARKDOWN]
        : nested.map((one) => componentName(one.name));
      slot = { body, many: body || atom.type === "array", types };
    }
    fields.push({
      key,
      atom,
      fragment: true,
      slot,
      json: slot ? {} : dataSchema(atom),
      required: !body && mustBeWritten(atom),
    });
  }
  return fields;
}

/** The description of a block, and the JSON Schema of every field that is not a slot. */
export function describe(schema: BlockSchema, fields = fieldsOf(schema)) {
  const { description, ...meta } = metaOf(schema);
  return {
    ...(description !== undefined && { description }),
    props: { ...labels(meta), ...objectSchema(fields.filter((f) => !f.slot)) },
  };
}

/** The example of a block as the props of its component, when it has one. */
export const exampleOf = (schema: BlockSchema, fields: Field[]) =>
  isRecord(schema.example) ? valuesOf(fields, schema.example, print) : undefined;

const partsSchema = (shape: Readonly<Record<string, AtomView>> = {}) =>
  objectSchema(
    Object.entries(shape).map(([key, part]) => ({
      key,
      json: dataSchema(part),
      required: !part.optional,
    })),
  );

/** A fragment as the data `write` takes for it, with a string of Markdown where that has nodes. */
const dataSchema = (atom: AtomView): JsonSchema => ({
  ...valueSchema(atom),
  ...labels(metaOf(atom)),
});

function valueSchema(atom: AtomView): JsonSchema {
  const fixed = own(OBJECT_SCHEMAS, atom.type);
  if (fixed) return fixed;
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
      return partsSchema(atom.shape);
    case "table": {
      const row = partsSchema(atom.columns);
      return !atom.rest
        ? { type: "array", items: row, ...itemLimits(atom) }
        : {
            type: "object",
            properties: {
              headers: { type: "array", items: STRING },
              rows: {
                type: "array",
                items: { ...row, properties: { ...row.properties, rest: { type: "object" } } },
              },
            },
            required: ["headers", "rows"],
          };
    }
    default:
      return propSchema(atom);
  }
}

/** Turns the Markdown of a value from a string into nodes, or back. `inline` is one line of it. */
type Rich = (value: unknown, inline: boolean) => unknown;
const reader = /* @__PURE__ */ markdown({ name: "" });
const parser =
  (prose: Progress<unknown>["prose"], previous: Progress<unknown>["prose"]): Rich =>
  (value, inline) => {
    if (typeof value !== "string") return value;
    const read = prose.get(value) ?? previous.get(value) ?? reader.read(value)[0]?.children ?? [];
    prose.set(value, read);
    // A copy each time, because `ids` tells two equal texts apart by their nodes.
    const nodes = read.map(withoutNotes);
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
  fields: Field[],
  data: Record<string, unknown>,
  rich: Rich,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { key, atom, slot } of fields) {
    const value = own(data, key);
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
  return mapValues(value, (one, key) => {
    const part = own(shape, key) ?? rest;
    return part ? convert(view(part), one, rich, true) : one;
  });
}

function convert(atom: AtomView, value: unknown, rich: Rich, inline: boolean): unknown {
  const part = atom.part && view(atom.part);
  const each = (fn: (item: unknown) => unknown): unknown =>
    Array.isArray(value) ? value.map(fn) : value;
  switch (atom.type) {
    case "richText":
      return rich(value, inline);
    case "quote":
      return rich(value, false);
    case "heading":
    case "paragraph":
      return part ? convert(part, value, rich, true) : value;
    case "list":
      return part?.schema
        ? each((item) => (isRecord(item) ? valuesOf(fieldsOf(part.schema!), item, rich) : item))
        : each((item) => (part ? convert(part, item, rich, true) : item));
    case "array":
      return each((one) => (atom.item ? convert(view(atom.item), one, rich, inline) : one));
    case "entry":
      return shaped(atom.shape, value, rich);
    case "table": {
      if (!atom.rest) return each((row) => shaped(atom.columns, row, rich));
      if (!isRecord(value) || !Array.isArray(value.rows)) return value;
      return {
        ...value,
        rows: value.rows.map((row: unknown) => {
          const named = shaped(atom.columns, row, rich);
          return isRecord(named)
            ? { ...named, rest: shaped({}, named.rest, rich, atom.rest) }
            : named;
        }),
      };
    }
    default:
      return value;
  }
}

// A later patch changes the lists and records of a spec in place, and a caller those of a block.
const copy = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(copy) : isRecord(value) ? mapValues(value, copy) : value;

// The key of each `Markdown` element, by the first node its content gave, so `write` gives it back.
// Parsed Markdown starts with a block element, never with a bare string.
const ids = new WeakMap<object, string>();

/** The block a tree stands for, then every block nested in it, in document order. */
export function toBlocks(element: Element, library: Library, progress: Progress<unknown>): Block[] {
  // Only keep prose still used by this tree. Speculative reads own their new map.
  const previous = progress.prose;
  progress.prose = new Map();
  const parse = parser(progress.prose, previous);
  const found: Found[] = [];
  const fieldsByType = new Map<string, Field[]>();
  const walk = (el: Element): void => {
    const schema = library.get(el.type);
    if (!schema) throw new TypeError(`No block is the component ${el.type}.`);
    const fields = fieldsByType.get(el.type) ?? fieldsOf(schema);
    fieldsByType.set(el.type, fields);
    const values = valuesOf(fields, el.props, parse);
    // `toBlock` leaves out a default and names the bound props. A `richText()` prop is still its
    // line of Markdown there, and an adapter gives nodes.
    const written = toBlock(
      schema,
      Object.fromEntries(
        fields
          .filter(({ key, fragment }) => !fragment && own(el.props, key) !== null)
          .map(({ key }) => [key, copy(own(el.props, key))]),
      ),
    );
    for (const key of richProps([schema], schema.name)) {
      if (Object.hasOwn(written.props, key)) written.props[key] = own(values, key);
    }
    const bound = { ...written.bound, ...el.bound };
    const children: Node[] = [];
    const block: Block = {
      name: schema.name,
      props: { ...(el.id !== undefined && { id: el.id }), ...written.props },
      children,
      ...(el.open && { open: true }),
      ...(Object.keys(bound).length > 0 && { bound }),
      ...(el.unbound && { unbound: el.unbound }),
    };
    const nested = new Map<number, number>();
    found.push({ block, nested });
    for (const { key, atom, fragment, slot } of fields) {
      if (!fragment || !atom) continue;
      if (!slot) {
        const val = own(values, key);
        if (val !== undefined) children.push(...fragmentNodes(atom, val));
        continue;
      }
      for (const child of own(el.slots, key) ?? []) {
        if (child.type !== MARKDOWN) {
          nested.set(children.length, found.length);
          // Reserve the position until each caller has its own nested blocks.
          children.push("");
          walk(child);
          continue;
        }
        const nodes = soundNodes(parse(child.props.content, false));
        if (nodes[0] !== undefined && isElement(nodes[0]) && child.id !== undefined)
          ids.set(nodes[0], child.id);
        children.push(...nodes);
      }
    }
  };
  walk(element);
  progress.found = found;
  return blocksOf(found);
}

/** Each result owns its component nodes and their registrations. */
export function blocksOf(found: readonly Found[]): Block[] {
  const blocks = found.map(({ block }) => copyBlock(block));
  // Children follow their parent in document order, so build their nodes first.
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i]!;
    for (const [position, node] of block.children.entries()) {
      if (typeof node === "string") continue;
      // SAFETY: copy preserves every tuple position, attribute key and primitive in the node.
      const cloned = copy(node) as Node;
      const id = ids.get(node);
      if (id !== undefined && isElement(cloned)) ids.set(cloned, id);
      block.children[position] = cloned;
    }
    for (const [position, index] of found[i]!.nested) {
      const child = blocks[index]!;
      const node = blockNode({ ...child, props: mapValues(child.props, copy) });
      registerBlock(node, child);
      block.children[position] = node;
    }
    for (const [key, value] of Object.entries(block.props)) {
      if (typeof value === "object") block.props[key] = copy(value);
    }
  }
  return blocks;
}

/** Reserve ids first so a generated key cannot take the id of a later sibling. */
export function elementKeys(root: Element) {
  const owners = new Map<string, Element>();
  const reserve = (el: Element): void => {
    if (el.id !== undefined && !owners.has(el.id)) owners.set(el.id, el);
    for (const children of Object.values(el.slots)) children.forEach(reserve);
  };
  reserve(root);
  const counts = new Map<string, number>();
  return (el: Element, preferred: string | undefined, prefix: string): string => {
    if (preferred !== undefined && (!owners.has(preferred) || owners.get(preferred) === el)) {
      owners.set(preferred, el);
      return preferred;
    }
    let count = (counts.get(prefix) ?? 0) + 1;
    while (owners.has(prefix + count)) count++;
    counts.set(prefix, count);
    const key = prefix + count;
    owners.set(key, el);
    return key;
  };
}

/** The tree of a block: what `safeParse` reads from it, with each nested block as a component of its own. */
export function toElement(block: Block, library: Library): Element {
  const type = componentName(block.name);
  const schema = library.get(type);
  if (!schema) {
    throw new TypeError(
      `The block ${block.name} is not one of ${[...library.values()].map((o) => o.name).join(", ")}.`,
    );
  }
  const { output } = safeParse(schema, block);
  const data: Record<string, unknown> = isRecord(output) ? output : {};
  const { id, ...written } = block.props;
  const fields = fieldsOf(schema);
  const props = valuesOf(fields, data, print);
  const slots: Record<string, Element[]> = {};
  for (const { key, fragment, slot } of fields) {
    // A default the block does not write stays out of the component too.
    if (!fragment && !Object.hasOwn(written, key) && own(block.bound, key) === undefined)
      delete props[key];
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
