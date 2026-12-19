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

// Comark's parser removes a value it refuses before anyone reads the tree, so the attributes of an
// component are noted first, under the `$` key Comark keeps for its own notes on an element. A user
// plugin runs before Comark's `security`, which is what removes them.
const noteBindings = /* @__PURE__ */ defineComarkPlugin(() => ({
  name: "markshape-bindings",
  post(state) {
    // A streaming parse hands back the nodes it read before, which hold their notes already.
    note(state.tree.nodes.slice(state.reusableNodes?.length ?? 0));
  },
}));

function note(children: readonly Node[]): void {
  for (const child of children) {
    if (!isElement(child)) continue;
    const [, attrs, ...inner] = child;
    const written = Object.entries(attrs).filter(([key]) => key !== "$");
    if (written.length > 0 && isComponent(child)) {
      const notes: Record<string, unknown> = (attrs.$ ??= {});
      notes.written = Object.fromEntries(written);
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

// Every component element gets its block, read against `data`. A highlighted code block, raw HTML
// and a mark hold no component, so the walk stops there.
function register(nodes: readonly Node[], data: Data): void {
  for (const node of nodes) {
    if (!isElement(node) || node[1].$?.html) continue;
    const kind = typeOf(node);
    if (kind === "code" || kind === "inlineCode") continue;
    if (isComponent(node)) registerBlock(node, componentBlock(node, data));
    register(childrenOf(node), data);
  }
}

// A `span` (`[text]{.class}`) and a task checkbox are no component, nor is an alert.
function isComponent(node: Element): boolean {
  return typeOf(node) === "block" && !["blockquote", "span", "input"].includes(node[0]);
}

function componentBlock(node: Element, data: Data): Block {
  const [tag, attrs] = node;
  const { read, unbound, refused, bound, written } = props(tag, attrs, data);
  const left = Object.keys(unbound).length + Object.keys(refused).length > 0;
  return {
    name: tag,
    props: read,
    children: childrenOf(node).slice(),
    ...(Object.keys(unbound).length === 0 ? {} : { unbound }),
    ...(Object.keys(refused).length === 0 ? {} : { unsafe: refused }),
    ...(Object.keys(bound).length === 0 ? {} : { bound }),
    // `props` holds the others in the order they are written, so only these need a note.
    ...(left ? { written } : {}),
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

// Auto-close appends one closer per open fence, and the open fences are the outermost blocks on
// the way down to the last node.
function markOpen(nodes: readonly Node[], closing: number): void {
  let open = closing;
  for (let node = nodes.at(-1); node !== undefined && open > 0; node = childrenOf(node).at(-1)) {
    const block = blockOf(node);
    if (!block) continue;
    block.open = true;
    open--;
  }
}

// The fence closers at the end of a source: lines of colons alone, blank lines aside.
function closers(source: string): number {
  let end = source.length;
  while (end > 0) {
    const ch = source.charCodeAt(end - 1);
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13) end--;
    else break;
  }
  let count = 0;
  while (end > 0) {
    const nl = source.lastIndexOf("\n", end - 1);
    const line = source.slice(nl + 1, end);
    if (CLOSER_LINE.test(line)) count++;
    else if (line.trim() !== "") break;
    end = nl;
  }
  return count;
}

// The props of a block, the bound ones that name nothing in `data`, by the path they gave, the ones
// Comark refuses, by the value they gave, the ones bound to a path, and every name as written.
function props(
  tag: string,
  attrs: Element[1],
  data: Data,
): {
  read: Record<string, unknown>;
  unbound: Record<string, string>;
  refused: Record<string, unknown>;
  bound: Record<string, string>;
  written: string[];
} {
  const out: Record<string, unknown> = {};
  const unbound: Record<string, string> = {};
  const refused: Record<string, unknown> = {};
  const bound: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "$") continue;
    if (!key.startsWith(":")) own(out, key, value);
    else if (typeof value !== "string") own(out, key.slice(1), value);
    else {
      const name = key.slice(1);
      const read = binding(value, data);
      if (read === undefined) own(unbound, name, value);
      else if (unsafe(tag, name, read)) own(refused, name, read);
      else {
        own(out, name, read);
        if (!isJson(value)) own(bound, name, value);
      }
    }
  }
  // An attribute noted before Comark's parser removed it: the parser refused it.
  const notes: Record<string, unknown> = attrs.$ ?? {};
  const noted = entriesOf(notes.written);
  for (const [key, value] of noted) {
    if (Object.hasOwn(attrs, key)) continue;
    if (!key.startsWith(":")) own(refused, key, value);
    else if (typeof value === "string") own(refused, key.slice(1), binding(value, data) ?? value);
  }
  const written = noted.size > 0 ? [...noted.keys()] : Object.keys(attrs);
  return { read: out, unbound, refused, bound, written: written.filter((key) => key !== "$") };
}

function isJson(value: string): boolean {
  try {
    JSON.parse(value);
    return true;
  } catch {
    // Not JSON, so the binding is a path into the data.
    return false;
  }
}

// Assigning `__proto__` would set the prototype and lose the prop, so every key is defined as its own.
function own<V>(record: Record<string, V>, key: string, value: V): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

// `:count="3"` is the number and a bare `featured` arrives as `:featured="true"`.
function binding(value: string, data: Data): unknown {
  try {
    return JSON.parse(value);
  } catch {
    // Not JSON: the binding is a path into the page's data, such as `frontmatter.title`, which
    // Comark's renderers look up the same way.
  }
  try {
    return get(data, value);
  } catch {
    // A getter on the way threw, so the path gives nothing a block can read.
    return undefined;
  }
}

const NO_DATA = { frontmatter: {}, meta: {}, data: {}, props: {} };

// Comark's renderers leave out a bound value that is unsafe where it lands, such as a `javascript:`
// `href`. Its own resolver is asked, so the rule is Comark's.
function unsafe(tag: string, name: string, value: unknown): boolean {
  // The resolver assigns its result by key, which loses this one; it is no URL prop either.
  if (name === "__proto__") return false;
  try {
    const bound = { [`:${name}`]: typeof value === "string" ? JSON.stringify(value) : value };
    return !Object.hasOwn(resolveAttributes(bound, NO_DATA, { parseJson: true, tag }), name);
  } catch {
    // A value that cannot be read is kept, and `safeParse` reports it.
    return false;
  }
}
