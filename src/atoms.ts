// The atoms: one small function each, returning a frozen plain object. Nothing here reads a node.
import { withChecks } from "./block.ts";
import type {
  Action,
  Atom,
  BlockSchema,
  CheckIssue,
  CheckSource,
  Fragment,
  InferFailed,
  InferOutput,
  Kind,
  Part,
  RecordOutput,
  Schema,
  Scalar,
  Shape,
  ShapeOutput,
} from "./model.ts";
import type { Nodes, Rest } from "./types.ts";

const STRING: Scalar<string> = /* @__PURE__ */ Object.freeze({ kind: "scalar", type: "string" });
const NUMBER: Scalar<number> = /* @__PURE__ */ Object.freeze({ kind: "scalar", type: "number" });
const BOOLEAN: Scalar<boolean> = /* @__PURE__ */ Object.freeze({ kind: "scalar", type: "boolean" });
const BOUND_ANY: Scalar<unknown> = /* @__PURE__ */ Object.freeze({
  kind: "scalar",
  type: "bound",
  of: undefined,
});
const TEXT: Part<string> = /* @__PURE__ */ Object.freeze({ kind: "part", type: "text" });
const INLINE: Part<Nodes> = /* @__PURE__ */ Object.freeze({ kind: "part", type: "inline" });
const HEADING_DEFAULT: Fragment<string> = /* @__PURE__ */ Object.freeze({
  kind: "fragment",
  type: "heading",
  part: TEXT,
  depth: undefined,
});
const PARAGRAPH_DEFAULT: Fragment<Nodes> = /* @__PURE__ */ Object.freeze({
  kind: "fragment",
  type: "paragraph",
  part: INLINE,
});
const LIST_DEFAULT: Fragment<Nodes[]> = /* @__PURE__ */ Object.freeze({
  kind: "fragment",
  type: "list",
  part: INLINE,
  ordered: undefined,
});
const CODE_DEFAULT = /* @__PURE__ */ Object.freeze({
  kind: "fragment" as const,
  type: "code" as const,
  lang: undefined,
});
const IMAGE: Fragment<{ src: string; alt: string; title?: string }> = /* @__PURE__ */ Object.freeze(
  { kind: "fragment", type: "image" },
);
const LINK: Fragment<{ href: string; text: string; title?: string }> =
  /* @__PURE__ */ Object.freeze({ kind: "fragment", type: "link" });
const QUOTE: Fragment<Nodes> = /* @__PURE__ */ Object.freeze({ kind: "fragment", type: "quote" });
const REST_DEFAULT: Fragment<Rest> = /* @__PURE__ */ Object.freeze({
  kind: "fragment",
  type: "rest",
  blocks: undefined,
});
const INTEGER: Action<number> = /* @__PURE__ */ Object.freeze({ kind: "action", type: "integer" });
const URL_ACTION: Action<string> = /* @__PURE__ */ Object.freeze({ kind: "action", type: "url" });

export function string(): Scalar<string> {
  return STRING;
}

/**
 * Reads `8` and `"8"`, since a fence gives every prop as a string. Text is a number when it is
 * decimal digits with an optional sign and fraction: `-3.5`, never `0x10`, `1e3` or `1,200`.
 */
export function number(): Scalar<number> {
  return NUMBER;
}

/** Reads `true`, `"true"`, `false` and `"false"`. A bare fence attribute is `true`. */
export function boolean(): Scalar<boolean> {
  return BOOLEAN;
}

export function picklist<const T extends string>(options: readonly T[]): Scalar<T> {
  return Object.freeze({ kind: "scalar", type: "picklist", options: Object.freeze([...options]) });
}

/**
 * A prop that is a bare flag or a value: `log` is `true`, `log="false"` is `false`, and `log="x"`
 * is read by `schema`.
 */
export function flag<O>(schema: Scalar<O>): Scalar<boolean | O> {
  return Object.freeze({ kind: "scalar", type: "flag", of: schema });
}

/**
 * A prop that must be written as a binding to the data, as in `:author="frontmatter.author"`. A
 * value written in its place is `prop-literal`. With a schema, the value the binding gives is read
 * by it; without one, any value passes.
 */
export function bound<O = unknown>(schema?: Scalar<O>): Scalar<O> {
  // SAFETY: `BOUND_ANY` has output `unknown`, which matches the default `O = unknown` when no schema is passed.
  if (schema === undefined) return BOUND_ANY as Scalar<O>;
  return Object.freeze({ kind: "scalar", type: "bound", of: schema });
}

/** The text of the inline content, marks dropped. */
export function text(): Part<string> {
  return TEXT;
}

