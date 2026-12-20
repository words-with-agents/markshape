// The atoms: one small function each, returning a frozen plain object. Nothing here reads a node.
import { withChecks } from "./block.ts";
import {
  shapesOf,
  view,
  type Action,
  type ActionView,
  type Atom,
  type BlockSchema,
  type CheckIssue,
  type CheckSource,
  type Fragment,
  type InferFailed,
  type InferOutput,
  type Kind,
  type Meta,
  type Part,
  type RecordOutput,
  type Scalar,
  type Schema,
  type Shape,
  type ShapeOutput,
  type Tagged,
  type TaggedFailed,
} from "./model.ts";
import { isStandardSchema, type StandardSchemaV1 } from "./standard.ts";
import type { Nodes } from "./types.ts";

const freeze = Object.freeze;
const makeAtom = <T extends object>(obj: T): Readonly<T> => freeze(obj);
const makeAction = <I>(type: string, extra?: object): Action<I> =>
  freeze({ kind: "action" as const, type, ...extra });

const STRING: Scalar<string> = /* @__PURE__ */ makeAtom({ kind: "scalar", type: "string" });
const NUMBER: Scalar<number> = /* @__PURE__ */ makeAtom({ kind: "scalar", type: "number" });
const BOOLEAN: Scalar<boolean> = /* @__PURE__ */ makeAtom({ kind: "scalar", type: "boolean" });
const BOUND_ANY: Scalar<unknown> = /* @__PURE__ */ makeAtom({
  kind: "scalar",
  type: "bound",
  of: undefined,
});
const TEXT: Part<string> = /* @__PURE__ */ makeAtom({ kind: "part", type: "text" });
const RICH_TEXT: Atom<"richText", Nodes> = /* @__PURE__ */ makeAtom({
  kind: "richText",
  type: "richText",
  blocks: undefined,
});
const HEADING_DEFAULT: Fragment<string> = /* @__PURE__ */ makeAtom({
  kind: "fragment",
  type: "heading",
  part: TEXT,
  depth: undefined,
});
const PARAGRAPH_DEFAULT: Fragment<Nodes> = /* @__PURE__ */ makeAtom({
  kind: "fragment",
  type: "paragraph",
  part: RICH_TEXT,
});
const LIST_DEFAULT: Fragment<Nodes[]> = /* @__PURE__ */ makeAtom({
  kind: "fragment",
  type: "list",
  part: RICH_TEXT,
  ordered: undefined,
});
const CODE_DEFAULT = /* @__PURE__ */ makeAtom({
  kind: "fragment" as const,
  type: "code" as const,
  lang: undefined,
});
const IMAGE: Atom<"inline", { src: string; alt: string; title?: string }> =
  /* @__PURE__ */ makeAtom({
    kind: "inline",
    type: "image",
  });
const LINK: Atom<"inline", { href: string; text: string; title?: string }> =
  /* @__PURE__ */ makeAtom({
    kind: "inline",
    type: "link",
  });
const QUOTE: Fragment<Nodes> = /* @__PURE__ */ makeAtom({ kind: "fragment", type: "quote" });
const INTEGER: Action<number> = /* @__PURE__ */ makeAction("integer");
const URL_ACTION: Action<string> = /* @__PURE__ */ makeAction("url");

export const string = (): Scalar<string> => STRING;
export const number = (): Scalar<number> => NUMBER;
export const boolean = (): Scalar<boolean> => BOOLEAN;
export const text = (): Part<string> => TEXT;
export const image = (): Atom<"inline", { src: string; alt: string; title?: string }> => IMAGE;
export const link = (): Atom<"inline", { href: string; text: string; title?: string }> => LINK;
export const quote = (): Fragment<Nodes> => QUOTE;
export const integer = (): Action<number> => INTEGER;
export const url = (): Action<string> => URL_ACTION;

export function picklist<const T extends string>(options: readonly T[]): Scalar<T> {
  return makeAtom({ kind: "scalar", type: "picklist", options: freeze([...options]) });
}

