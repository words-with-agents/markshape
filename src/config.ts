import type { BlockSchema } from "./model.ts";
import type { Adapter } from "./types.ts";

/** `markshape.config.ts`: `blocks` are checked in the fences of every file, `files` maps a glob to the schema of a whole file. */
export interface Config {
  blocks?: readonly BlockSchema[];
  /** A schema, `{ schema, split: "h2" }` for one block per section, or `{ schema, adapter }` for files another adapter reads. */
  files?: Record<
    string,
    BlockSchema | { schema: BlockSchema; split: "h2" } | { schema: BlockSchema; adapter: Adapter }
  >;
  /**
   * Reads the fences for `blocks` and the whole files of `files`, as in `adapter: comark()` for a
   * site of Comark pages. Without it, Comark reads the fences and plain Markdown the files.
   */
  adapter?: Adapter;
}

/** Returns the config as it is. It is here for the types an editor shows while you write it. */
export function defineConfig(config: Config): Config {
  return config;
}
