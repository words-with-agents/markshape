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
import { own } from "./attrs.ts";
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

type Resolve = (name: string) => BlockSchema;
type Built = Atom<Kind, unknown> | BlockSchema;
const cast = (value: unknown): never => {
  // SAFETY: descriptions erase atom and action type parameters; callers re-wrap them by tag.
  return value as never;
};
const mapValues = <T, U>(
  record: Readonly<Record<string, T>>,
  map: (value: T) => U,
): Record<string, U> =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value)]));

const shapeMeta = (
  shape: Pick<Shape, "title" | "description" | "slots" | "sections" | "loose" | "example">,
) => ({
  ...(shape.title !== undefined && { title: shape.title }),
  ...(shape.description !== undefined && { description: shape.description }),
  ...(shape.slots !== undefined && { slots: [...shape.slots] }),
  ...(shape.sections !== undefined && { sections: [...shape.sections] }),
  ...(shape.loose === true && { loose: true as const }),
  ...(shape.example !== undefined && { example: shape.example }),
});

export function toDescription(schema: BlockSchema): BlockDescription {
  const walk: Walk = { blocks: {}, partial: false };
  const body = bodyOf(schema, walk);
  return {
    markshape: DESCRIPTION_VERSION,
    ...body,
    ...(Object.keys(walk.blocks).length > 0 && { blocks: walk.blocks }),
    ...(walk.partial && { partial: true as const }),
  };
}

function bodyOf(schema: BlockSchema, walk: Walk): BlockBody {
  const head = { name: schema.name, ...(schema.type === "frontmatter" && { type: schema.type }) };
  if (!schema.variant) return { ...head, ...shapeOf(schema, walk) };
  return {
    ...head,
    variant: {
      key: schema.variant.key,
      shapes: schema.variant.shapes.map((s) => shapeOf(s, walk)),
    },
    ...(schema.pipe?.length ? { pipe: actionsOf(schema.pipe, walk) } : {}),
  };
}

