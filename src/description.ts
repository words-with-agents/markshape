// `toDescription` and `fromDescription`: a block schema as plain JSON, and back. The description is
// a draft (`spec/block-description.md`): it holds the schema's own data, so a tool that is not
// written in TypeScript can read, show and edit a block. A function is not data, so a `check` is
// named and `partial` says so.
import {
  array,
  boolean,
  bound,
  code,
  entry,
  flag,
  heading,
  image,
  integer,
  link,
  list,
  maxLength,
  maxValue,
  maxWords,
  meta,
  minLength,
  minValue,
  missing,
  number,
  optional,
  paragraph,
  picklist,
  pipe,
  quote,
  regex,
  richText,
  string,
  table,
  text,
  url,
} from "./atoms.ts";
import { block, frontmatter, variant } from "./block.ts";
import type {
  Action,
  ActionView,
  Atom,
  AtomView,
  BlockSchema,
  Kind,
  Meta,
  Prop,
  Shape,
} from "./model.ts";
import { isRequired, isStandardSchema, jsonSchemaOf, type StandardSchemaV1 } from "./standard.ts";

/** The version of the description. 0 is a draft: it may change in any release. */
export const DESCRIPTION_VERSION = 0;

/** An atom as data: its `type`, its options, and `optional`, `fallback` and `pipe` when it has them. */
export interface AtomDescription {
  type: string;
  optional?: true;
  fallback?: unknown;
  pipe?: ActionDescription[];
  name?: string;
  /** The name of an enclosing block, for a block that holds itself. */
  ref?: string;
  options?: string[];
  separator?: string;
  depth?: 1 | 2 | 3 | 4 | 5 | 6;
  ordered?: boolean;
  lang?: string[];
  blocks?: string[];
  required?: boolean;
  jsonSchema?: Record<string, unknown>;
  part?: AtomDescription;
  rest?: AtomDescription;
  of?: AtomDescription | AtomDescription[];
  shape?: Record<string, AtomDescription>;
  columns?: Record<string, AtomDescription>;
  [option: string]: unknown;
}

/** A step of a pipe as data. A `check` has an `id` and a `fix` and no function. */
export interface ActionDescription {
  type: string;
  value?: number;
  source?: string;
  flags?: string;
  fix?: string;
  id?: string;
  meta?: Meta;
  [option: string]: unknown;
}

/** One shape of a block: what `block` takes, as data. */
export interface ShapeDescription {
  title?: string;
  description?: string;
  props?: Record<string, AtomDescription>;
  fragments?: Record<string, AtomDescription>;
  slots?: string[];
  sections?: string[];
  loose?: true;
  example?: unknown;
  pipe?: ActionDescription[];
}

/** A block, or a nested one: the shape, or `variant` with the shapes it picks from. */
export interface BlockBody extends ShapeDescription {
  name: string;
  /** `frontmatter` for a schema that reads the props and ignores the Markdown. */
  type?: "frontmatter";
  variant?: { key: string; shapes: ShapeDescription[] };
}

export interface BlockDescription extends BlockBody {
  /** The version. 0 is a draft. */
  markshape: 0;
  /** Every nested block named below, once, by name. */
  blocks?: Record<string, BlockBody>;
  /** Something could not be described as data, so a check run from this document is weaker. */
  partial?: true;
}

interface Walk {
  blocks: Record<string, BlockBody>;
  partial: boolean;
}

export function toDescription(schema: BlockSchema): BlockDescription {
  const walk: Walk = { blocks: {}, partial: false };
  const body = bodyOf(schema, walk);
  return {
    markshape: DESCRIPTION_VERSION,
    ...body,
    ...(Object.keys(walk.blocks).length === 0 ? {} : { blocks: walk.blocks }),
    ...(walk.partial ? { partial: true as const } : {}),
  };
}

