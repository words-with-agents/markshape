// `markshape/comark`: the adapter for Comark fences. Comark's tree, compact tuples
// `[tag, attrs, ...children]`, is the node model, so this reads it and converts nothing: each
// component element is registered with the block it makes, and a block's children are the element's own.
import {
  autoCloseMarkdown,
  createMarkdownParser,
  createSerializedMarkdownParser,
  defineComarkPlugin,
} from "comark";
import type { ComarkParseFn } from "comark";
import { get, resolveAttributes } from "comark/utils";
import { entriesOf } from "./attrs.ts";
import { richProps, type BlockSchema } from "./model.ts";
import { blockOf, childrenOf, isElement, registerBlock, typeOf } from "./nodes.ts";
import { stringify } from "./stringify.ts";
import type { Adapter, Block, Element, Node } from "./types.ts";
import { blockNode } from "./write.ts";

export type { Adapter, Block, Element, Node } from "./types.ts";
export { typeOf } from "./nodes.ts";

/** What `comark()` returns. Comark parses asynchronously, so `read` answers with a promise. */
export interface ComarkAdapter extends Adapter {
  /** Bound props read from the file's own `frontmatter` and `meta`, and from `data` when given. */
  read(
    source: string,
    options?: {
      file?: string;
      partial?: boolean;
      data?: Data;
      blocks?: readonly BlockSchema[];
      whole?: BlockSchema;
    },
  ): Promise<Block[]>;
  /**
   * The block of a component node a renderer already holds, without parsing again. `data` is what
   * its bound props read from, as Comark's renderers resolve them: `frontmatter`, `meta`, `data`, `props`.
   */
  from(node: Element, options?: { data?: Data }): Block;
}

/** What `:prop="frontmatter.title"` reads from. */
export type Data = Record<string, unknown>;

// Note component attributes before Comark's security plugin removes unsafe values.
const noteBindings = /* @__PURE__ */ defineComarkPlugin(() => ({
  name: "markshape-bindings",
  post(state) {
    note(state.tree.nodes.slice(state.reusableNodes?.length ?? 0));
  },
}));

function note(children: readonly Node[]): void {
  for (const child of children) {
    if (!isElement(child)) continue;
    const [, attrs, ...inner] = child;
    const written = Object.entries(attrs).filter(([key]) => key !== "$");
    if (written.length > 0 && isComponent(child)) {
      ((attrs.$ ??= {}) as Record<string, unknown>).written = Object.fromEntries(written);
    }
    note(inner);
  }
}

