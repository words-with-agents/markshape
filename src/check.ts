// What `markshape` does with no command: loads the config, finds the files and checks them.
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, matchesGlob, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { failure, FailureError } from "readerly";
import { isRecord } from "./attrs.ts";
import type { BlockSchema } from "./model.ts";
import { blockOf, childrenOf } from "./nodes.ts";
import { readAsNested, safeParse } from "./parse.ts";
import { REPORT_SCHEMA, type Report } from "./schema.ts";
import type { Adapter, Block, Issue, Node } from "./types.ts";

const CONFIG_FILE = "markshape.config.ts";
const OPENER = /^\s*:{2,}([\w.-]+)/;
const CODE_FENCE = /^\s*(`{3,}|~{3,})/;

/** A whole-file schema of `config.files`, with the glob that picks its files. */
interface FileRule {
  glob: string;
  schema: BlockSchema;
  adapter?: Adapter;
}

/** The config as the commands read it. */
export interface Loaded {
  /** The config's path as the user would type it, for messages. */
  path: string;
  blocks: readonly BlockSchema[];
  files: readonly FileRule[];
  /** `Config.adapter`: what reads the fences, and the files of a rule that names no adapter. */
  adapter?: Adapter;
}

/** "Cannot run" is exit 2, which readerly gives a `usage` failure and not a `config` one. */
export function cannotRun(kind: "usage" | "config", message: string, fix: string): FailureError {
  return new FailureError(failure(kind, message, { fix, exitCode: 2 }));
}

const isBlockSchema = (value: unknown): value is BlockSchema =>
  isRecord(value) && value.kind === "block" && typeof value.name === "string";

const isAdapter = (value: unknown): value is Adapter =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.read === "function" &&
  typeof value.write === "function";

/** What to do when `cwd` has no config and the user named none. Only a `bare` call is one to repeat elsewhere. */
function noConfigFix(cwd: string, bare: boolean): string {
  const create = `Create ${CONFIG_FILE} like the one in https://github.com/words-with-agents/markshape#use`;
  if (!bare) return `${create}, or pass --config <path>.`;
  for (let dir = cwd; dir !== dirname(dir); dir = dirname(dir)) {
    if (existsSync(join(dirname(dir), CONFIG_FILE))) {
      return `Run \`cd ${relative(cwd, dirname(dir))} && npx markshape\` to use the one there.`;
    }
  }
  return `${create}, then run \`npx markshape\`. Or pass --config <path>.`;
}

/** Imports the config with Node's own type stripping, so a project needs no build step for it. */
export async function loadConfig(
  cwd: string,
  given: string | undefined,
  bare = false,
): Promise<Loaded> {
  const path = given ?? CONFIG_FILE;
  const file = resolve(cwd, path);
  if (!existsSync(file)) {
    throw cannotRun(
      "config",
      `No ${path} in ${cwd}.`,
      given === undefined
        ? noConfigFix(cwd, bare)
        : "Pass the path of an existing config to --config.",
    );
  }
  let module: unknown;
  try {
    module = await import(pathToFileURL(file).href);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Node gives the same code to a missing file, which no install brings back.
    const notInstalled =
      isRecord(error) &&
      error.code === "ERR_MODULE_NOT_FOUND" &&
      message.startsWith("Cannot find package ");
    throw cannotRun(
      "config",
      `${path} did not load: ${message}`,
      notInstalled
        ? "Install the project's dependencies."
        : `Run \`node ${path}\` to see where it fails.`,
    );
  }
  return readConfig(isRecord(module) ? module.default : undefined, path);
}

