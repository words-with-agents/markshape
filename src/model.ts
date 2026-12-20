// The types of a schema. A schema is a frozen plain object, so everything `safeParse`, `write`,
// `prompt` and `toJsonSchema` need is a readable field of it.
import { own } from "./attrs.ts";
import { isStandardSchema, type StandardProps, type StandardSchemaV1 } from "./standard.ts";
import type { Block, Nodes, RichText } from "./types.ts";

/**
 * `richText` and `inline` are the kinds of the atoms that are a part and a fragment: `richText()`,
 * and `image()` and `link()`, an inline node that is alone in its paragraph, item or cell.
 */
export type Kind = "scalar" | "part" | "fragment" | "richText" | "inline" | "block";

export interface Schema<K extends Kind, Output, Failed = Output> {
  readonly kind: K;
  readonly type: string;
  /**
   * Never set. It carries the output type for `InferOutput`, and for `InferFailed` what is kept of
   * it beside an issue: the same value, except a nested block, which keeps the keys that are sound.
   */
  readonly "~types"?: { readonly output: Output; readonly failed: Failed } | undefined;
}

/** A schema made by an atom. `optional` and `pipe` return a copy with their field set. */
export interface Atom<K extends Kind, Output, Failed = Output> extends Schema<K, Output, Failed> {
  readonly optional?: true;
  readonly fallback?: unknown;
  readonly pipe?: readonly Action<never>[];
}

export type Scalar<Output> = Atom<"scalar", Output>;
export type Part<Output> = Atom<"part" | "scalar" | "richText" | "inline", Output>;
export type Fragment<Output, Failed = Output> = Atom<
  "fragment" | "richText" | "inline",
  Output,
  Failed
>;

export interface Action<Input> {
  readonly kind: "action";
  readonly type: string;
  /** Never set. A function type, so an action for `string | unknown[]` fits a pipe of strings. */
  readonly "~input"?: ((value: Input) => void) | undefined;
}

/**
 * What an editor shows for a prop, a fragment or a block: set by `meta`, and never read by
 * `safeParse`. Any other key is the consumer's own.
 */
export interface Meta {
  readonly title?: string;
  readonly description?: string;
  readonly placeholder?: string;
  readonly examples?: readonly unknown[];
  readonly icon?: string;
  readonly group?: string;
  readonly widget?: string;
  readonly [key: string]: unknown;
}

export type Prop = Scalar<unknown> | Atom<"richText", unknown> | StandardSchemaV1;

export interface Shape {
  readonly title?: string;
  readonly description?: string;
  readonly props?: Readonly<Record<string, Prop>>;
  readonly fragments?: Readonly<Record<string, Fragment<unknown> | BlockSchema>>;
  readonly slots?: readonly string[];
  readonly sections?: readonly string[];
  readonly example?: unknown;
  readonly loose?: true;
  readonly pipe?: readonly Action<never>[];
}

export interface Variant<
  K extends string = string,
  Shapes extends readonly Shape[] = readonly Shape[],
> {
  readonly kind: "variant";
  readonly key: K;
  readonly shapes: Shapes;
}

export interface BlockSchema<
  N extends string = string,
  Output = unknown,
  Failed = unknown extends Output ? unknown : Partial<Output>,
> extends Schema<"block", Output, Failed> {
  readonly type: "block" | "frontmatter";
  readonly name: N;
  readonly title?: string;
  readonly description?: string;
  readonly props: Readonly<Record<string, Prop>>;
  readonly fragments: Readonly<Record<string, Fragment<unknown> | BlockSchema>>;
  readonly slots?: readonly string[];
  readonly sections?: readonly string[];
  readonly example?: unknown;
  readonly loose?: true;
  readonly variant?: Variant;
  readonly pipe?: readonly Action<never>[];
  readonly "~standard": StandardProps<Block, Output>;
}

export type InferOutput<S> =
  S extends Schema<Kind, infer Output, unknown>
    ? Output
    : S extends StandardSchemaV1<unknown, infer Output>
      ? Output
      : never;

export type InferFailed<S> =
  S extends BlockSchema<string, unknown, infer Failed> ? Failed : Partial<InferOutput<S>>;

type Claimed<S, V> = S extends Schema<"richText", unknown> ? (V extends Nodes ? RichText : V) : V;
type Kept<S> = S extends Schema<Kind, unknown, infer Failed> ? Failed : InferOutput<S>;

type Unbranded<V> = 0 extends 1 & V
  ? V
  : V extends RichText
    ? Nodes
    : V extends Nodes | ((...args: never[]) => unknown) | Date
      ? V
      : V extends readonly (infer Item)[]
        ? Unbranded<Item>[]
        : V extends object
          ? { [K in keyof V]: Unbranded<V[K]> }
          : V;