export function flag<O>(schema: Scalar<O>): Scalar<boolean | O> {
  return makeAtom({ kind: "scalar", type: "flag", of: schema });
}

export function bound<O = unknown>(schema?: Scalar<O>): Scalar<O> {
  // SAFETY: `BOUND_ANY` has output `unknown`, which matches the default `O = unknown` when no schema is passed.
  return schema === undefined
    ? (BOUND_ANY as Scalar<O>)
    : makeAtom({ kind: "scalar", type: "bound", of: schema });
}

export function entry<S extends Record<string, Part<unknown>>>(
  shape: S,
  options?: { separator?: string },
): Part<RecordOutput<S>> {
  return makeAtom({
    kind: "part",
    type: "entry",
    shape: freeze({ ...shape }),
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
  return makeAtom({ kind: "fragment", type: "heading", part: part ?? TEXT, depth: options?.depth });
}

export function paragraph<P extends Part<unknown> = Part<Nodes>>(
  part?: P,
): Fragment<InferOutput<P>> {
  // SAFETY: with no `part`, `P` defaults to `Part<Nodes>`, matching `PARAGRAPH_DEFAULT`.
  return part === undefined
    ? (PARAGRAPH_DEFAULT as Fragment<InferOutput<P>>)
    : makeAtom({ kind: "fragment", type: "paragraph", part });
}

export function list<S extends BlockSchema>(
  item: S,
  options?: { ordered?: boolean },
): Fragment<InferOutput<S>[], InferFailed<S>[]>;
export function list<P extends Part<unknown> = Part<Nodes>>(
  item?: P,
  options?: { ordered?: boolean },
): Fragment<InferOutput<P>[]>;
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
    return makeAtom({
      kind: "fragment",
      type: "list",
      part: makeAtom({ kind: "fragment", type: "block", ref: item }),
      ordered: options?.ordered,
    });
  }
  if (item?.kind === "block") {
    for (const { props } of shapesOf(item)) {
      const name = Object.keys(props ?? {}).find((key) => key !== "checked");
      if (name !== undefined) {
        throw new TypeError(
          `${item.name} has a prop named "${name}", and a list item holds no prop but \`checked\`, its task box. Make it a fragment.`,
        );
      }
    }
  }
  return makeAtom({
    kind: "fragment",
    type: "list",
    part: item ?? RICH_TEXT,
    ordered: options?.ordered,
  });
}

export function table<S extends Record<string, Part<unknown>>>(
  columns: S,
): Fragment<RecordOutput<S>[]>;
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
  return makeAtom({
    kind: "fragment",
    type: "table",
    columns: freeze({ ...columns }),
    rest: options?.rest,
  });
}

export function array<O>(item: Scalar<O>): Scalar<O[]>;
export function array<S extends BlockSchema>(
  schema: S,
): Fragment<InferOutput<S>[], InferFailed<S>[]>;
export function array<O, F>(item: Fragment<O, F>): Fragment<O[], F[]>;
export function array<const L extends readonly BlockSchema[]>(
  schemas: L,
): Fragment<Tagged<L[number]>[], TaggedFailed<L[number]>[]>;
export function array<Output = unknown>(ref: string): Fragment<Output[]>;
export function array(
  item: Atom<Kind, unknown> | BlockSchema | readonly BlockSchema[] | string,
): Atom<Kind, unknown> {
  if (typeof item === "string") return makeAtom({ kind: "fragment", type: "array", ref: item });
  if (Array.isArray(item)) {
    // SAFETY: `Array.isArray` narrows to `readonly BlockSchema[]` from the union above.
    const schemas = item as readonly BlockSchema[];
    const names = schemas.map(({ name }) => name);
    const twice = names.find((name, at) => names.indexOf(name) !== at);
    if (twice !== undefined) {
      throw new TypeError(
        `Two blocks of the list are named ${twice}, and \`array([…])\` tells its blocks apart by name. Rename one.`,
      );
    }
    for (const schema of schemas) {
      for (const { props, fragments } of shapesOf(schema)) {
        const taken = Object.hasOwn(props ?? {}, "block")
          ? "prop"
          : Object.hasOwn(fragments ?? {}, "block")
            ? "fragment"
            : undefined;
        if (taken !== undefined) {
          throw new TypeError(
            `${schema.name} has a ${taken} named "block", which is where \`array([…])\` puts the name of each block. Rename the ${taken}.`,
          );
        }
      }
    }
    return makeAtom({ kind: "fragment", type: "array", schemas: freeze([...schemas]) });
  }
  const one = view(item as Atom<Kind, unknown> | BlockSchema);
  if (one.schema) return makeAtom({ kind: "fragment", type: "array", schema: one.schema });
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
  return makeAtom({ kind: one.kind === "scalar" ? "scalar" : "fragment", type: "array", item });
}