/** Checks a config object, from the file at `path` or handed over by a caller that names it so. */
export function readConfig(config: unknown, path: string): Loaded {
  const fail: (message: string, fix: string) => never = (message, fix) => {
    throw cannotRun("config", message, fix);
  };
  if (!isRecord(config)) {
    fail(`${path} has no default export.`, "Add `export default defineConfig({ blocks: [...] })`.");
  }
  const blocks: unknown = config.blocks ?? [];
  const files = config.files ?? {};
  if (!Array.isArray(blocks) || !blocks.every(isBlockSchema)) {
    fail(
      `\`blocks\` in ${path} is not a list of block schemas.`,
      "Give it the schemas that `block()` returns, such as `blocks: [TrailCard]`.",
    );
  }
  if (!isRecord(files)) {
    fail(
      `\`files\` in ${path} is not an object.`,
      'Map a glob to a schema, such as `files: { "routes/*.md": RouteGuide }`.',
    );
  }
  const { adapter } = config;
  if (adapter !== undefined && !isAdapter(adapter)) {
    fail(
      `\`adapter\` in ${path} is not an adapter.`,
      "Give it what an adapter's function returns, such as `adapter: comark()`.",
    );
  }
  const rules = Object.entries(files).map(([glob, rule]): FileRule => {
    if (isBlockSchema(rule)) return { glob, schema: rule };
    if (isRecord(rule) && isBlockSchema(rule.schema) && isAdapter(rule.adapter)) {
      return { glob, schema: rule.schema, adapter: rule.adapter };
    }
    return fail(
      `\`files["${glob}"]\` in ${path} is not a schema.`,
      "Give it a schema or `{ schema, adapter }` for another adapter. `split` was removed: read sections with `sections` on the schema.",
    );
  });
  if (blocks.length === 0 && rules.length === 0) {
    fail(
      `${path} names no schema.`,
      "Add `blocks` for Comark fences or `files` for whole Markdown files.",
    );
  }
  return { path, blocks, files: rules, ...(adapter && { adapter }) };
}

/** The files the globs match, as paths from `cwd` with forward slashes, sorted. */
export function findFiles(cwd: string, globs: readonly string[]): string[] {
  const found = new Set<string>();
  for (const entry of globSync(globs, {
    cwd,
    withFileTypes: true,
    // `**/*.md` would otherwise read the README of every installed package.
    exclude: (entry) => entry.name === "node_modules" || entry.name === ".git",
  })) {
    if (entry.isFile())
      found.add(relative(cwd, join(entry.parentPath, entry.name)).split(sep).join("/"));
  }
  if (found.size === 0) {
    throw cannotRun(
      "usage",
      `No file matches ${globs.join(", ")} in ${cwd}.`,
      'Pass a glob that matches your Markdown files, such as `markshape "docs/**/*.md"`.',
    );
  }
  return [...found].sort();
}

/**
 * Comark's tree has no positions, so the line of a fence is the line of its `::name` in the
 * source. Blocks and openers of one name are paired in order, and only when there are as many of each.
 */
function addLines(blocks: readonly Block[], source: string): void {
  if (blocks.length === 0) return;
  const lines = new Map<string, number[]>();
  let code: string | undefined;
  let index = 0;
  for (const line of source.split("\n")) {
    index++;
    const fence = CODE_FENCE.exec(line)?.[1];
    if (code !== undefined) {
      if (fence?.startsWith(code)) code = undefined;
    } else if (fence !== undefined) {
      code = fence;
    } else {
      const name = OPENER.exec(line)?.[1];
      if (name !== undefined) {
        let list = lines.get(name);
        if (!list) {
          list = [];
          lines.set(name, list);
        }
        list.push(index);
      }
    }
  }
  if (lines.size === 0) return;
  const byBlockName = new Map<string, Block[]>();
  for (const block of blocks) {
    if (!lines.has(block.name)) continue;
    let list = byBlockName.get(block.name);
    if (!list) {
      list = [];
      byBlockName.set(block.name, list);
    }
    list.push(block);
  }
  for (const [name, named] of byBlockName) {
    const found = lines.get(name)!;
    if (named.length === found.length) {
      for (let i = 0; i < named.length; i++) named[i]!.line = found[i];
    }
  }
}