/** The inline content as nodes, so bold and links reach the component. */
export function inline(): Part<Nodes> {
  return INLINE;
}

/** Splits the inline content at the separator, `":"` by default: n keys split at the first n-1. */
export function entry<S extends Record<string, Part<unknown>>>(
  shape: S,
  options?: { separator?: string },
): Part<RecordOutput<S>> {
  return Object.freeze({
    kind: "part",
    type: "entry",
    shape: Object.freeze({ ...shape }),
    separator: options?.separator ?? ":",
  });
}

export function heading<P extends Part<unknown> = Part<string>>(
  part?: P,
  options?: { depth?: 1 | 2 | 3 | 4 | 5 | 6 },
): Fragment<InferOutput<P>> {
  if (part === undefined && options?.depth === undefined) {
    // SAFETY: with no `part`, `P` defaults to `Part<string>`, matching `HEADING_DEFAULT`.
    return HEADING_DEFAULT as Fragment<InferOutput<P>>;
  }
  return Object.freeze({
    kind: "fragment",
    type: "heading",
    part: part ?? TEXT,
    depth: options?.depth,
  });
}

export function paragraph<P extends Part<unknown> = Part<Nodes>>(
  part?: P,
): Fragment<InferOutput<P>> {
  if (part === undefined) {
    // SAFETY: with no `part`, `P` defaults to `Part<Nodes>`, matching `PARAGRAPH_DEFAULT`.
    return PARAGRAPH_DEFAULT as Fragment<InferOutput<P>>;
  }
  return Object.freeze({ kind: "fragment", type: "paragraph", part });
}

export function list<P extends Part<unknown> = Part<Nodes>>(
  item?: P,
  options?: { ordered?: boolean },
): Fragment<InferOutput<P>[]> {
  if (item === undefined && options?.ordered === undefined) {
    // SAFETY: with no `item`, `P` defaults to `Part<Nodes>`, matching `LIST_DEFAULT`.
    return LIST_DEFAULT as Fragment<InferOutput<P>[]>;
  }
  return Object.freeze({
    kind: "fragment",
    type: "list",
    part: item ?? INLINE,
    ordered: options?.ordered,
  });
}

/** One object per body row. A column is found by its header text, any case. */
export function table<S extends Record<string, Part<unknown>>>(
  columns: S,
): Fragment<RecordOutput<S>[]>;
/**
 * With `rest`, the table may hold any other column: each row keeps them under `rest`, keyed by the
 * header as written, and `headers` lists every header in table order.
 */
export function table<S extends Record<string, Part<unknown>>, R extends Part<unknown>>(
  columns: S,
  options: { rest: R },
): Fragment<{
  headers: string[];
  rows: (RecordOutput<S> & { rest: Record<string, NonNullable<InferOutput<R>>> })[];
}>;
export function table(
  columns: Record<string, Part<unknown>>,
  options?: { rest: Part<unknown> },
): Fragment<unknown> {
  if (options && Object.hasOwn(columns, "rest")) {
    throw new TypeError(
      'A table with free columns keeps them under "rest". Rename the column "rest".',
    );
  }
  return Object.freeze({
    kind: "fragment",
    type: "table",
    columns: Object.freeze({ ...columns }),
    rest: options?.rest,
  });
}

/** One nested block of the schema's name, read by that schema. */
export function child<S extends BlockSchema>(schema: S): Fragment<InferOutput<S>, InferFailed<S>> {
  return Object.freeze({ kind: "fragment", type: "child", schema });
}

/** Every nested block of the schema's name, in document order. None is an empty list. */
export function children<S extends BlockSchema>(
  schema: S,
): Fragment<InferOutput<S>[], InferFailed<S>[]> {
  return Object.freeze({ kind: "fragment", type: "children", schema });
}

export function code(options?: { lang?: string | readonly string[] }): Fragment<{
  lang?: string;
  /** The info string after the language, as written. */
  meta?: string;
  /** The `[src/a.ts]` of the info string. */
  filename?: string;
  /** The lines its `{1,3-4}` asks to highlight, counted from 1. */
  highlights?: number[];
  value: string;
}> {
  const lang = options?.lang;
  if (lang === undefined) return CODE_DEFAULT;
  return Object.freeze({
    kind: "fragment",
    type: "code",
    lang: Object.freeze(typeof lang === "string" ? [lang] : [...lang]),
  });
}

/** A paragraph holding one image. */
export function image(): Fragment<{ src: string; alt: string; title?: string }> {
  return IMAGE;
}

/** A paragraph holding one link. */
export function link(): Fragment<{ href: string; text: string; title?: string }> {
  return LINK;
}

