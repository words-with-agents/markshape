import { own } from "./attrs.ts";
// The types of a schema. A schema is a frozen plain object, so everything `safeParse`, `write`,
// `prompt` and `toJsonSchema` need is a readable field of it.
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

/** A prop, or a part. */
export type Scalar<Output> = Atom<"scalar", Output>;
/** Reads the inline content of a fragment. */
export type Part<Output> = Atom<"part" | "scalar" | "richText" | "inline", Output>;
/** Claims top-level nodes. */
export type Fragment<Output, Failed = Output> = Atom<
  "fragment" | "richText" | "inline",
  Output,
  Failed
>;

/** A pipe step. */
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
  /** The label of the field. */
  readonly title?: string;
  /** The help text under it. */
  readonly description?: string;
  /** What an empty input shows. */
  readonly placeholder?: string;
  /** Values that are valid, for an agent or a suggestion list. */
  readonly examples?: readonly unknown[];
  readonly icon?: string;
  /** The heading it is listed under, in a props panel or an insert menu. */
  readonly group?: string;
  /** A hint for the input to draw. markshape defines no widget names. */
  readonly widget?: string;
  readonly [key: string]: unknown;
}

/** `richText()` as a prop is one line of Markdown, read as `Nodes`. */
export type Prop = Scalar<unknown> | Atom<"richText", unknown> | StandardSchemaV1;

export interface Shape {
  /** The label an editor shows for the block. */
  readonly title?: string;
  readonly description?: string;
  readonly props?: Readonly<Record<string, Prop>>;
  /**
   * A block schema is a fragment: one nested block of its name, read by that schema. Without this
   * key the block takes any Markdown, as `body: richText()`; `{}` takes no content.
   */
  readonly fragments?: Readonly<Record<string, Fragment<unknown> | BlockSchema>>;
  /**
   * The fragments written under a Comark slot, `#key`: each reads what its slot holds, wherever
   * the slot is among the others. `write` prints them last, as Comark needs.
   */
  readonly slots?: readonly string[];
  /**
   * The fragments whose nested blocks are not fences but sections: a heading of the depth the
   * nested schema's `heading` names, and every node up to the next heading of that depth or above.
   */
  readonly sections?: readonly string[];
  readonly example?: unknown;
  /** A prop the shape does not name is left out of the output, with no `prop-unknown` issue. */
  readonly loose?: true;
  /** Checks on the output of this shape of a variant, set by `pipe`. */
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
  /** `"frontmatter"` for a schema that reads the props and ignores the Markdown. */
  readonly type: "block" | "frontmatter";
  readonly name: N;
  readonly title?: string;
  readonly description?: string;
  readonly props: Readonly<Record<string, Prop>>;
  readonly fragments: Readonly<Record<string, Fragment<unknown> | BlockSchema>>;
  /** The fragments written under `#key`. With `variant`, each shape lists its own, and its sections. */
  readonly slots?: readonly string[];
  /** The fragments whose nested blocks are heading sections. */
  readonly sections?: readonly string[];
  readonly example?: unknown;
  /** Set when a prop the schema does not name raises no issue. With `variant`, each shape says so. */
  readonly loose?: true;
  /** Set when the shape depends on a prop. `props` and `fragments` are then empty. */
  readonly variant?: Variant;
  /** Checks on the whole output, set by `pipe`. One is left out when it reads a key that has an issue. */
  readonly pipe?: readonly Action<never>[];
  readonly "~standard": StandardProps<Block, Output>;
}

export type InferOutput<S> =
  S extends Schema<Kind, infer Output, unknown>
    ? Output
    : S extends StandardSchemaV1<unknown, infer Output>
      ? Output
      : never;

/**
 * The output of `safeParse` when `success` is false: every key optional, and in a nested block
 * too, which is kept with the keys that are sound. Anything else that is there is whole.
 */
export type InferFailed<S> =
  S extends BlockSchema<string, unknown, infer Failed> ? Failed : Partial<InferOutput<S>>;

/** As a fragment `richText()` gives the branded list, and as a part plain nodes. */
type Claimed<S, V> = S extends Schema<"richText", unknown> ? (V extends Nodes ? RichText : V) : V;

/** What a fragment keeps beside an issue. Only a nested block and `array` differ from their output. */
type Kept<S> = S extends Schema<Kind, unknown, infer Failed> ? Failed : InferOutput<S>;

/**
 * A plain node list where `richText()` gives a branded one, at any depth: a nested block has rich
 * text of its own. `any`, from a loosely typed validator, stays as it is.
 */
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

/**
 * What `write` takes: the output, with a plain node list where `richText()` gives a branded one. The
 * brand is how a renderer finds the slot, and data built by hand has no use for it.
 */
export type InferInput<S> =
  InferOutput<S> extends infer Output
    ? Output extends unknown
      ? { [K in keyof Output]: Unbranded<Output[K]> }
      : never
    : never;

type Tag<N, O> = O extends unknown ? Flat<{ block: N } & O> : never;
/** One item of `array([A, B])`: the output of its schema with the name of its block as `block`. */
export type Tagged<S> = S extends BlockSchema<infer N, infer O> ? Tag<N, O> : never;
/** What such an item keeps beside an issue. */
export type TaggedFailed<S> = S extends BlockSchema<infer N, unknown, infer F> ? Tag<N, F> : never;

type Outputs<T> = { [K in keyof T]: InferOutput<T[K]> };
type OptionalKeys<T> = { [K in keyof T]: undefined extends T[K] ? K : never }[keyof T];
type Flat<T> = { [K in keyof T]: T[K] } & {};
type Optionalize<T> = Flat<
  { [K in Exclude<keyof T, OptionalKeys<T>>]: T[K] } & {
    [K in OptionalKeys<T>]?: Exclude<T[K], undefined>;
  }
