import type { BlockSchema } from "./model.ts";

/** `markshape.config.ts`: `blocks` are checked in the fences of every file, `files` maps a glob to the schema of a whole file. */
export interface Config {
  blocks?: readonly BlockSchema[];
  files?: Record<string, BlockSchema | { schema: BlockSchema; split: "h2" }>;
}

/** Returns the config as it is. It is here for the types an editor shows while you write it. */
export function defineConfig(config: Config): Config {
  return config;
}
