// The atoms: one small function each, returning a frozen plain object. Nothing here reads a node.
import { withChecks } from "./block.ts";
import type {
  Action,
  ActionView,
  Atom,
  BlockSchema,
  CheckIssue,
  CheckSource,
  Fragment,
  InferFailed,
  InferOutput,
  Kind,
  Meta,
  Part,
  RecordOutput,
  Schema,
  Scalar,
  Shape,
  ShapeOutput,
  Tagged,
  TaggedFailed,
} from "./model.ts";
import { shapesOf, view } from "./model.ts";
import { isStandardSchema, type StandardSchemaV1 } from "./standard.ts";
import type { Nodes } from "./types.ts";

const STRING: Scalar<string> = /* @__PURE__ */ Object.freeze({ kind: "scalar", type: "string" });
const NUMBER: Scalar<number> = /* @__PURE__ */ Object.freeze({ kind: "scalar", type: "number" });
const BOOLEAN: Scalar<boolean> = /* @__PURE__ */ Object.freeze({ kind: "scalar", type: "boolean" });
const BOUND_ANY: Scalar<unknown> = /* @__PURE__ */ Object.freeze({
  kind: "scalar",
  type: "bound",
  of: undefined,
});
const TEXT: Part<string> = /* @__PURE__ */ Object.freeze({ kind: "part", type: "text" });
const RICH_TEXT: Atom<"richText", Nodes> = /* @__PURE__ */ Object.freeze({
  kind: "richText",
  type: "richText",
  blocks: undefined,
});
const HEADING_DEFAULT: Fragment<string> = /* @__PURE__ */ Object.freeze({
  kind: "fragment",
  type: "heading",
  part: TEXT,
  depth: undefined,
});
const PARAGRAPH_DEFAULT: Fragment<Nodes> = /* @__PURE__ */ Object.freeze({
  kind: "fragment",
  type: "paragraph",
  part: RICH_TEXT,
});
const LIST_DEFAULT: Fragment<Nodes[]> = /* @__PURE__ */ Object.freeze({
  kind: "fragment",
  type: "list",
  part: RICH_TEXT,
  ordered: undefined,
});
const CODE_DEFAULT = /* @__PURE__ */ Object.freeze({
  kind: "fragment" as const,
  type: "code" as const,
  lang: undefined,
});
const IMAGE: Atom<"inline", { src: string; alt: string; title?: string }> =
  /* @__PURE__ */ Object.freeze({ kind: "inline", type: "image" });
const LINK: Atom<"inline", { href: string; text: string; title?: string }> =
  /* @__PURE__ */ Object.freeze({ kind: "inline", type: "link" });
const QUOTE: Fragment<Nodes> = /* @__PURE__ */ Object.freeze({ kind: "fragment", type: "quote" });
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

/**
 * One value per item. A part reads the item's one paragraph. A block schema reads the item as that
 * block: what the item holds fills the schema's fragments, and its task box is the prop `checked`.
 */
export function list<S extends BlockSchema>(
  item: S,
  options?: { ordered?: boolean },
): Fragment<InferOutput<S>[], InferFailed<S>[]>;
export function list<P extends Part<unknown> = Part<Nodes>>(
  item?: P,
  options?: { ordered?: boolean },
): Fragment<InferOutput<P>[]>;
/**
 * Each item read as the nearest enclosing block of that name, for a list that holds lists of the
 * same kind. `Output` is the type of one item, which a block that holds itself must be given.
 */