function shapeOf(shape: Shape, walk: Walk): ShapeDescription {
  return {
    ...shapeMeta(shape),
    props: mapValues(shape.props ?? {}, (prop) => {
      if (!isStandardSchema(prop)) return atomOf(prop, walk);
      // Only the validator's own library can say what it takes.
      walk.partial = true;
      const jsonSchema = jsonSchemaOf(prop, "input");
      return { type: "standard", required: isRequired(prop), ...(jsonSchema && { jsonSchema }) };
    }),
    fragments: mapValues(shape.fragments ?? {}, (fragment) => atomOf(fragment, walk)),
    ...(shape.pipe?.length ? { pipe: actionsOf(shape.pipe, walk) } : {}),
  };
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

function atomOf(value: Atom<Kind, unknown> | BlockSchema, walk: Walk): AtomDescription {
  if ("~standard" in value) return refOf(value, walk);
  const a: AtomView = value;
  const { options, separator, depth, ordered, lang, blocks, fallback } = a;
  const arrayOf = a.item
    ? atomOf(a.item, walk)
    : a.schemas
      ? a.schemas.map((s) => refOf(s, walk))
      : a.schema
        ? refOf(a.schema, walk)
        : undefined;
  return {
    type: a.type,
    // An optional nested block is the fragment of that block with `optional` set.
    ...(a.type === "block" && a.schema && { name: refOf(a.schema, walk).name }),
    ...(a.ref !== undefined && { ref: a.ref }),
    ...(a.type === "array" ? arrayOf && { of: arrayOf } : a.of && { of: atomOf(a.of, walk) }),
    ...(a.part && { part: atomOf(a.part, walk) }),
    ...(a.rest && { rest: atomOf(a.rest, walk) }),
    ...(a.shape && { shape: mapValues(a.shape, (p) => atomOf(p, walk)) }),
    ...(a.columns && { columns: mapValues(a.columns, (p) => atomOf(p, walk)) }),
    ...(a.pipe && { pipe: actionsOf(a.pipe, walk) }),
    ...Object.fromEntries(
      Object.entries({ options, separator, depth, ordered, lang, blocks, fallback }).filter(
        ([, v]) => v !== undefined,
      ),
    ),
    ...(a.optional && { optional: true as const }),
  };
}

function actionsOf(actions: readonly Action<never>[], walk: Walk): ActionDescription[] {
  return actions.map(
    ({ type, value, regex: pattern, fix, id, meta: labels }: ActionView): ActionDescription => {
      if (type === "meta") return { type, meta: labels };
      // A function is not data: a `check` is named by its `id` and its `fix`, and a `fix` that is a
      // function is left out.
      if (type === "check" || typeof fix === "function") walk.partial = true;
      return {
        type,
        ...(value !== undefined && { value }),
        ...(pattern && { source: pattern.source, flags: pattern.flags }),
        ...(typeof fix === "string" && { fix }),
        ...(id !== undefined && { id }),
      };
    },
  );
}

const ACTION_BUILDERS = {
  minLength: ({ value = 0 }) => cast(minLength(value)),
  maxLength: ({ value = 0 }) => cast(maxLength(value)),
  maxWords: ({ value = 0 }) => cast(maxWords(value)),
  minValue: ({ value = 0 }) => cast(minValue(value)),
  maxValue: ({ value = 0 }) => cast(maxValue(value)),
  integer: () => cast(integer()),
  url: () => cast(url()),
  regex: ({ source = "", flags = "", fix, id }) =>
    cast(
      regex(
        new RegExp(source, flags),
        fix ?? `Match /${source}/.`,
        id === undefined ? undefined : { id },
      ),
    ),
  missing: ({ fix = "", id }) => cast(missing(fix, id === undefined ? undefined : { id })),
  meta: ({ meta: labels = {} }) => cast(meta(labels)),
} satisfies Record<string, (a: ActionDescription) => Action<never>>;

const ATOM_BUILDERS = {
  string,
  number,
  boolean,
  text,
  image,
  link,
  quote,
  picklist: (d) => picklist(d.options ?? []),
  flag: (d, from) => flag(cast(d.of && !Array.isArray(d.of) && from(d.of))),
  bound: (d, from) => (d.of && !Array.isArray(d.of) ? bound(cast(from(d.of))) : bound()),
  entry: (d, from) =>
    entry(
      mapValues(d.shape ?? {}, (v) => cast(from(v))),
      { separator: d.separator },
    ),
  heading: (d, from) => heading(d.part && cast(from(d.part)), { depth: d.depth }),
  paragraph: (d, from) => paragraph(d.part && cast(from(d.part))),
  code: (d) => code({ lang: d.lang }),
  block: (d, _, resolve) => resolve(d.name ?? ""),
  list: (d, from, resolve) => {
    const opts = { ordered: d.ordered };
    if (d.part?.ref !== undefined) return list(d.part.ref, opts);
    if (d.part?.type === "block") return list(resolve(d.part.name ?? ""), opts);
    return list(d.part && cast(from(d.part)), opts);
  },
  table: (d, from) => {
    const cols = mapValues(d.columns ?? {}, (v) => cast(from(v)));
    return d.rest ? table(cols, { rest: cast(from(d.rest)) }) : table(cols);
  },
  array: (d, from, resolve) => {
    if (d.ref !== undefined) return array(d.ref);
    if (Array.isArray(d.of)) return array(d.of.map((one) => resolve(one.name ?? "")));
    if (d.of?.type === "block") return array(resolve(d.of.name ?? ""));
    return array(cast(d.of && from(d.of)));
  },
} satisfies Record<
  string,
  (d: AtomDescription, from: (one: AtomDescription) => Built, resolve: Resolve) => Built
>;

/**
 * The schema of a description. It reads Markdown as the original does, except that a `check` is not
 * data and is not rebuilt, and a prop that a validator of another library read takes any value, and
 * is required when it was. An unknown atom type reads as `richText()`, as the draft says.
 */
export function fromDescription(description: BlockDescription): BlockSchema {
  const built = new Map<string, BlockSchema>();
  const resolve: Resolve = (name) => {
    const known = built.get(name);
    if (known) return known;
    const body = name === description.name ? description : own(description.blocks, name);
    if (!body) {
      throw new TypeError(
        `The description names a nested block "${name}" that its \`blocks\` does not hold. Add it there.`,
      );
    }
    const actions = actionsFrom(body.pipe);
    const schema =
      body.type === "frontmatter"
        ? frontmatter(propsFrom(body, resolve), body.loose ? { loose: true } : undefined)
        : block(
            body.name,
            body.variant
              ? variant(
                  body.variant.key,
                  body.variant.shapes.map((s) => shapeFrom(s, resolve)),
                )
              : shapeFrom(body, resolve),
          );
    const final = actions.length === 0 ? schema : pipe(schema, ...actions.map(cast));
    built.set(name, final);
    return final;
  };
  return resolve(description.name);
}

function propsFrom(shape: ShapeDescription, resolve: Resolve): Record<string, Prop> {
  return mapValues(shape.props ?? {}, (prop): Prop => {
    if (prop.type !== "standard") return cast(atomFrom(prop, resolve));
    const jsonSchema = prop.jsonSchema ?? {};
    const validator: StandardSchemaV1 = {
      "~standard": {
        version: 1,
        vendor: "markshape",
        validate: (v) =>
          v === undefined && prop.required === true
            ? { issues: [{ message: "A value is required." }] }
            : { value: v },
        jsonSchema: { input: () => jsonSchema, output: () => jsonSchema },
      },
    };
    return validator;
  });
}

function shapeFrom(shape: ShapeDescription, resolve: Resolve): Shape {
  const actions = actionsFrom(shape.pipe);
  return {
    ...shapeMeta(shape),
    props: propsFrom(shape, resolve),
    fragments: mapValues(shape.fragments ?? {}, (fragment) => cast(atomFrom(fragment, resolve))),
    ...(actions.length > 0 && { pipe: actions }),
  };
}

function actionsFrom(actions: readonly ActionDescription[] | undefined): Action<never>[] {
  return (actions ?? []).flatMap((a) => {
    // A `check` has no function here, and an unknown action is ignored, as the draft says.
    const build = own(ACTION_BUILDERS, a.type);
    return build ? [build(a)] : [];
  });
}

function atomFrom(d: AtomDescription, resolve: Resolve): Built {
  const from = (one: AtomDescription): Built => atomFrom(one, resolve);
  const build = own(ATOM_BUILDERS, d.type);
  let out: Built = build ? build(d, from, resolve) : richText({ blocks: d.blocks });
  const actions = actionsFrom(d.pipe);
  if (actions.length > 0) out = pipe(out, ...actions.map(cast));
  if (d.optional !== true) return out;
  return d.fallback === undefined ? optional(out) : optional(out, d.fallback);
}