function bodyOf(schema: BlockSchema, walk: Walk): BlockBody {
  const head = {
    name: schema.name,
    ...(schema.type === "frontmatter" ? { type: schema.type } : {}),
  };
  if (!schema.variant) return { ...head, ...shapeOf(schema, walk) };
  return {
    ...head,
    variant: {
      key: schema.variant.key,
      shapes: schema.variant.shapes.map((shape) => shapeOf(shape, walk)),
    },
    ...pipeOf(schema, walk),
  };
}

function shapeOf(shape: Shape, walk: Walk): ShapeDescription {
  return {
    ...(shape.title === undefined ? {} : { title: shape.title }),
    ...(shape.description === undefined ? {} : { description: shape.description }),
    props: mapValues(shape.props ?? {}, (prop) => propOf(prop, walk)),
    fragments: mapValues(shape.fragments ?? {}, (fragment) => atomOf(fragment, walk)),
    ...(shape.slots === undefined ? {} : { slots: [...shape.slots] }),
    ...(shape.sections === undefined ? {} : { sections: [...shape.sections] }),
    ...(shape.loose === true ? { loose: true as const } : {}),
    ...(shape.example === undefined ? {} : { example: shape.example }),
    ...pipeOf(shape, walk),
  };
}

function pipeOf(owner: Pick<Shape, "pipe">, walk: Walk): { pipe?: ActionDescription[] } {
  return owner.pipe?.length ? { pipe: actionsOf(owner.pipe, walk) } : {};
}

/** A nested block is described once, under its name, and the atoms that claim it point to it. */
function refOf(schema: BlockSchema, walk: Walk): { type: "block"; name: string } {
  if (!Object.hasOwn(walk.blocks, schema.name)) {
    // A placeholder first, so a block that names itself ends the walk.
    walk.blocks[schema.name] = { name: schema.name };
    walk.blocks[schema.name] = bodyOf(schema, walk);
  }
  return { type: "block", name: schema.name };
}

function propOf(prop: Prop, walk: Walk): AtomDescription {
  if (!isStandardSchema(prop)) return atomOf(prop, walk);
  // Only the validator's own library can say what it takes.
  walk.partial = true;
  const jsonSchema = jsonSchemaOf(prop, "input");
  return { type: "standard", required: isRequired(prop), ...(jsonSchema ? { jsonSchema } : {}) };
}

function atomOf(value: Atom<Kind, unknown> | BlockSchema, walk: Walk): AtomDescription {
  if ("~standard" in value) return refOf(value, walk);
  const atom: AtomView = value;
  const out: AtomDescription = { type: atom.type };
  // An optional nested block is the fragment of that block with `optional` set.
  if (atom.type === "block" && atom.schema) out.name = refOf(atom.schema, walk).name;
  if (atom.ref !== undefined) out.ref = atom.ref;
  if (atom.type === "array") {
    if (atom.item) out.of = atomOf(atom.item, walk);
    else if (atom.schemas) out.of = atom.schemas.map((schema) => refOf(schema, walk));
    else if (atom.schema) out.of = refOf(atom.schema, walk);
  }
  if (atom.part) out.part = atomOf(atom.part, walk);
  if (atom.rest) out.rest = atomOf(atom.rest, walk);
  if (atom.type !== "array" && atom.of) out.of = atomOf(atom.of, walk);
  if (atom.shape) out.shape = mapValues(atom.shape, (part) => atomOf(part, walk));
  if (atom.columns) out.columns = mapValues(atom.columns, (part) => atomOf(part, walk));
  if (atom.pipe) out.pipe = actionsOf(atom.pipe, walk);
  const { options, separator, depth, ordered, lang, blocks, fallback } = atom;
  Object.assign(
    out,
    Object.fromEntries(
      Object.entries({ options, separator, depth, ordered, lang, blocks, fallback }).filter(
        ([, option]) => option !== undefined,
      ),
    ),
    atom.optional ? { optional: true } : {},
  );
  return out;
}

