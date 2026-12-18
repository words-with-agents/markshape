// `toJsonSchema`: the props of a block, for an editor's attribute panel. The Markdown inside a block
// has no JSON form, so fragments are left to the atoms.
import {
  shapesOf,
  view,
  type ActionView,
  type BlockSchema,
  type Prop,
  type Shape,
} from "./model.ts";
import { isPromiseLike, isStandardSchema } from "./standard.ts";

export interface JsonSchema {
  $schema?: string;
  title?: string;
  description?: string;
  type?: "object" | "string" | "number" | "integer" | "boolean";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  enum?: readonly string[];
  default?: unknown;
  format?: string;
  minLength?: number;
  maxLength?: number;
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
  return schema.variant ? { oneOf: shapesOf(schema).map(shapeSchema) } : shapeSchema(schema);
}

/** The nested blocks under a schema, at any depth; a name is described once. */
function collect(schema: BlockSchema, found: Map<string, JsonSchema>): void {
  for (const shape of shapesOf(schema)) {
    for (const fragment of Object.values(shape.fragments ?? {})) {
      const nested = view(fragment).schema;
      if (!nested || found.has(nested.name)) continue;
      found.set(nested.name, { title: nested.name, ...bodySchema(nested) });
      collect(nested, found);
    }
  }
}

function shapeSchema(shape: Shape): JsonSchema {
  const props = Object.entries(shape.props ?? {});
  return {
    ...(shape.description === undefined ? {} : { description: shape.description }),
    type: "object",
    properties: Object.fromEntries(props.map(([key, prop]) => [key, propSchema(prop)])),
    required: props.filter(([, prop]) => isRequired(prop)).map(([key]) => key),
  };
}

function isRequired(prop: Prop): boolean {
  if (!isStandardSchema(prop)) return prop.optional !== true;
  // Another library's validator does not say whether it is optional, so it is asked about nothing.
  const result = prop["~standard"].validate(undefined);
  return isPromiseLike(result) || result.issues !== undefined;
}

function propSchema(prop: Prop): JsonSchema {
  // Only the validator's own library can describe it, so any value is allowed here.
  if (isStandardSchema(prop)) return {};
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
  const out: JsonSchema =
    atom.type === "picklist"
      ? { type: "string", enum: atom.options ?? [] }
      : { type: atom.type === "number" || atom.type === "boolean" ? atom.type : "string" };
  for (const action of atom.pipe ?? []) {
    const { type, value, regex }: ActionView = action;
    if (type === "minLength" && value !== undefined) out.minLength = value;
    if (type === "maxLength" && value !== undefined) out.maxLength = value;
    if (type === "pattern" && regex) out.pattern = regex.source;
    if (type === "url") out.format = "uri-reference";
    if (type === "integer") out.type = "integer";
    if (type === "minValue" && value !== undefined) out.minimum = value;
    if (type === "maxValue" && value !== undefined) out.maximum = value;
  }
  if (atom.fallback !== undefined) out.default = atom.fallback;
  return out;
}