/** Matches any Comark component opener (`:name` or `::name`) that can normalize to one of `names`. */
function comarkFenceHint(blocks: readonly BlockSchema[]): RegExp | undefined {
  const parts: string[] = [];
  for (const schema of blocks) {
    // Repeated separators survive normalization, so leave unusual names to the parser.
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/i.test(schema.name)) return undefined;
    parts.push(schema.name.replaceAll("-", "[-_.]?"));
  }
  return parts.length > 0 ? new RegExp(`:\\s*(?:${parts.join("|")})`, "i") : undefined;
}

/** Blocks already parsed as nested fragments of the page. */
function nestedBlocks(nodes: readonly Node[], found = new Set<Block>()): Set<Block> {
  for (const node of nodes) {
    const block = blockOf(node);
    if (block && readAsNested(node)) found.add(block);
    nestedBlocks(childrenOf(node), found);
  }
  return found;
}

/** `markshape/comark` needs the `comark` package, an optional peer that only fences call for. */
async function fenceAdapter(): Promise<Adapter> {
  try {
    return (await import("./comark.ts")).comark();
  } catch (error) {
    if (!isRecord(error) || error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    throw cannotRun(
      "config",
      "Checking `blocks` reads Comark fences, and the comark package is not installed.",
      "Install it next to markshape: `npm install -D comark`.",
    );
  }
}

/** Checks the fences of every file against `blocks`, and each file a glob of `files` matches. */
export async function check(
  config: Loaded,
  files: readonly string[],
  cwd: string,
  // Vite Doctor records what a rule reads, so its extension reads through Doctor's file system.
  read: (file: string) => string = (file) => readFileSync(file, "utf8"),
): Promise<Report> {
  const report: Report = { schema: REPORT_SCHEMA, files: files.length, blocks: 0, issues: [] };
  const hasBlocks = config.blocks.length > 0;
  const defaultFences = hasBlocks && config.adapter === undefined;
  const fenceHint = defaultFences ? comarkFenceHint(config.blocks) : undefined;
  const fenceAdapterName = hasBlocks ? (config.adapter?.name ?? "comark") : undefined;
  let fences: Adapter | undefined = hasBlocks ? config.adapter : undefined;
  const byName = new Map(config.blocks.map((schema) => [schema.name, schema]));
  let markdownFactory: typeof import("./markdown.ts").markdown | undefined;
  const markdownAdapters = new Map<string, Adapter>();
  const markdownFor = async (name: string): Promise<Adapter> => {
    let adapter = markdownAdapters.get(name);
    if (!adapter) {
      markdownFactory ??= (await import("./markdown.ts")).markdown;
      adapter = markdownFactory({ name });
      markdownAdapters.set(name, adapter);
    }
    return adapter;
  };

  for (const file of files) {
    const source = read(join(cwd, file));
    const issues: Issue[] = [];
    const parse = (schema: BlockSchema, block: Block): void => {
      report.blocks++;
      issues.push(...safeParse(schema, block).issues);
    };
    // The fences of the file, once a whole-file read by the adapter of `blocks` has given them.
    let inside: Block[] | undefined;
    for (const { glob, schema, adapter = config.adapter } of config.files) {
      if (!matchesGlob(file, glob)) continue;
      const [page, ...rest] = await (adapter ?? (await markdownFor(schema.name))).read(source, {
        file,
        whole: schema,
        blocks: adapter ? config.blocks : [],
      });
      if (!page) continue;
      if (rest.length > 0) addLines(rest, source);
      parse(schema, page);
      if (adapter && adapter.name === fenceAdapterName && !inside) {
        // A fence the file's schema read as a nested block has its issues there already.
        const nested = nestedBlocks(page.children);
        inside = rest.filter((block) => !nested.has(block));
      }
    }
    if (hasBlocks && !inside && (!fenceHint || fenceHint.test(source))) {
      fences ??= await fenceAdapter();
      inside = await fences.read(source, { file, blocks: config.blocks });
      if (inside.length > 0) addLines(inside, source);
    }
    for (const block of inside ?? []) {
      const schema = byName.get(block.name);
      if (schema) parse(schema, block);
    }
    // A reader fixes a file from the top, whichever schema found the issue.
    issues.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    for (const found of issues) report.issues.push({ ...found, file });
  }
  return report;
}
