// `toDescription` and `fromDescription`: a block schema as plain JSON, and back.
import * as atoms from "./atoms.ts";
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
import { isRequired, isStandardSchema, jsonSchemaOf } from "./standard.ts";

export const DESCRIPTION_VERSION = 0;

export interface AtomDescription {
  type: string;
  optional?: true;
  fallback?: unknown;
  pipe?: ActionDescription[];
  name?: string;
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

export interface BlockBody extends ShapeDescription {
  name: string;
  type?: "frontmatter";
  variant?: { key: string; shapes: ShapeDescription[] };
}

export interface BlockDescription extends BlockBody {
  markshape: 0;
  blocks?: Record<string, BlockBody>;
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
      walk.partial = true;
      const jsonSchema = jsonSchemaOf(prop, "input");
      return { type: "standard", required: isRequired(prop), ...(jsonSchema && { jsonSchema }) };
    }),
    fragments: mapValues(shape.fragments ?? {}, (fragment) => atomOf(fragment, walk)),
    ...(shape.pipe?.length ? { pipe: actionsOf(shape.pipe, walk) } : {}),
  };
}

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
  minLength: ({ value = 0 }) => atoms.minLength(value),
  maxLength: ({ value = 0 }) => atoms.maxLength(value),
  maxWords: ({ value = 0 }) => atoms.maxWords(value),
  minValue: ({ value = 0 }) => atoms.minValue(value),
  maxValue: ({ value = 0 }) => atoms.maxValue(value),
  integer: atoms.integer,
  url: atoms.url,
  regex: ({ source = "", flags = "", fix, id }) =>
    atoms.regex(new RegExp(source, flags), fix ?? `Match /${source}/.`, { id }),
  missing: ({ fix = "", id }) => atoms.missing(fix, { id }),
  meta: ({ meta: labels = {} }) => atoms.meta(labels),
} satisfies Record<string, (a: ActionDescription) => unknown>;

const ATOM_BUILDERS = {
  string: atoms.string,
  number: atoms.number,
  boolean: atoms.boolean,
  text: atoms.text,
  image: atoms.image,
  link: atoms.link,
  quote: atoms.quote,
  picklist: (d) => atoms.picklist(d.options ?? []),
  flag: (d, from) => atoms.flag(d.of && !Array.isArray(d.of) ? from(d.of) : cast(undefined)),
  bound: (d, from) => atoms.bound(d.of && !Array.isArray(d.of) ? from(d.of) : undefined),
  entry: (d, from) => atoms.entry(mapValues(d.shape ?? {}, from), { separator: d.separator }),
  heading: (d, from) => atoms.heading(d.part && from(d.part), { depth: d.depth }),
  paragraph: (d, from) => atoms.paragraph(d.part && from(d.part)),
  code: (d) => atoms.code({ lang: d.lang }),
  block: (d, _, resolve) => resolve(d.name ?? ""),
  list: (d, from) =>
    d.part?.ref !== undefined
      ? atoms.list(d.part.ref, { ordered: d.ordered })
      : atoms.list(d.part && from(d.part), { ordered: d.ordered }),
  table: (d, from) => {
    const cols = mapValues(d.columns ?? {}, from);
    return d.rest ? atoms.table(cols, { rest: from(d.rest) }) : atoms.table(cols);
  },
  array: (d, from) =>
    d.ref !== undefined
      ? atoms.array(d.ref)
      : atoms.array(Array.isArray(d.of) ? d.of.map(from) : d.of ? from(d.of) : cast(undefined)),
} satisfies Record<
  string,
  (d: AtomDescription, from: (one: AtomDescription) => never, resolve: Resolve) => Built
>;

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
    const final = actions.length === 0 ? schema : atoms.pipe(schema, ...actions);
    built.set(name, final);
    return final;
  };
  return resolve(description.name);
}

function propsFrom(shape: ShapeDescription, resolve: Resolve): Record<string, Prop> {
  return mapValues(shape.props ?? {}, (prop): Prop => {
    if (prop.type !== "standard") return cast(atomFrom(prop, resolve));
    const schema = () => prop.jsonSchema ?? {};
    return {
      "~standard": {
        version: 1,
        vendor: "markshape",
        validate: (v) =>
          v === undefined && prop.required === true
            ? { issues: [{ message: "A value is required." }] }
            : { value: v },
        jsonSchema: { input: schema, output: schema },
      },
    };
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

function actionsFrom(actions: readonly ActionDescription[] | undefined): never[] {
  return (actions ?? []).flatMap((a) => {
    const build = own(ACTION_BUILDERS, a.type);
    return build ? [cast(build(a))] : [];
  });
}

function atomFrom(d: AtomDescription, resolve: Resolve): Built {
  const from = (one: AtomDescription): never => cast(atomFrom(one, resolve));
  const build = own(ATOM_BUILDERS, d.type);
  const base = build ? build(d, from, resolve) : atoms.richText({ blocks: d.blocks });
  const actions = actionsFrom(d.pipe);
  const out = actions.length > 0 ? atoms.pipe(base, ...actions) : base;
  return d.optional === true ? atoms.optional(out, d.fallback) : out;
}
