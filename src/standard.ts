// Standard Schema v1 and the `jsonSchema` of Standard JSON Schema, which version 1.1 of the spec
// adds, copied from https://standardschema.dev as its authors recommend, so the core has no
// dependency. A block implements the first; a prop accepts any validator that does.

export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly "~standard": StandardProps<Input, Output>;
}

export interface StandardProps<Input = unknown, Output = Input> {
  readonly version: 1;
  readonly vendor: string;
  readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>;
  readonly types?: { readonly input: Input; readonly output: Output } | undefined;
  /** There when the validator's library can describe itself: Zod 4, or Valibot's `toStandardJsonSchema`. */
  readonly jsonSchema?: StandardJsonSchemaConverter | undefined;
}

type Convert = (options: {
  readonly target: string;
  readonly libraryOptions?: Record<string, unknown> | undefined;
}) => Record<string, unknown>;

/** `input` describes the value a validator takes, and `output` the one it gives. */
interface StandardJsonSchemaConverter {
  readonly input: Convert;
  readonly output: Convert;
}

export type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] };

interface StandardIssue {
  readonly message: string;
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
}

export function isStandardSchema(value: unknown): value is StandardSchemaV1 {
  return typeof value === "object" && value !== null && "~standard" in value;
}

/** Whether a validator refuses a value that is not there. It does not say, so it is asked. */
export function isRequired(schema: StandardSchemaV1): boolean {
  const result = schema["~standard"].validate(undefined);
  return isPromiseLike(result) || result.issues !== undefined;
}

/** The JSON Schema of a validator, draft 2020-12, when its library gives one. */
export function jsonSchemaOf(
  schema: StandardSchemaV1,
  side: "input" | "output",
): Record<string, unknown> | undefined {
  const converter = schema["~standard"].jsonSchema;
  if (!converter) return undefined;
  try {
    const { $schema: _, ...described } = converter[side]({ target: "draft-2020-12" });
    // An empty schema allows any value, which is what a prop without one is taken for.
    return Object.keys(described).length === 0 ? undefined : described;
  } catch {
    // The spec lets a library throw for a type JSON Schema cannot hold, as Zod does for a date.
    return undefined;
  }
}

/** A validator's result that is not there yet. `instanceof Promise` misses one from another realm. */
export function isPromiseLike<T extends object>(value: T | Promise<T>): value is Promise<T> {
  return "then" in value && typeof value.then === "function";
}