// `autoUnwrap` would drop the paragraph around a block's only line, and a block inside that line
// could then not be told from a nested one. `headingIds` would add an `id` nobody wrote.
const PARSER = { autoUnwrap: false, headingIds: false, plugins: [/* @__PURE__ */ noteBindings()] };
const CLOSER_LINE = /^\s*:{2,}\s*$/;
const FENCE_OPENER = /^(:{2,})([A-Za-z][\w-]*)(?:\{[^\n]*\})?[ \t]*\r?\n/;
const FENCE_ANY_OPEN = /^[ \t]*(:{2,})[A-Za-z][\w-]*/;
const CODE_FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})/;
const SAFE_BLOCK_START = /^(?:#{1,6}[ \t]+\S|[A-Za-z])/;
// Commit a newly completed prefix chunk once the uncached tail grows past this many characters.
const STREAM_COMMIT_THRESHOLD = 384;

interface StreamCache {
  opener: string;
  openerColons: number;
  committedPrefix: string;
  data: Data | undefined;
  file: string | undefined;
  children: Node[];
}

/**
 * Finds the last safe split offset inside an open top-level fence body, keeping at least one
 * blank-line-separated block in the tail so a later token cannot alter committed blocks.
 * Returns -1 if no safe split exists or if syntax makes splitting unsafe (HTML blocks, YAML props).
 */
function findSafeSplit(source: string, start: number, openerColons: number): number {
  let pos = start;
  let codeChar = "";
  let codeLen = 0;
  let nestedDepth = 0;
  let sawBlank = false;
  let prevCandidate = -1;
  let lastCandidate = -1;
  let firstLine = true;

  while (pos < source.length) {
    const nl = source.indexOf("\n", pos);
    const end = nl < 0 ? source.length : nl;
    const line = source.slice(pos, end);
    const trimmed = line.trim();

    if (firstLine) {
      firstLine = false;
      // Frontmatter-style YAML props inside a fence (`::block\n---\n...`) cannot be split away.
      if (trimmed === "---") return -1;
    }

    if (codeLen > 0) {
      const closeFence = CODE_FENCE_OPEN.exec(line);
      if (
        closeFence?.[1] &&
        closeFence[1][0] === codeChar &&
        closeFence[1].length >= codeLen &&
        line.slice(closeFence[0].length).trim() === ""
      ) {
        codeChar = "";
        codeLen = 0;
      }
      sawBlank = false;
    } else if (trimmed === "") {
      sawBlank = true;
    } else {
      if (sawBlank && nestedDepth === 0 && SAFE_BLOCK_START.test(line)) {
        prevCandidate = lastCandidate;
        lastCandidate = pos;
      }
      sawBlank = false;

      if (trimmed.startsWith("<")) return -1;
      const codeOpen = CODE_FENCE_OPEN.exec(line);
      if (codeOpen?.[1]) {
        codeChar = codeOpen[1][0] ?? "";
        codeLen = codeOpen[1].length;
      } else if (FENCE_ANY_OPEN.test(line)) {
        nestedDepth++;
      } else if (CLOSER_LINE.test(line)) {
        if (nestedDepth > 0) nestedDepth--;
        else if (trimmed.length >= openerColons) break;
      }
    }

    if (nl < 0) break;
    pos = nl + 1;
  }

  return prevCandidate;
}

/** Reads every `::name{attrs}` fence of a Comark source as a block, nested ones included. */
export function comark(): ComarkAdapter {
  // Made on the first read, so `from` and `write` build no parser.
  let whole: ComarkParseFn | undefined;
  let streamed: ComarkParseFn | undefined;
  let cache: StreamCache | undefined;
  let cachedFor: readonly BlockSchema[] | undefined;

  async function readFresh(
    source: string,
    file: string | undefined,
    partial: boolean,
    data: Data | undefined,
    page?: BlockSchema,
  ): Promise<Block[]> {
    // A finished file is read as written. Only a block a model is still writing gets Comark's
    // auto-close, which also ends the half-typed bold or link at its tail.
    let document;
    if (partial) {
      streamed ??= createSerializedMarkdownParser(PARSER);
      document = await streamed(source, { streaming: true });
    } else {
      whole ??= createMarkdownParser({ ...PARSER, autoClose: false });
      document = await whole(source);
    }
    const nodes = document.nodes;
    register(nodes, { frontmatter: document.frontmatter, meta: document.meta, ...data });
    const blocks: Block[] = [];
    collect(nodes, file, blocks);
    if (partial) markOpen(nodes, closers(autoCloseMarkdown(source)) - closers(source));
    if (page) {
      blocks.unshift({
        name: page.name,
        props: { ...document.frontmatter },
        children: nodes,
        ...(file !== undefined && { file }),
        line: 1,
      });
    }
    return blocks;
  }

  async function readWithCache(
    active: StreamCache,
    source: string,
    file: string | undefined,
    data: Data | undefined,
  ): Promise<Block[] | undefined> {
    const tailSource = active.opener + source.slice(active.committedPrefix.length);
    streamed ??= createSerializedMarkdownParser(PARSER);
    const tailDoc = await streamed(tailSource, { streaming: true });
    const tailRoot = tailDoc.nodes[0];
    register(tailDoc.nodes, { frontmatter: tailDoc.frontmatter, meta: tailDoc.meta, ...data });
    const tailBlock = tailRoot && blockOf(tailRoot);
    if (!tailRoot || !isElement(tailRoot) || !tailBlock) return undefined;
    // Comark reuses the nodes of an earlier parse, so the root is not changed: a new one holds the
    // committed children before the tail's.
    const [tag, attrs] = tailRoot;
    const outer: Element = [tag, attrs, ...active.children, ...childrenOf(tailRoot)];
    tailBlock.children = childrenOf(outer).slice();
    registerBlock(outer, tailBlock);
    const nodes = [outer];
    const blocks: Block[] = [];
    collect(nodes, file, blocks);
    markOpen(nodes, closers(autoCloseMarkdown(tailSource)) - closers(tailSource));
    return blocks;
  }

  async function commitChunk(
    opener: string,
    openerColons: number,
    chunk: string,
    data: Data | undefined,
  ): Promise<Node[] | undefined> {
    const close = ":".repeat(openerColons);
    whole ??= createMarkdownParser({ ...PARSER, autoClose: false });
    const chunkDoc = await whole(`${opener}${chunk}\n${close}\n`);
    const chunkRoot = chunkDoc.nodes[0];
    if (!chunkRoot || !isElement(chunkRoot) || chunkDoc.nodes.length !== 1) return undefined;
    register(chunkDoc.nodes, { frontmatter: chunkDoc.frontmatter, meta: chunkDoc.meta, ...data });
    return blockOf(chunkRoot) ? childrenOf(chunkRoot).slice() : undefined;
  }

  async function blocksIn(
    source: string,
    file: string | undefined,
    partial: boolean,
    data: Data | undefined,
  ): Promise<Block[]> {
    if (!partial) {
      cache = undefined;
      return readFresh(source, file, false, data);
    }

    // Incremental reuse of completed blocks inside a single streaming top-level fence.
    // Reference link definitions (`]:`) anywhere in the document can affect earlier text.
    if (!source.includes("]:")) {
      if (
        cache &&
        cache.data === data &&
        cache.file === file &&
        source.startsWith(cache.committedPrefix)
      ) {
        if (source.length - cache.committedPrefix.length >= STREAM_COMMIT_THRESHOLD) {
          const nextSplit = findSafeSplit(source, cache.committedPrefix.length, cache.openerColons);
          if (nextSplit > cache.committedPrefix.length) {
            const part = await commitChunk(
              cache.opener,
              cache.openerColons,
              source.slice(cache.committedPrefix.length, nextSplit),
              data,
            );
            if (part) {
              cache.children = [...cache.children, ...part];
              cache.committedPrefix = source.slice(0, nextSplit);
            }
          }
        }
        const blocks = await readWithCache(cache, source, file, data);
        if (blocks) return blocks;
        cache = undefined;
      } else {
        cache = undefined;
        const openMatch = FENCE_OPENER.exec(source);
        if (openMatch?.[1] && source.length - openMatch[0].length >= STREAM_COMMIT_THRESHOLD) {
          const opener = openMatch[0];
          const openerColons = openMatch[1].length;
          const split = findSafeSplit(source, opener.length, openerColons);
          if (split > opener.length) {
            const part = await commitChunk(
              opener,
              openerColons,
              source.slice(opener.length, split),
              data,
            );
            if (part) {
              cache = {
                opener,
                openerColons,
                committedPrefix: source.slice(0, split),
                data,
                file,
                children: part,
              };
              const blocks = await readWithCache(cache, source, file, data);
              if (blocks) return blocks;
              cache = undefined;
            }
          }
        }
      }
    } else {
      cache = undefined;
    }

    return readFresh(source, file, true, data);
  }

  return {
    name: "comark",
    async read(source, options) {
      const { file, partial, data, whole: page } = options ?? {};
      const schemas = page ? [page, ...(options?.blocks ?? [])] : options?.blocks;
      // A block kept from an earlier increment holds the rich props of the schemas it was read with.
      if (!sameItems(cachedFor, schemas)) cache = undefined;
      cachedFor = schemas;
      // The stream cache keeps the inside of one fence, and a page is every node of the file.
      const blocks = page
        ? await readFresh(source, file, partial === true, data, page)
        : await blocksIn(source, file, partial === true, data);
      if (!schemas || schemas.length === 0) return blocks;
      for (const block of blocks) {
        for (const key of richProps(schemas, block.name)) {
          const value = block.props[key];
          if (typeof value !== "string") continue;
          whole ??= createMarkdownParser({ ...PARSER, autoClose: false });
          // One line of Markdown is one paragraph. Anything else stays the text it was written as.
          const [line, ...rest] = (await whole(value)).nodes;
          if (line !== undefined && typeOf(line) === "paragraph" && rest.length === 0) {
            register([line], {});
            block.props[key] = childrenOf(line);
          }
        }
      }
      return blocks;
    },
    write(block) {
      return stringify([blockNode(block)]);
    },
    from(node, options) {
      register([node], options?.data ?? {});
      const block = blockOf(node);
      if (!block) throw new TypeError(`comark().from() takes a component node, not <${node[0]}>.`);
      return block;
    },
  };
}

function sameItems(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === b) return true;
  return a?.length === b?.length && a?.every((item, index) => item === b?.[index]) === true;
}

