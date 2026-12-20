// `markshape`: the core. It reads `Block`s that an adapter made, so it imports no parser and no framework.
export * from "./atoms.ts";
export { block, frontmatter, variant } from "./block.ts";
export { defineConfig, type Config } from "./config.ts";
export { toJsonSchema, type JsonSchema } from "./json-schema.ts";
export type {
  Action,
  Atom,
  BlockSchema,
  Fragment,
  InferInput,
  InferFailed,
  InferOutput,
  Meta,
  Part,
  Scalar,
  Schema,
  Shape,
  Variant,
} from "./model.ts";
export { nodesOf, safeParse } from "./parse.ts";
export { prompt } from "./prompt.ts";
export type { StandardSchemaV1 } from "./standard.ts";
export { stringify } from "./stringify.ts";
export { write } from "./write.ts";
export type * from "./types.ts";