export type InferInput<S> =
  InferOutput<S> extends infer Output
    ? Output extends unknown
      ? { [K in keyof Output]: Unbranded<Output[K]> }
      : never
    : never;

type Tag<N, O> = O extends unknown ? Flat<{ block: N } & O> : never;
export type Tagged<S> = S extends BlockSchema<infer N, infer O> ? Tag<N, O> : never;
export type TaggedFailed<S> = S extends BlockSchema<infer N, unknown, infer F> ? Tag<N, F> : never;

type Outputs<T> = { [K in keyof T]: InferOutput<T[K]> };
type OptionalKeys<T> = { [K in keyof T]: undefined extends T[K] ? K : never }[keyof T];
type Flat<T> = { [K in keyof T]: T[K] } & {};
type Optionalize<T> = Flat<
  { [K in Exclude<keyof T, OptionalKeys<T>>]: T[K] } & {
    [K in OptionalKeys<T>]?: Exclude<T[K], undefined>;
  }
>;
export type RecordOutput<S> = Optionalize<Outputs<S>>;
type FragmentsOf<S> = S extends { readonly fragments: infer T }
  ? T
  : "fragments" extends keyof S
    ? unknown
    : { readonly body: Atom<"richText", Nodes> };
type Field<S, K extends "props" | "fragments"> = K extends "fragments"
  ? { [F in keyof FragmentsOf<S>]: Claimed<FragmentsOf<S>[F], InferOutput<FragmentsOf<S>[F]>> }
  : S extends { readonly [P in K]: infer T }
    ? Outputs<T>
    : unknown;

export type ShapeOutput<S> = S extends Shape
  ? Optionalize<Field<S, "props"> & Field<S, "fragments">>
  : never;

export type BlockOutput<S> =
  S extends Variant<string, infer Shapes> ? ShapeOutput<Shapes[number]> : ShapeOutput<S>;

type KeptFragments<S> = {
  [K in keyof FragmentsOf<S>]: Claimed<FragmentsOf<S>[K], Kept<FragmentsOf<S>[K]>>;
};
type ShapeFailed<S> = S extends Shape
  ? Partial<Optionalize<Field<S, "props"> & KeptFragments<S>>>
  : never;

export type BlockFailed<S> =
  S extends Variant<string, infer Shapes> ? ShapeFailed<Shapes[number]> : ShapeFailed<S>;

export interface AtomView extends Atom<Kind, unknown> {
  readonly options?: readonly string[];
  readonly shape?: Readonly<Record<string, Part<unknown>>>;
  readonly separator?: string;
  readonly part?: Part<unknown> | BlockSchema;
  readonly depth?: number;
  readonly ordered?: boolean;
  readonly columns?: Readonly<Record<string, Part<unknown>>>;
  readonly lang?: readonly string[];
  readonly rest?: Part<unknown>;
  readonly of?: Scalar<unknown>;
  readonly item?: Atom<Kind, unknown>;
  readonly blocks?: readonly string[];
  readonly schema?: BlockSchema;
  readonly ref?: string;
  readonly schemas?: readonly BlockSchema[];
}

export interface CheckIssue {
  readonly path?: readonly (string | number)[];
  readonly fix?: string;
  readonly received?: unknown;
  readonly id?: string;
}

export interface CheckSource {
  readonly raw?: string;
  readonly file?: string;
}

export interface ActionView extends Action<never> {
  readonly value?: number;
  readonly regex?: RegExp;
  readonly fix?: string | ((value: never) => string);
  readonly check?: (value: never, source: CheckSource) => boolean | readonly CheckIssue[];
  readonly id?: string;
  readonly path?: readonly (string | number)[] | ((value: never) => readonly (string | number)[]);
  readonly meta?: Meta;
}

/**
 * The labels of an atom, a shape or a block: every `meta` of its pipe as one object, a later one
 * first, over the `title` and the `description` of a shape.
 */
export function metaOf(owner: Pick<Shape, "title" | "description" | "pipe">): Meta {
  const actions: readonly ActionView[] = owner.pipe ?? [];
  return Object.assign(
    {},
    owner.title !== undefined && { title: owner.title },
    owner.description !== undefined && { description: owner.description },
    ...actions.map((action) => action.meta),
  );
}

/** The numeric value of the first matching action in an atom's pipe. */
export function pipeLimit(atom: AtomView, type: string): number | undefined {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  return actions.find((action) => action.type === type)?.value;
}