function register(nodes: readonly Node[], data: Data): void {
  for (const node of nodes) {
    if (!isElement(node) || node[1].$?.html) continue;
    const kind = typeOf(node);
    if (kind === "code" || kind === "inlineCode") continue;
    if (isComponent(node)) registerBlock(node, componentBlock(node, data));
    register(childrenOf(node), data);
  }
}

function isComponent(node: Element): boolean {
  return typeOf(node) === "block" && !["blockquote", "span", "input"].includes(node[0]);
}

function componentBlock(node: Element, data: Data): Block {
  const [tag, attrs] = node;
  const { read, unbound, refused, bound, written } = props(tag, attrs, data);
  const hasUnbound = Object.keys(unbound).length > 0;
  const hasRefused = Object.keys(refused).length > 0;
  return {
    name: tag,
    props: read,
    children: childrenOf(node).slice(),
    ...(hasUnbound && { unbound }),
    ...(hasRefused && { unsafe: refused }),
    ...(Object.keys(bound).length > 0 && { bound }),
    ...((hasUnbound || hasRefused) && { written }),
  };
}

function collect(nodes: readonly Node[], file: string | undefined, blocks: Block[]): void {
  for (const node of nodes) {
    const block = blockOf(node);
    if (block) {
      if (file !== undefined) block.file = file;
      blocks.push(block);
    }
    collect(childrenOf(node), file, blocks);
  }
}

