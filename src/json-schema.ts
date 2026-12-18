// `toJsonSchema`: the props of a block, for an editor's attribute panel. The Markdown inside a block
// has no JSON form, so fragments are left to the atoms.
import {
  metaOf,
  itemSchemaOf,
  nestedOf,
  shapesOf,
  view,
  type ActionView,
  type Atom,
  type AtomView,
  type BlockSchema,
  type Kind,
  type Meta,
  type Prop,
  type Shape,
} from "./model.ts";
import { isRequired, isStandardSchema, jsonSchemaOf } from "./standard.ts";

export interface JsonSchema {
  $schema?: string;
  title?: string;
  description?: string;
  examples?: readonly unknown[];
  /** The keys of a `meta` that JSON Schema has no keyword for, such as `placeholder` and `widget`. */
  "x-meta"?: Record<string, unknown>;
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  enum?: readonly string[];
  default?: unknown;
  format?: string;
  /** `text/markdown` for a `richText()` prop. */
  contentMediaType?: string;
  minLength?: number;
  maxLength?: number;
  /** What each item of an `array` prop is. */
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  const?: unknown;
  /** A `flag`: `true` or `false`, or what its schema reads. */
  anyOf?: JsonSchema[];
  /** One schema per variant. */
  oneOf?: JsonSchema[];
  /** The props of each nested block a fragment claims, by block name. */
  $defs?: Record<string, JsonSchema>;
}

export function toJsonSchema(schema: BlockSchema): JsonSchema {
  const head = { $schema: "https://json-schema.org/draft/2020-12/schema", title: schema.name };
  const nested = new Map<string, JsonSchema>();
  collect(schema, nested);
  return {
    ...head,
    ...bodySchema(schema),
    ...(nested.size === 0 ? {} : { $defs: Object.fromEntries(nested) }),
  };
}

function bodySchema(schema: BlockSchema): JsonSchema {
  return schema.variant
    ? { ...labels(metaOf(schema)), oneOf: shapesOf(schema).map(shapeSchema) }
    : shapeSchema(schema);
}

/** A `meta` in JSON Schema: its three keywords, and every other key under `x-meta`. */
export function labels({ title, description, examples, ...rest }: Meta): JsonSchema {
  return {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(examples === undefined ? {} : { examples }),
    ...(Object.keys(rest).length === 0 ? {} : { "x-meta": rest }),
  };
}

/** The nested blocks and the blocks of list items under a schema, at any depth; a name is described once. */
function collect(schema: BlockSchema, found: Map<string, JsonSchema>): void {
  for (const shape of shapesOf(schema)) {
    for (const fragment of Object.values(shape.fragments ?? {})) {
      const atom = view(fragment);
      const item = itemSchemaOf(atom);
      for (const nested of item ? [item] : nestedOf(atom)) {
        if (found.has(nested.name)) continue;
        found.set(nested.name, { title: nested.name, ...bodySchema(nested) });
        collect(nested, found);
      }
    }
  }
}

function shapeSchema(shape: Shape): JsonSchema {
  const props = Object.entries(shape.props ?? {});
  return {
    ...labels(metaOf(shape)),
    type: "object",
    properties: Object.fromEntries(props.map(([key, prop]) => [key, propSchema(prop)])),
    required: props
      .filter(([, prop]) => (isStandardSchema(prop) ? isRequired(prop) : mustBeWritten(prop)))
      .map(([key]) => key),
  };
}

/** An `array` prop that is not written is an empty list, so only a `minLength` asks for it. */
export function mustBeWritten(prop: Atom<Kind, unknown>): boolean {
  if (prop.optional) return false;
  const { type, pipe = [] } = view(prop);
  const actions: readonly ActionView[] = pipe;
  return (
    type !== "array" || actions.some((one) => one.type === "minLength" && (one.value ?? 0) > 0)
  );
}

export function propSchema(prop: Prop | AtomView): JsonSchema {
  const described = valueSchema(prop);
  return isStandardSchema(prop) ? described : { ...described, ...labels(metaOf(view(prop))) };
}

/** The `minLength` and the `maxLength` of a list, as the two keywords of an array. */
export function itemLimits(atom: AtomView): JsonSchema {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  const limit = (type: string): number | undefined =>
    actions.find((action) => action.type === type)?.value;
  const min = limit("minLength");
  const max = limit("maxLength");
  return {
    ...(min === undefined ? {} : { minItems: min }),
    ...(max === undefined ? {} : { maxItems: max }),
  };
}

function valueSchema(prop: Prop | AtomView): JsonSchema {
  // Only the validator's own library can describe it: the value as it is written, and any value
  // when the library gives no JSON Schema. It may use keywords `JsonSchema` does not list.
  if (isStandardSchema(prop)) return jsonSchemaOf(prop, "input") ?? {};
  const atom = view(prop);
  if (atom.type === "flag" && atom.of) {
    return {
      anyOf: [{ type: "boolean" }, propSchema(atom.of)],
      ...(atom.fallback === undefined ? {} : { default: atom.fallback }),
    };
  }
  if (atom.type === "bound") {
    // What the binding gives, and `reference` for how it is written: as a path into the data.
    return {
      ...(atom.of ? propSchema(atom.of) : {}),
      format: "reference",
      ...(atom.fallback === undefined ? {} : { default: atom.fallback }),
    };
  }
  if (atom.type === "richText") return { type: "string", contentMediaType: "text/markdown" };
  if (atom.type === "array" && atom.item) {
    return {
      type: "array",
      items: propSchema(atom.item),
      ...itemLimits(atom),
      ...(atom.fallback === undefined ? {} : { default: atom.fallback }),
    };
  }
  const out: JsonSchema =
    atom.type === "picklist"
      ? { type: "string", enum: atom.options ?? [] }
      : { type: atom.type === "number" || atom.type === "boolean" ? atom.type : "string" };
  for (const action of atom.pipe ?? []) {
    const { type, value, regex }: ActionView = action;
    if (type === "minLength" && value !== undefined) out.minLength = value;
    if (type === "maxLength" && value !== undefined) out.maxLength = value;
    if (type === "regex" && regex) out.pattern = regex.source;
    if (type === "url") out.format = "uri-reference";
    if (type === "integer") out.type = "integer";
    if (type === "minValue" && value !== undefined) out.minimum = value;
    if (type === "maxValue" && value !== undefined) out.maximum = value;
  }
  if (atom.fallback !== undefined) out.default = atom.fallback;
  return out;
}