// The blocks being read, written or described, outermost first: what a `ref` is looked up in.
const enclosing: BlockSchema[] = [];

/** Runs `run` with `schema` as the innermost enclosing block. */
export function within<T>(schema: BlockSchema, run: () => T): T {
  enclosing.push(schema);
  try {
    return run();
  } finally {
    enclosing.pop();
  }
}

/** The name of the nested block an atom claims, before a `ref` is resolved. */
export function nameOf(atom: AtomView): string {
  return atom.schema?.name ?? atom.ref ?? "";
}

/** The schema of the nested block an atom claims; a `ref` is the nearest enclosing block of that name. */
export function schemaOf(atom: AtomView): BlockSchema | undefined {
  if (atom.ref === undefined) return atom.schema;
  const found = enclosing.findLast((schema) => schema.name === atom.ref);
  if (found) return found;
  throw new TypeError(
    `No block called "${atom.ref}" holds this one. A name in \`array\` or \`list\` is that of an enclosing block.`,
  );
}

/** The schemas of the nested blocks a fragment claims. */
export function nestedOf(atom: AtomView): readonly BlockSchema[] {
  const schema = schemaOf(atom);
  return atom.schemas ?? (schema ? [schema] : []);
}

/** The depth of the heading that opens a section read by `schema`: that of its first `heading`. */
export function sectionDepth(schema: BlockSchema): number | undefined {
  return Object.values(schema.fragments)
    .map(view)
    .find((atom) => atom.type === "heading")?.depth;
}

/**
 * The fragments of a shape in the order `write` prints them: a section runs to the end of its
 * block and a slot to the end of its fence, so both follow the rest, slots last.
 */
export function writtenOrder(
  shape: Shape,
): [name: string, atom: AtomView, where?: "slot" | "section"][] {
  const rank = (name: string): number =>
    shape.slots?.includes(name) ? 2 : shape.sections?.includes(name) ? 1 : 0;
  return Object.entries(shape.fragments ?? {})
    .map(([name, fragment]): [string, AtomView, ("slot" | "section")?] => [
      name,
      view(fragment),
      ([undefined, "section", "slot"] as const)[rank(name)],
    ])
    .toSorted(([a], [b]) => rank(a) - rank(b));
}

/**
 * The blocks `schema` holds, each name resolved, so a name that no enclosing block has throws. A
 * block that holds itself, or an ancestor, is left out: it is already being read.
 */
export function nestedIn(schema: BlockSchema): BlockSchema[] {
  return within(schema, () =>
    shapesOf(schema)
      .flatMap((shape) => Object.values(shape.fragments ?? {}))
      .flatMap((fragment) => {
        const atom = view(fragment);
        const item = itemSchemaOf(atom);
        return item ? [item] : nestedOf(atom);
      })
      .filter((one) => !enclosing.includes(one)),
  );
}

/** The block schema each item of a list is read by, for `list(Step)` and for `array(list(Step))`. */
export function itemSchemaOf(atom: AtomView): BlockSchema | undefined {
  const list = atom.type === "array" && atom.item ? view(atom.item) : atom;
  return list.type === "list" && list.part ? schemaOf(view(list.part)) : undefined;
}

/** A block schema placed in `fragments` reads as the fragment that claims one nested block. */
export function view(schema: Atom<Kind, unknown> | BlockSchema): AtomView {
  return "~standard" in schema ? { kind: "fragment", type: "block", schema } : schema;
}

/** The shapes a block can take: one, or one per variant. */
export function shapesOf(schema: BlockSchema): readonly Shape[] {
  return schema.variant ? schema.variant.shapes : [schema];
}

/**
 * The props of the block called `name` that are `richText()`, for an adapter that was given the
 * schemas: it parses the Markdown of each, which the core has no parser for.
 */
export function richProps(blocks: readonly BlockSchema[] | undefined, name: string): string[] {
  return (blocks ?? [])
    .filter((schema) => schema.name === name)
    .flatMap(shapesOf)
    .flatMap((shape) => Object.entries(shape.props ?? {}))
    .flatMap(([key, prop]) => (!isStandardSchema(prop) && prop.type === "richText" ? [key] : []));
}

/** Whether a variant switches on a fragment being there, and not on a prop. */
export function byFragment(variant: Variant): boolean {
  return variant.shapes.some((shape) => Object.hasOwn(shape.fragments ?? {}, variant.key));
}

/** The options of the picklist a variant switches on. */
export function variantOptions(shape: Shape, key: string): readonly string[] {
  const prop = own(shape.props, key);
  return prop && !isStandardSchema(prop) ? (view(prop).options ?? []) : [];
}