function markOpen(nodes: readonly Node[], closing: number): void {
  let open = closing;
  for (let node = nodes.at(-1); node !== undefined && open > 0; node = childrenOf(node).at(-1)) {
    const block = blockOf(node);
    if (!block) continue;
    block.open = true;
    open--;
  }
}

function closers(source: string): number {
  let count = 0;
  for (const line of source.trimEnd().split("\n").reverse()) {
    if (CLOSER_LINE.test(line)) count++;
    else if (line.trim() !== "") break;
  }
  return count;
}

function props(tag: string, attrs: Element[1], data: Data) {
  const out: Record<string, unknown> = {};
  const unbound: Record<string, string> = {};
  const refused: Record<string, unknown> = {};
  const bound: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "$") continue;
    if (!key.startsWith(":") || typeof value !== "string") {
      own(out, key.replace(/^:/, ""), value);
      continue;
    }
    const name = key.slice(1);
    const { value: read, literal } = readBinding(value, data);
    if (read === undefined) own(unbound, name, value);
    else if (unsafe(tag, name, read)) own(refused, name, read);
    else {
      own(out, name, read);
      if (!literal) own(bound, name, value);
    }
  }
  const noted = entriesOf((attrs.$ as Record<string, unknown> | undefined)?.written);
  for (const [key, value] of noted) {
    if (Object.hasOwn(attrs, key)) continue;
    if (!key.startsWith(":")) own(refused, key, value);
    else if (typeof value === "string")
      own(refused, key.slice(1), readBinding(value, data).value ?? value);
  }
  const written = (noted.size > 0 ? [...noted.keys()] : Object.keys(attrs)).filter(
    (key) => key !== "$",
  );
  return { read: out, unbound, refused, bound, written };
}

// Define as own property so `__proto__` is kept instead of mutating the prototype.
function own<V>(record: Record<string, V>, key: string, value: V): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function readBinding(value: string, data: Data): { value: unknown; literal: boolean } {
  try {
    return { value: JSON.parse(value), literal: true };
  } catch {
    // Not JSON: resolve as a path into `data`, matching Comark's renderers.
  }
  try {
    return { value: get(data, value), literal: false };
  } catch {
    return { value: undefined, literal: false };
  }
}

const NO_DATA = { frontmatter: {}, meta: {}, data: {}, props: {} };

function unsafe(tag: string, name: string, value: unknown): boolean {
  if (name === "__proto__") return false;
  try {
    const bound = { [`:${name}`]: typeof value === "string" ? JSON.stringify(value) : value };
    return !Object.hasOwn(resolveAttributes(bound, NO_DATA, { parseJson: true, tag }), name);
  } catch {
    return false;
  }
}
