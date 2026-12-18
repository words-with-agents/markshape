// What `markshape` does with no command: loads the config, finds the files and checks them.
import { existsSync, globSync, readFileSync } from "node:fs";
import { join, matchesGlob, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { failure, FailureError } from "readerly";
import { isRecord } from "./attrs.ts";
import { markdown } from "./markdown.ts";
import type { BlockSchema } from "./model.ts";
import { readAsNested, safeParse } from "./parse.ts";
import { REPORT_SCHEMA, type Report } from "./schema.ts";
import type { Adapter, Block, Issue, Node } from "./types.ts";

const CONFIG_FILE = "markshape.config.ts";

/** A whole-file schema of `config.files`, with the glob that picks its files. */
interface FileRule {
  glob: string;
  schema: BlockSchema;
  split?: "h2";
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

function isBlockSchema(value: unknown): value is BlockSchema {
  return isRecord(value) && value.kind === "block" && typeof value.name === "string";
}

function isAdapter(value: unknown): value is Adapter {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.read === "function" &&
    typeof value.write === "function"
  );
}

/** Imports the config with Node's own type stripping, so a project needs no build step for it. */
export async function loadConfig(cwd: string, given: string | undefined): Promise<Loaded> {
  const path = given ?? CONFIG_FILE;
  const file = resolve(cwd, path);
  if (!existsSync(file)) {
    throw cannotRun(
      "config",
      `No ${path} in ${cwd}.`,
      given === undefined
        ? `Create ${CONFIG_FILE} with \`export default defineConfig({ blocks: [...] })\`, or pass --config <path>.`
        : "Pass the path of an existing config to --config.",
    );
  }
  let module: unknown;
  try {
    module = await import(pathToFileURL(file).href);
  } catch (error) {
    throw cannotRun(
      "config",
      `${path} did not load: ${error instanceof Error ? error.message : String(error)}`,
      `Run \`node ${path}\` to see where it fails.`,
    );
  }
  return readConfig(isRecord(module) ? module.default : undefined, path);
}

/** Checks a config object, from the file at `path` or handed over by a caller that names it so. */
export function readConfig(config: unknown, path: string): Loaded {
  if (!isRecord(config)) {
    throw cannotRun(
      "config",
      `${path} has no default export.`,
      "Add `export default defineConfig({ blocks: [...] })`.",
    );
  }
  const blocks: unknown = config.blocks ?? [];
  const files = config.files ?? {};
  if (!Array.isArray(blocks) || !blocks.every(isBlockSchema)) {
    throw cannotRun(
      "config",
      `\`blocks\` in ${path} is not a list of block schemas.`,
      "Give it the schemas that `block()` returns, such as `blocks: [TrailCard]`.",
    );
  }
  if (!isRecord(files)) {
    throw cannotRun(
      "config",
      `\`files\` in ${path} is not an object.`,
      'Map a glob to a schema, such as `files: { "routes/*.md": RouteGuide }`.',
    );
  }
  const { adapter } = config;
  if (adapter !== undefined && !isAdapter(adapter)) {
    throw cannotRun(
      "config",
      `\`adapter\` in ${path} is not an adapter.`,
      "Give it what an adapter's function returns, such as `adapter: comark()`.",
    );
  }
  const rules = Object.entries(files).map(([glob, rule]): FileRule => {
    if (isBlockSchema(rule)) return { glob, schema: rule };
    if (isRecord(rule) && isBlockSchema(rule.schema)) {
      if (rule.split === "h2") return { glob, schema: rule.schema, split: "h2" };
      if (isAdapter(rule.adapter)) return { glob, schema: rule.schema, adapter: rule.adapter };
    }
    throw cannotRun(
      "config",
      `\`files["${glob}"]\` in ${path} is not a schema.`,
      'Give it a schema, `{ schema, split: "h2" }` for one block per section, or `{ schema, adapter }` for another adapter.',
    );
  });
  if (blocks.length === 0 && rules.length === 0) {
    throw cannotRun(
      "config",
      `${path} names no schema.`,
      "Add `blocks` for Comark fences or `files` for whole Markdown files.",
    );
  }
  return { path, blocks, files: rules, ...(adapter && { adapter }) };
}

/** The files the globs match, as paths from `cwd` with forward slashes, sorted. */
export function findFiles(cwd: string, globs: readonly string[]): string[] {
  const found = new Set<string>();
  for (const glob of globs) {
    const entries = globSync(glob, {
      cwd,
      withFileTypes: true,
      // `**/*.md` would otherwise read the README of every installed package.
      exclude: (entry) => entry.name === "node_modules" || entry.name === ".git",
    });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      found.add(relative(cwd, join(entry.parentPath, entry.name)).split(sep).join("/"));
    }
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

const OPENER = /^\s*:{2,}([\w.-]+)/;
const CODE_FENCE = /^\s*(`{3,}|~{3,})/;

/** The line of every `::name` opener outside a code block, by name, in file order. */
function openerLines(source: string): Map<string, number[]> {
  const lines = new Map<string, number[]>();
  let code: string | undefined;
  for (const [index, line] of source.split("\n").entries()) {
    const fence = CODE_FENCE.exec(line)?.[1];
    if (code !== undefined) {
      if (fence?.startsWith(code)) code = undefined;
      continue;
    }
    if (fence !== undefined) {
      code = fence;
      continue;
    }
    const name = OPENER.exec(line)?.[1];
    if (name === undefined) continue;
    lines.set(name, [...(lines.get(name) ?? []), index + 1]);
  }
  return lines;
}

/**
 * Comark's tree has no positions, so the line of a fence is the line of its `::name` in the
 * source. Blocks and openers of one name are paired in order, and only when there are as many of
 * each: an inline `:name` or an opener in an indented code block would shift every later pair.
 */
function addLines(blocks: readonly Block[], source: string): void {
  const lines = openerLines(source);
  for (const [name, found] of lines) {
    const named = blocks.filter((block) => block.name === name);
    if (named.length !== found.length) continue;
    for (const [index, block] of named.entries()) {
      const line = found[index];
      if (line !== undefined) block.line = line;
    }
  }
}

/** Every `block` node under the nodes, by the `children` it shares with the block an adapter returned for it. */
function blockNodes(nodes: readonly Node[], found = new Map<Node[], Node>()): Map<Node[], Node> {
  for (const node of nodes) {
    if (!node.children) continue;
    if (node.type === "block") found.set(node.children, node);
    blockNodes(node.children, found);
  }
  return found;
}

/** `markshape/comark` needs the `comark` package, an optional peer that only fences call for. */
async function fenceAdapter(): Promise<Adapter> {
  try {
    const { comark } = await import("./comark.ts");
    return comark();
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
  const fences =
    config.blocks.length === 0 ? undefined : (config.adapter ?? (await fenceAdapter()));
  const byName = new Map(config.blocks.map((schema) => [schema.name, schema]));

  for (const file of files) {
    const source = read(join(cwd, file));
    const issues: Issue[] = [];
    const parse = (schema: BlockSchema, block: Block): void => {
      report.blocks++;
      issues.push(...safeParse(schema, block).issues);
    };
    // The fences of the file, once a whole-file read by the adapter of `blocks` has given them.
    let inside: Block[] | undefined;
    for (const { glob, schema, split, adapter = config.adapter } of config.files) {
      if (!matchesGlob(file, glob)) continue;
      if (!adapter || split) {
        const plain = markdown({ name: schema.name, ...(split && { split }) });
        for (const block of plain.read(source, { file, blocks: [schema] })) parse(schema, block);
        continue;
      }
      const [page, ...rest] = await adapter.read(source, {
        file,
        whole: schema,
        blocks: config.blocks,
      });
      if (!page) continue;
      addLines(rest, source);
      const nodes = blockNodes(page.children);
      // A nested block's issue is told at the line of its fence, as the fence's own would be.
      for (const block of rest) {
        const node = nodes.get(block.children);
        if (node && block.line !== undefined) node.line = block.line;
      }
      parse(schema, page);
      if (adapter.name !== fences?.name) continue;
      // A fence the file's schema read as a nested block has its issues there already.
      inside ??= rest.filter((block) => {
        const node = nodes.get(block.children);
        return !node || !readAsNested(node);
      });
    }
    if (fences && !inside) {
      inside = await fences.read(source, { file, blocks: config.blocks });
      addLines(inside, source);
    }
    for (const block of inside ?? []) {
      const schema = byName.get(block.name);
      if (schema) parse(schema, block);
    }
    // A reader fixes a file from the top, whichever schema found the issue.
    issues.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    for (const issue of issues) report.issues.push({ ...issue, file });
  }
  return report;
}
