// `markshape`: the core. It reads `Block`s that an adapter made, so it imports no parser and no framework.
export {
  boolean,
  bound,
  child,
  children,
  code,
  custom,
  flag,
  integer,
  maxValue,
  minValue,
  entry,
  heading,
  image,
  inline,
  link,
  list,
  maxLength,
  maxWords,
  minLength,
  number,
  optional,
  paragraph,
  pattern,
  picklist,
  pipe,
  quote,
  required,
  rest,
  string,
  table,
  text,
  url,
} from "./atoms.ts";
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
  Part,
  Scalar,
  Schema,
  Shape,
  Variant,
} from "./model.ts";
export { nodesOf, safeParse } from "./parse.ts";
export { library, type Library } from "./prompt.ts";
export type { StandardSchemaV1 } from "./standard.ts";
export { stringify } from "./stringify.ts";
export { write } from "./write.ts";
export type {
  Adapter,
  Block,
  Issue,
  IssueCode,
  Node,
  NodeType,
  Nodes,
  Rest,
  Result,
} from "./types.ts";