>;
/** The output of a record of parts or props: one key each, optional when its atom is. */
export type RecordOutput<S> = Optionalize<Outputs<S>>;
/** The fragments of a shape. One that has no `fragments` key takes any Markdown, as `body`. */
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

/** The output of a shape: props and fragments in one object, optional ones as optional keys. */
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

/** What a block keeps beside an issue: `BlockOutput` with every key optional, nested blocks included. */
export type BlockFailed<S> =
  S extends Variant<string, infer Shapes> ? ShapeFailed<Shapes[number]> : ShapeFailed<S>;

/** Every option an atom can carry, for the code that reads a schema of unknown type. */
export interface AtomView extends Atom<Kind, unknown> {
  readonly options?: readonly string[];
  readonly shape?: Readonly<Record<string, Part<unknown>>>;
  readonly separator?: string;
  /** A list's part is a block schema when each item is read as that block. */
  readonly part?: Part<unknown> | BlockSchema;
  readonly depth?: number;
  readonly ordered?: boolean;
  readonly columns?: Readonly<Record<string, Part<unknown>>>;
  readonly lang?: readonly string[];
  /** A table's part for the columns it does not name. */
  readonly rest?: Part<unknown>;
  /** What a `flag` reads when it has a value, and what a `bound` reads from its binding. */
  readonly of?: Scalar<unknown>;
  /** What each item of an `array` is read by, when it is not a nested block. */
  readonly item?: Atom<Kind, unknown>;
  /** The names of the nested blocks a `richText` fragment takes, when it limits them. */
  readonly blocks?: readonly string[];
  /** The schema of the nested block a block schema claims as a fragment, and of those `array` claims. */
  readonly schema?: BlockSchema;
  /** The name of an enclosing block, for `array` and `list` of a block that holds itself. */
  readonly ref?: string;
  /** The schemas of `array([A, B])`: it claims every nested block that has the name of one of them. */
  readonly schemas?: readonly BlockSchema[];
}

/**
 * One problem a `check` found: where in the value, what to write, the value refused, and
 * the `rule` of its issue when it is not the check's `id`.
 */
export interface CheckIssue {
  readonly path?: readonly (string | number)[];
  readonly fix?: string;
  readonly received?: unknown;
  readonly id?: string;
}

/** What a `check` knows beside the value. */
export interface CheckSource {
  /** The text the value was read from. Left out when the adapter gave a typed value, as YAML does. */
  readonly raw?: string;
  /** The path of the file the block is in, when the adapter was given one. */
  readonly file?: string;
}

export interface ActionView extends Action<never> {
  readonly value?: number;
  readonly regex?: RegExp;
  readonly fix?: string | ((value: never) => string);
  readonly check?: (value: never, source: CheckSource) => boolean | readonly CheckIssue[];
  /** The `rule` of the issue a `regex`, `check` or `missing` raises. */
  readonly id?: string;
  readonly path?: readonly (string | number)[] | ((value: never) => readonly (string | number)[]);
  /** What a `meta` holds. */
  readonly meta?: Meta;
}

/**
 * The labels of an atom, a shape or a block: every `meta` of its pipe as one object, a later one
 * first, over the `title` and the `description` of a shape.
 */
export function metaOf({
  title,
  description,
  pipe = [],
}: Pick<Shape, "title" | "description" | "pipe">): Meta {
  return Object.assign(
    {},
    title !== undefined && { title },
    description !== undefined && { description },
    ...pipe.map((action: ActionView) => action.meta),
  );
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

export function sectionHeading(schema: BlockSchema): AtomView | undefined {
  return Object.values(schema.fragments)
    .map(view)
    .find((atom) => atom.type === "heading");
}

/** The depth of the heading that opens a section read by `schema`: that of its first `heading`. */
export function sectionDepth(schema: BlockSchema): number | undefined {
  return sectionHeading(schema)?.depth;
}

/**
 * The fragments of a shape in the order `write` prints them: a section runs to the end of its
 * block and a slot to the end of its fence, so both follow the rest, slots last.
 */
export function writtenOrder(
  shape: Shape,
): [name: string, atom: AtomView, where?: "slot" | "section"][] {
  const rank = (where?: "slot" | "section"): number =>
    where === "slot" ? 2 : where === "section" ? 1 : 0;
  return Object.entries(shape.fragments ?? {})
    .map(([name, fragment]): [string, AtomView, ("slot" | "section")?] => [
      name,
      view(fragment),
      shape.slots?.includes(name) ? "slot" : shape.sections?.includes(name) ? "section" : undefined,
    ])
    .toSorted(([, , a], [, , b]) => rank(a) - rank(b));
}

/**
 * The blocks `schema` holds, each name resolved, so a name that no enclosing block has throws. A
 * block that holds itself, or an ancestor, is left out: it is already being read.
 */
export function walkNested(schema: BlockSchema, visit?: (block: BlockSchema) => boolean): void {
  within(schema, () => {
    for (const shape of shapesOf(schema)) {
      for (const fragment of Object.values(shape.fragments ?? {})) {
        const atom = view(fragment);
        const item = itemSchemaOf(atom);
        for (const child of item ? [item] : nestedOf(atom)) {
          if (!enclosing.includes(child) && visit?.(child) !== false) walkNested(child, visit);
        }
      }
    }
  });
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
    .flatMap((shape) =>
      Object.entries(shape.props ?? {}).flatMap(([key, prop]) =>
        !isStandardSchema(prop) && prop.type === "richText" ? [key] : [],
      ),
    );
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

export function pipeLimit(atom: AtomView, type: string): number | undefined {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  return actions.find((action) => action.type === type)?.value;
}
