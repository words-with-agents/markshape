// The types of a schema. A schema is a frozen plain object, so everything `safeParse`, `write`,
// `prompt` and `toJsonSchema` need is a readable field of it.
import { isStandardSchema, type StandardProps, type StandardSchemaV1 } from "./standard.ts";
import type { Block, Nodes, Rest } from "./types.ts";

export type Kind = "scalar" | "part" | "fragment" | "block";

export interface Schema<K extends Kind, Output> {
  readonly kind: K;
  readonly type: string;
  /** Never set. It carries the output type for `InferOutput`. */
  readonly "~types"?: { readonly output: Output } | undefined;
}

/** A schema made by an atom. `optional` and `pipe` return a copy with their field set. */
export interface Atom<K extends Kind, Output> extends Schema<K, Output> {
  readonly optional?: true;
  readonly fallback?: unknown;
  readonly pipe?: readonly Action<never>[];
}

/** A prop, or a part. */
export type Scalar<Output> = Atom<"scalar", Output>;
/** Reads the inline content of a fragment. */
export type Part<Output> = Atom<"part" | "scalar", Output>;
/** Claims top-level nodes. */
export type Fragment<Output> = Atom<"fragment", Output>;

/** A pipe step. */
export interface Action<Input> {
  readonly kind: "action";
  readonly type: string;
  /** Never set. A function type, so an action for `string | unknown[]` fits a pipe of strings. */
  readonly "~input"?: ((value: Input) => void) | undefined;
}

export type Prop = Scalar<unknown> | StandardSchemaV1;

export interface Shape {
  readonly description?: string;
  readonly props?: Readonly<Record<string, Prop>>;
  readonly fragments?: Readonly<Record<string, Fragment<unknown>>>;
  readonly example?: unknown;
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

export interface BlockSchema<N extends string = string, Output = unknown> extends Schema<
  "block",
  Output
> {
  /** `"frontmatter"` for a schema that reads the props and ignores the Markdown. */
  readonly type: "block" | "frontmatter";
  readonly name: N;
  readonly description?: string;
  readonly props: Readonly<Record<string, Prop>>;
  readonly fragments: Readonly<Record<string, Fragment<unknown>>>;
  readonly example?: unknown;
  /** Set when the shape depends on a prop. `props` and `fragments` are then empty. */
  readonly variant?: Variant;
  /** Checks on the whole output, set by `pipe`. One is left out when it reads a key that has an issue. */
  readonly pipe?: readonly Action<never>[];
  readonly "~standard": StandardProps<Block, Output>;
}

export type InferOutput<S> =
  S extends Schema<Kind, infer Output>
    ? Output
    : S extends StandardSchemaV1<unknown, infer Output>
      ? Output
      : never;

/**
 * A plain node list where `rest()` gives a branded one, at any depth: a nested block has a rest of
 * its own. `any`, from a loosely typed validator, stays as it is.
 */
type Unbranded<V> = 0 extends 1 & V
  ? V
  : V extends Rest
    ? Nodes
    : V extends Nodes | ((...args: never[]) => unknown) | Date
      ? V
      : V extends readonly (infer Item)[]
        ? Unbranded<Item>[]
        : V extends object
          ? { [K in keyof V]: Unbranded<V[K]> }
          : V;

/**
 * What `write` takes: the output, with a plain node list where `rest()` gives a branded one. The
 * brand is how a renderer finds the slot, and data built by hand has no use for it.
 */
export type InferInput<S> =
  InferOutput<S> extends infer Output
    ? Output extends unknown
      ? { [K in keyof Output]: Unbranded<Output[K]> }
      : never
    : never;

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
type Field<S, K extends "props" | "fragments"> = S extends { readonly [P in K]: infer T }
  ? Outputs<T>
  : unknown;

/** The output of a shape: props and fragments in one object, optional ones as optional keys. */
export type ShapeOutput<S> = S extends Shape
  ? Optionalize<Field<S, "props"> & Field<S, "fragments">>
  : never;

export type BlockOutput<S> =
  S extends Variant<string, infer Shapes> ? ShapeOutput<Shapes[number]> : ShapeOutput<S>;

/** Every option an atom can carry, for the code that reads a schema of unknown type. */
export interface AtomView extends Atom<Kind, unknown> {
  readonly options?: readonly string[];
  readonly shape?: Readonly<Record<string, Part<unknown>>>;
  readonly separator?: string;
  readonly part?: Part<unknown>;
  readonly depth?: number;
  readonly ordered?: boolean;
  readonly columns?: Readonly<Record<string, Part<unknown>>>;
  readonly lang?: readonly string[];
  /** A table's part for the columns it does not name. */
  readonly rest?: Part<unknown>;
  /** What a `flag` reads when it has a value. */
  readonly of?: Scalar<unknown>;
  /** The schema of the nested blocks `child` and `children` claim. */
  readonly schema?: BlockSchema;
}

/** One problem a `custom` check found: where in the value, what to write, and the value refused. */
export interface CheckIssue {
  readonly path?: readonly (string | number)[];
  readonly fix?: string;
  readonly received?: unknown;
}

export interface ActionView extends Action<never> {
  readonly value?: number;
  readonly regex?: RegExp;
  readonly fix?: string | ((value: never) => string);
  readonly check?: (value: never) => boolean | readonly CheckIssue[];
  /** The `rule` of the issue a `pattern` or `custom` raises. */
  readonly id?: string;
  readonly path?: readonly (string | number)[] | ((value: never) => readonly (string | number)[]);
}

export function view(schema: Atom<Kind, unknown>): AtomView {
  return schema;
}

/** The shapes a block can take: one, or one per variant. */
export function shapesOf(schema: BlockSchema): readonly Shape[] {
  return schema.variant ? schema.variant.shapes : [schema];
}

/** Whether a variant switches on a fragment being there, and not on a prop. */
export function byFragment(variant: Variant): boolean {
  return variant.shapes.some((shape) => Object.hasOwn(shape.fragments ?? {}, variant.key));
}

/** The options of the picklist a variant switches on. */
export function variantOptions(shape: Shape, key: string): readonly string[] {
  const prop = Object.entries(shape.props ?? {}).find(([name]) => name === key)?.[1];
  return prop && !isStandardSchema(prop) ? (view(prop).options ?? []) : [];
}