function actionsOf(actions: readonly Action<never>[], walk: Walk): ActionDescription[] {
  return actions.map((action: ActionView): ActionDescription => {
    const { type, value, regex: pattern, fix, id, meta: labels } = action;
    if (type === "meta") return { type, meta: labels };
    // A function is not data: a `check` is named by its `id` and its `fix`, and a `fix` that is a
    // function is left out.
    if (type === "check" || typeof fix === "function") walk.partial = true;
    return {
      type,
      ...(value === undefined ? {} : { value }),
      ...(pattern ? { source: pattern.source, flags: pattern.flags } : {}),
      ...(typeof fix === "string" ? { fix } : {}),
      ...(id === undefined ? {} : { id }),
    };
  });
}

function mapValues<T, U>(
  record: Readonly<Record<string, T>>,
  map: (value: T) => U,
): Record<string, U> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value)]));
}

/**
 * The schema of a description. It reads Markdown as the original does, except that a `check` is not
 * data and is not rebuilt, and a prop that a validator of another library read takes any value, and
 * is required when it was. An unknown atom type reads as `richText()`, as the draft says.
 */
export function fromDescription(description: BlockDescription): BlockSchema {
  const built = new Map<string, BlockSchema>();
  const resolve = (name: string): BlockSchema => {
    const known = built.get(name);
    if (known) return known;
    const body =
      name === description.name
        ? description
        : description.blocks && Object.hasOwn(description.blocks, name)
          ? description.blocks[name]
          : undefined;
    if (!body) {
      throw new TypeError(
        `The description names a nested block "${name}" that its \`blocks\` does not hold. Add it there.`,
      );
    }
    const schema = schemaOf(body, resolve);
    built.set(name, schema);
    return schema;
  };
  return resolve(description.name);
}

type Resolve = (name: string) => BlockSchema;

/**
 * A description is data from outside, so what a constructor's generic output would be is not known
 * here. Each use names the type the draft gives that field, or `never` where any output fits.
 */
function cast(value: unknown): never {
  // SAFETY: see above; the draft's JSON Schema is what a producer is held to.
  return value as never;
}

function schemaOf(body: BlockBody, resolve: Resolve): BlockSchema {
  const actions = actionsFrom(body.pipe);
  const schema =
    body.type === "frontmatter"
      ? frontmatter(propsFrom(body, resolve), body.loose ? { loose: true } : undefined)
      : block(
          body.name,
          body.variant
            ? variant(
                body.variant.key,
                body.variant.shapes.map((shape) => shapeFrom(shape, resolve)),
              )
            : shapeFrom(body, resolve),
        );
  return actions.length === 0 ? schema : pipe(schema, ...actions.map(cast));
}

function propsFrom(shape: ShapeDescription, resolve: Resolve): Record<string, Prop> {
  return mapValues(shape.props ?? {}, (prop) =>
    prop.type === "standard" ? standardFrom(prop) : cast(atomFrom(prop, resolve)),
  );
}

function shapeFrom(shape: ShapeDescription, resolve: Resolve): Shape {
  const actions = actionsFrom(shape.pipe);
  return {
    ...(shape.title === undefined ? {} : { title: shape.title }),
    ...(shape.description === undefined ? {} : { description: shape.description }),
    props: propsFrom(shape, resolve),
    fragments: mapValues(shape.fragments ?? {}, (fragment) => cast(atomFrom(fragment, resolve))),
    ...(shape.slots === undefined ? {} : { slots: shape.slots }),
    ...(shape.sections === undefined ? {} : { sections: shape.sections }),
    ...(shape.loose === true ? { loose: true as const } : {}),
    ...(shape.example === undefined ? {} : { example: shape.example }),
    ...(actions.length === 0 ? {} : { pipe: actions }),
  };
}