export function code(options?: { lang?: string | readonly string[] }): Fragment<{
  lang?: string;
  meta?: string;
  filename?: string;
  highlights?: number[];
  value: string;
}> {
  const lang = options?.lang;
  return lang === undefined
    ? CODE_DEFAULT
    : makeAtom({
        kind: "fragment",
        type: "code",
        lang: freeze(typeof lang === "string" ? [lang] : [...lang]),
      });
}

export function richText(options?: { blocks?: readonly string[] }): Atom<"richText", Nodes> {
  return options?.blocks === undefined
    ? RICH_TEXT
    : makeAtom({ kind: "richText", type: "richText", blocks: freeze([...options.blocks]) });
}

type Wrapped<K extends Kind> = K extends "block" ? "fragment" : K;

export function optional<S extends StandardSchemaV1>(
  schema: S extends Atom<Kind, unknown> ? never : S,
): S extends StandardSchemaV1<infer I, infer O>
  ? StandardSchemaV1<I | undefined, O | undefined>
  : never;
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
  return makeAtom({ ...view(schema as Atom<Kind, unknown>), optional: true as const, fallback });
}

type Piped<S> = S extends Schema<Kind, unknown> ? InferOutput<S> : ShapeOutput<S>;

export function pipe<S extends Atom<Kind, unknown> | BlockSchema | Shape>(
  schema: S,
  ...actions: Action<NonNullable<Piped<S>>>[]
): S {
  const steps: readonly ActionView[] = freeze([...(schema.pipe ?? []), ...actions]);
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
    "~standard" in schema ? withChecks(schema, steps) : freeze({ ...schema, pipe: steps })
  ) as S;
}

export const minLength = (value: number): Action<string | readonly unknown[]> =>
  makeAction("minLength", { value });
export const maxLength = (value: number): Action<string | readonly unknown[]> =>
  makeAction("maxLength", { value });
export const maxWords = (value: number): Action<string | Nodes> =>
  makeAction("maxWords", { value });
export const minValue = (value: number): Action<number> => makeAction("minValue", { value });
export const maxValue = (value: number): Action<number> => makeAction("maxValue", { value });

export function regex(
  regex: RegExp,
  fix: string | ((value: string) => string),
  options?: { id?: string },
): Action<string> {
  return makeAction("regex", { regex, fix, id: options?.id });
}

export function missing(fix: string, options?: { id?: string }): Action<unknown> {
  return makeAction("missing", { fix, id: options?.id });
}

export function meta(meta: Meta): Action<unknown> & { readonly meta: Meta } {
  return freeze({ kind: "action" as const, type: "meta", meta: freeze({ ...meta }) });
}

type Path = readonly (string | number)[];

export function check<I>(
  check: (value: I, source: CheckSource) => boolean | readonly CheckIssue[],
  fix: string | ((value: I) => string),
  options?: { id?: string; path?: Path | ((value: I) => Path) },
): Action<I> {
  return makeAction("check", { check, fix, id: options?.id, path: options?.path });
}