export function list<Output = unknown>(
  ref: string,
  options?: { ordered?: boolean },
): Fragment<Output[]>;
export function list(
  item?: Part<unknown> | BlockSchema | string,
  options?: { ordered?: boolean },
): Fragment<unknown> {
  if (item === undefined && options?.ordered === undefined) return LIST_DEFAULT;
  if (typeof item === "string") {
    const part = Object.freeze({ kind: "fragment", type: "block", ref: item });
    return Object.freeze({ kind: "fragment", type: "list", part, ordered: options?.ordered });
  }
  if (item?.kind === "block") {
    for (const { props } of shapesOf(item)) {
      const name = Object.keys(props ?? {}).find((key) => key !== "checked");
      if (name === undefined) continue;
      throw new TypeError(
        `${item.name} has a prop named "${name}", and a list item holds no prop but \`checked\`, its task box. Make it a fragment.`,
      );
    }
  }
  return Object.freeze({
    kind: "fragment",
    type: "list",
    part: item ?? RICH_TEXT,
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

function isList(value: unknown): value is readonly BlockSchema[] {
  return Array.isArray(value);
}

/**
 * Zero or more of one thing, as a list. Of a scalar it is a list in a prop, from YAML or from a
 * `:key='["a","b"]'` attribute, each item read by the scalar. Of a block schema it is every nested
 * block of the schema's name, of a fragment every node that fragment can claim, and of a list of
 * block schemas every nested block of one of their names, each output with that name as `block`. All
 * in document order. None is an empty list, so `minLength` asks for one.
 */
export function array<O>(item: Scalar<O>): Scalar<O[]>;
export function array<S extends BlockSchema>(
  schema: S,
): Fragment<InferOutput<S>[], InferFailed<S>[]>;
export function array<O, F>(item: Fragment<O, F>): Fragment<O[], F[]>;
export function array<const L extends readonly BlockSchema[]>(
  schemas: L,
): Fragment<Tagged<L[number]>[], TaggedFailed<L[number]>[]>;
/**
 * Every nested block named `ref`, read by the nearest enclosing block of that name, for a block
 * that holds itself. `Output` is the type of one block, which must be written down.
 */
export function array<Output = unknown>(ref: string): Fragment<Output[]>;
export function array(
  item: Atom<Kind, unknown> | BlockSchema | readonly BlockSchema[] | string,
): Atom<Kind, unknown> {
  if (typeof item === "string")
    return Object.freeze({ kind: "fragment", type: "array", ref: item });
  // `Array.isArray` does not narrow a readonly list out of the union.
  if (isList(item)) {
    const names = item.map(({ name }) => name);
    const twice = names.find((name, at) => names.indexOf(name) !== at);
    if (twice !== undefined) {
      throw new TypeError(
        `Two blocks of the list are named ${twice}, and \`array([…])\` tells its blocks apart by name. Rename one.`,
      );
    }
    for (const schema of item) {
      for (const { props, fragments } of shapesOf(schema)) {
        const taken = Object.hasOwn(props ?? {}, "block")
          ? "prop"
          : Object.hasOwn(fragments ?? {}, "block")
            ? "fragment"
            : undefined;
        if (taken === undefined) continue;
        throw new TypeError(
          `${schema.name} has a ${taken} named "block", which is where \`array([…])\` puts the name of each block. Rename the ${taken}.`,
        );
      }
    }
    return Object.freeze({ kind: "fragment", type: "array", schemas: Object.freeze([...item]) });
  }
  const one = view(item);
  if (one.schema) return Object.freeze({ kind: "fragment", type: "array", schema: one.schema });
  if (one.type === "array") {
    throw new TypeError(
      "`array` takes no `array`: Markdown has no list of lists. Write `array(…)` once, or `array(list(…))` for one item per list.",
    );
  }
  if (one.type === "richText") {
    throw new TypeError(
      "`array` takes no `richText()`, which claims every node at once. Write `richText()` alone, or `array(paragraph())` for one item per paragraph.",
    );
  }
  return Object.freeze({
    kind: one.kind === "scalar" ? "scalar" : "fragment",
    type: "array",
    item,
  });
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

/**
 * One image. As a fragment it claims a paragraph that holds nothing else; as a part it is the whole
 * of a list item, a table cell or an entry's piece.
 */
export function image(): Atom<"inline", { src: string; alt: string; title?: string }> {
  return IMAGE;
}

/** One link, as a fragment or as a part: see `image`. */
export function link(): Atom<"inline", { href: string; text: string; title?: string }> {
  return LINK;
}

export function quote(): Fragment<Nodes> {
  return QUOTE;
}

/**
 * Nodes, so bold and links reach the component. As a part it is the inline content. As a fragment
 * it is every node no other fragment claimed, in document order: with `blocks`, a nested block
 * left there must have one of those names, and `[]` takes none. Any other is `block-unknown`.
 */
export function richText(options?: { blocks?: readonly string[] }): Atom<"richText", Nodes> {
  const blocks = options?.blocks;
  if (blocks === undefined) return RICH_TEXT;
  return Object.freeze({
    kind: "richText",
    type: "richText",
    blocks: Object.freeze([...blocks]),
  });
}

/** The kind of an optional atom: a block schema becomes the fragment that claims one nested block. */
type Wrapped<K extends Kind> = K extends "block" ? "fragment" : K;

/** A Standard Schema prop: absent is `undefined` and raises no issue, and the validator reads what is written. */
export function optional<S extends StandardSchemaV1>(
  schema: S extends Atom<Kind, unknown> ? never : S,
): S extends StandardSchemaV1<infer I, infer O>
  ? StandardSchemaV1<I | undefined, O | undefined>
  : never;
/**
 * Without a fallback the output may be `undefined`; with one it never is. A block schema is the
 * optional nested block of its name.
 */
export function optional<K extends Kind, O, F = O>(
  schema: Atom<K, O, F>,
): Atom<Wrapped<K>, O | undefined, F | undefined>;
export function optional<K extends Kind, O, F = O>(
  schema: Atom<K, O, F>,
  fallback: NoInfer<O>,
): Atom<Wrapped<K>, O, F>;
export function optional(
  schema: Atom<Kind, unknown> | StandardSchemaV1,
  fallback?: unknown,
): unknown {
  // A block schema is a Standard Schema too, and it is the one with this vendor. Valibot has a `kind` as well.
  if (isStandardSchema(schema) && schema["~standard"].vendor !== "markshape") {
    const inner = schema["~standard"];
    return {
      "~standard": {
        ...inner,
        // Called on `inner`, because Valibot's `validate` reads `this`.
        validate: (value: unknown) => (value === undefined ? { value } : inner.validate(value)),
      },
    };
  }
  // SAFETY: `view` changes a block schema alone, into the fragment that gives that schema's output.
  return Object.freeze({
    ...view(schema as Atom<Kind, unknown>),
    optional: true as const,
    fallback,
  });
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
  const steps: readonly ActionView[] = Object.freeze([...(schema.pipe ?? []), ...actions]);
  // A shape has keys for both, and one way to label a block. A variant and a front matter have none.
  const shaped =
    "~standard" in schema ? schema.type === "block" && !schema.variant : !("kind" in schema);
  if (
    shaped &&
    steps.some(({ meta }) => meta?.title !== undefined || meta?.description !== undefined)
  ) {
    throw new TypeError(
      "The title and the description of a block are keys of its shape. Write `title` beside `props`, and keep `meta` for the other keys.",
    );
  }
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
export function regex(
  regex: RegExp,
  fix: string | ((value: string) => string),
  options?: { id?: string },
): Action<string> {
  return Object.freeze({ kind: "action", type: "regex", regex, fix, id: options?.id });
}

/** `http`, `https`, `mailto` or a path. Never `javascript:`. */
export function url(): Action<string> {
  return URL_ACTION;
}

/**
 * The sentence of a prop or a fragment that is missing: `fix` is the `fix` of its `prop-missing`
 * or `fragment-missing` issue, and `id` its `rule`.
 */
export function missing(fix: string, options?: { id?: string }): Action<unknown> {
  return Object.freeze({ kind: "action", type: "missing", fix, id: options?.id });
}

/**
 * What an editor shows: a `title`, a `description`, a `placeholder`, `examples`, an `icon`, a
 * `group`, a `widget` and any key of the consumer's own. It judges nothing, so `safeParse` reads
 * the same with and without it; `toJsonSchema` and `prompt` print it.
 */
export function meta(meta: Meta): Action<unknown> & { readonly meta: Meta } {
  return Object.freeze({ kind: "action", type: "meta", meta: Object.freeze({ ...meta }) });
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
export function check<I>(
  check: (value: I, source: CheckSource) => boolean | readonly CheckIssue[],
  fix: string | ((value: I) => string),
  options?: { id?: string; path?: Path | ((value: I) => Path) },
): Action<I> {
  return Object.freeze({
    kind: "action",
    type: "check",
    check,
    fix,
    id: options?.id,
    path: options?.path,
  });
}