/** What a validator of another library becomes: it takes any value, and refuses none that was optional. */
function standardFrom(description: AtomDescription): StandardSchemaV1 {
  const jsonSchema = description.jsonSchema ?? {};
  return {
    "~standard": {
      version: 1,
      vendor: "markshape",
      validate: (value) =>
        value === undefined && description.required === true
          ? { issues: [{ message: "A value is required." }] }
          : { value },
      jsonSchema: { input: () => jsonSchema, output: () => jsonSchema },
    },
  };
}

function actionsFrom(actions: readonly ActionDescription[] | undefined): Action<never>[] {
  return (actions ?? []).flatMap((action): Action<never>[] => {
    const { value = 0, source = "", flags = "", fix, id } = action;
    const rule = id === undefined ? undefined : { id };
    switch (action.type) {
      case "minLength":
        return [cast(minLength(value))];
      case "maxLength":
        return [cast(maxLength(value))];
      case "maxWords":
        return [cast(maxWords(value))];
      case "minValue":
        return [cast(minValue(value))];
      case "maxValue":
        return [cast(maxValue(value))];
      case "integer":
        return [cast(integer())];
      case "url":
        return [cast(url())];
      case "regex":
        return [cast(regex(new RegExp(source, flags), fix ?? `Match /${source}/.`, rule))];
      case "missing":
        return [cast(missing(fix ?? "", rule))];
      case "meta":
        return [cast(meta(action.meta ?? {}))];
      // A `check` has no function here, and an unknown action is ignored, as the draft says.
      default:
        return [];
    }
  });
}

type Built = Atom<Kind, unknown> | BlockSchema;

function atomFrom(description: AtomDescription, resolve: Resolve): Built {
  const from = (one: AtomDescription): Built => atomFrom(one, resolve);
  const all = (record: Record<string, AtomDescription> = {}): Record<string, never> =>
    mapValues(record, (one) => cast(from(one)));
  const part = (): never | undefined => description.part && cast(from(description.part));
  let out: Built;
  switch (description.type) {
    case "string":
      out = string();
      break;
    case "number":
      out = number();
      break;
    case "boolean":
      out = boolean();
      break;
    case "picklist":
      out = picklist(description.options ?? []);
      break;
    case "flag":
      out = flag(cast(description.of && !Array.isArray(description.of) && from(description.of)));
      break;
    case "bound":
      out =
        description.of && !Array.isArray(description.of)
          ? bound(cast(from(description.of)))
          : bound();
      break;
    case "text":
      out = text();
      break;
    case "entry":
      out = entry(all(description.shape), { separator: description.separator });
      break;
    case "heading":
      out = heading(part(), { depth: description.depth });
      break;
    case "paragraph":
      out = paragraph(part());
      break;
    case "list": {
      const options = { ordered: description.ordered };
      out =
        description.part?.ref !== undefined
          ? list(description.part.ref, options)
          : description.part?.type === "block"
            ? list(resolve(description.part.name ?? ""), options)
            : list(part(), options);
      break;
    }
    case "table":
      out = description.rest
        ? table(all(description.columns), { rest: cast(from(description.rest)) })
        : table(all(description.columns));
      break;
    case "code":
      out = code({ lang: description.lang });
      break;
    case "image":
      out = image();
      break;
    case "link":
      out = link();
      break;
    case "quote":
      out = quote();
      break;
    case "block":
      out = resolve(description.name ?? "");
      break;
    case "array": {
      const of = description.of;
      out =
        description.ref !== undefined
          ? array(description.ref)
          : Array.isArray(of)
            ? array(of.map((one) => resolve(one.name ?? "")))
            : of?.type === "block"
              ? array(resolve(of.name ?? ""))
              : array(cast(of && from(of)));
      break;
    }
    default:
      out = richText({ blocks: description.blocks });
  }
  const actions = actionsFrom(description.pipe);
  if (actions.length > 0) out = pipe(out, ...actions.map(cast));
  if (description.optional !== true) return out;
  return description.fallback === undefined ? optional(out) : optional(out, description.fallback);
}