export function quote(): Fragment<Nodes> {
  return QUOTE;
}

/**
 * Every node no other fragment claimed, in document order. With `blocks`, a nested block left in
 * the rest must have one of those names: `[]` takes none. Any other is `block-unknown`.
 */
export function rest(options?: { blocks?: readonly string[] }): Fragment<Rest> {
  const blocks = options?.blocks;
  if (blocks === undefined) return REST_DEFAULT;
  return Object.freeze({
    kind: "fragment",
    type: "rest",
    blocks: Object.freeze([...blocks]),
  });
}

/** Without a fallback the output may be `undefined`; with one it never is. */
export function optional<K extends Kind, O, F = O>(
  schema: Atom<K, O, F>,
): Atom<K, O | undefined, F | undefined>;
export function optional<K extends Kind, O, F = O>(
  schema: Atom<K, O, F>,
  fallback: NoInfer<O>,
): Atom<K, O, F>;
export function optional<K extends Kind, O, F = O>(
  schema: Atom<K, O, F>,
  fallback?: O,
): Atom<K, O | undefined, F | undefined> {
  return Object.freeze({ ...schema, optional: true as const, fallback });
}

/** What the actions of a `pipe` see: an atom's or a block's output, or that of one shape of a variant. */
type Piped<S> = S extends Schema<Kind, unknown> ? InferOutput<S> : ShapeOutput<S>;

/**
 * Adds limits to an atom. They run on a value that is there, so an optional atom takes them too.
 * On a block they see the whole output, and one runs unless it reads a key that has an issue.
 * On one shape of a `variant` they see the output of that shape, and run when it is the one read.
 */
export function pipe<S extends Atom<Kind, unknown> | BlockSchema | Shape>(
  schema: S,
  ...actions: Action<NonNullable<Piped<S>>>[]
): S {
  const steps = Object.freeze([...(schema.pipe ?? []), ...actions]);
  // SAFETY: both sides are a copy of `schema` with only `pipe` changed.
  return (
    "~standard" in schema ? withChecks(schema, steps) : Object.freeze({ ...schema, pipe: steps })
  ) as S;
}

/** Characters of a string, or items of a list. */
export function minLength(value: number): Action<string | readonly unknown[]> {
  return Object.freeze({ kind: "action", type: "minLength", value });
}

export function maxLength(value: number): Action<string | readonly unknown[]> {
  return Object.freeze({ kind: "action", type: "maxLength", value });
}

export function maxWords(value: number): Action<string | Nodes> {
  return Object.freeze({ kind: "action", type: "maxWords", value });
}

/** A whole number. */
export function integer(): Action<number> {
  return INTEGER;
}

export function minValue(value: number): Action<number> {
  return Object.freeze({ kind: "action", type: "minValue", value });
}

export function maxValue(value: number): Action<number> {
  return Object.freeze({ kind: "action", type: "maxValue", value });
}

/**
 * `fix` ends the message, so it says what to write. As a function it gets the value that failed.
 * `id` is the issue's `rule`, which tells a consumer which of its patterns failed.
 */
export function pattern(
  regex: RegExp,
  fix: string | ((value: string) => string),
  options?: { id?: string },
): Action<string> {
  return Object.freeze({ kind: "action", type: "pattern", regex, fix, id: options?.id });
}

/** `http`, `https`, `mailto` or a path. Never `javascript:`. */
export function url(): Action<string> {
  return URL_ACTION;
}

/**
 * The sentence of a prop or a fragment that is missing: `fix` is the `fix` of its `prop-missing`
 * or `fragment-missing` issue, and `id` its `rule`.
 */
export function required(fix: string, options?: { id?: string }): Action<unknown> {
  return Object.freeze({ kind: "action", type: "required", fix, id: options?.id });
}

type Path = readonly (string | number)[];

/**
 * `fix` is the message, so it says what to write. As a function it gets the value that failed.
 * `id` is the issue's `rule`, which tells a consumer which of its checks failed. `path` says where
 * in the value the problem is, which a check on a whole block needs. A check that finds several
 * problems returns one `{ path, fix, received, id }` each, and what one leaves out comes from
 * here. A check on a string, a number or a boolean gives that value as `received`, and gets the
 * text it was read from as `raw`, which tells `+5` from `5`.
 */
export function custom<I>(
  check: (value: I, source: CheckSource) => boolean | readonly CheckIssue[],
  fix: string | ((value: I) => string),
  options?: { id?: string; path?: Path | ((value: I) => Path) },
): Action<I> {
  return Object.freeze({
    kind: "action",
    type: "custom",
    check,
    fix,
    id: options?.id,
    path: options?.path,
  });
}
