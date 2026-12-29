// `markshape/comark`: the adapter for Comark fences. Comark's tree, compact tuples
// `[tag, attrs, ...children]`, is the node model, so this reads it and converts nothing: each
// component element is registered with the block it makes, and a block's children are the element's own.
import { autoCloseMarkdown, createMarkdownParser, defineComarkPlugin } from "comark";
import type { ComarkParseFn } from "comark";
// `markshape/comark`: the adapter for Comark fences. Comark's tree, compact tuples
// `[tag, attrs, ...children]`, is the node model, so this reads it and converts nothing: each
// component element is registered with the block it makes, and a block's children are the element's own.
import { get, resolveAttributes } from "comark/utils";
// `markshape/comark`: the adapter for Comark fences. Comark's tree, compact tuples
// `[tag, attrs, ...children]`, is the node model, so this reads it and converts nothing: each
// component element is registered with the block it makes, and a block's children are the element's own.
import { tryJson, entriesOf } from "./attrs.ts";
// `markshape/comark`: the adapter for Comark fences. Comark's tree, compact tuples
// `[tag, attrs, ...children]`, is the node model, so this reads it and converts nothing: each
// component element is registered with the block it makes, and a block's children are the element's own.
import { richProps, type BlockSchema } from "./model.ts";
// `markshape/comark`: the adapter for Comark fences. Comark's tree, compact tuples
// `[tag, attrs, ...children]`, is the node model, so this reads it and converts nothing: each
// component element is registered with the block it makes, and a block's children are the element's own.
import { blockOf, childrenOf, isElement, registerBlock, typeOf } from "./nodes.ts";
// `markshape/comark`: the adapter for Comark fences. Comark's tree, compact tuples
// `[tag, attrs, ...children]`, is the node model, so this reads it and converts nothing: each
// component element is registered with the block it makes, and a block's children are the element's own.
import { stringify } from "./stringify.ts";
import type { Adapter, Block, Element, Node } from "./types.ts";
// `markshape/comark`: the adapter for Comark fences. Comark's tree, compact tuples
// `[tag, attrs, ...children]`, is the node model, so this reads it and converts nothing: each
// component element is registered with the block it makes, and a block's children are the element's own.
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
// Attributes are stored under the `$` key Comark keeps for its own notes; a user plugin runs first.
const createNoteBindings = (reusableByDoc?: WeakMap<object, number>) =>
  defineComarkPlugin(() => ({
    name: "markshape-bindings",
    post(state) {
      // A streaming parse hands back the nodes it read before, which hold their notes already.
      const reusable = state.reusableNodes?.length ?? 0;
      reusableByDoc?.set(state.tree, reusable);
      note(state.tree.nodes, reusable);
    },
  }))();

function childAt(element: Element, index: number): Node {
  // SAFETY: Element is `[tag, attrs, ...children]`, so every index >= 2 within `element.length` is a `Node`.
  return element[index] as Node;
}

function sliceChildren(element: Element): Node[] {
  // SAFETY: Element is `[tag, attrs, ...children]`, so slicing from index 2 yields only `Node` entries.
  return element.slice(2) as Node[];
}

function noteNode(child: Node): void {
  if (!isElement(child)) return;
  const attrs = child[1];
  if (isComponent(child)) {
    let written: Record<string, unknown> | undefined;
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "$") continue;
      (written ??= {})[key] = value;
    }
    if (written) (attrs.$ ??= {}).written = written;
  }
  for (let i = 2; i < child.length; i++) noteNode(childAt(child, i));
}

function note(nodes: readonly Node[], start = 0): void {
  for (let i = start; i < nodes.length; i++) noteNode(nodes[i]!);
}

// `autoUnwrap` would drop the paragraph around a block's only line, and a block inside that line
// could then not be told from a nested one. `headingIds` would add an `id` nobody wrote.
const PARSER = { autoUnwrap: false, headingIds: false };
const CLOSER_LINE = /^\s*:{2,}\s*$/;
const COMPONENT_HINT = /:\s*[A-Za-z]/;
const FENCE_OPENER = /^(:{2,})[A-Za-z][\w-]*(?:\{[^\n]*\})?[ \t]*\n/;
// A closed fence no document writes. After a settled part it proves the parser is back at the top
// level; before the rest it leaves Comark's auto-close as it is once a file holds a fence.
const MARKER = "markshape-settled";
// Longer than the fences of a document, so the closer auto-close adds for it is told from theirs.
const MARKER_COLONS = ":".repeat(9);
const MARKER_FENCE = `${MARKER_COLONS}${MARKER}\n${MARKER_COLONS}\n`;
// A fence closer or a heading at the start of a line, with a blank line after it.
const SETTLED_END = /(?:^|\n)(?::{2,}[ \t]*|#{1,6} [^\n]*)\n\n$/;
const EMPTY_RENDER_DATA = { frontmatter: {}, meta: {}, data: {}, props: {} };

/** The start of a streamed source that nothing after it can change, parsed once. */
interface Settled {
  /** The settled source, up to and with the blank line after it. */
  text: string;
  /** What goes before the rest of the source when Comark parses that alone. */
  head: string;
  nodes: readonly Node[];
  frontmatter?: Record<string, unknown>;
  /** The shortest text worth another attempt, after one that failed. */
  retry: number;
}

const UNSETTLED: Settled = { text: "", head: "", nodes: [], retry: 0 };

interface CachedTopNode {
  node: Node;
  file: string | undefined;
  pairs: readonly (readonly [Element, Block])[];
  deps: readonly (readonly [string, unknown])[];
}

// Keep the element identities used by blockOf, but give each read its own mutable containers.
function copyBlock(block: Block): Block {
  const copy = { ...block, props: { ...block.props }, children: block.children.slice() };
  if (block.bound) copy.bound = { ...block.bound };
  if (block.unbound) copy.unbound = { ...block.unbound };
  if (block.unsafe) copy.unsafe = { ...block.unsafe };
  if (block.written) copy.written = block.written.slice();
  return copy;
}

// A shallow copy cannot isolate object-valued literals between reads.
function hasObjectValue(record: Record<string, unknown>): boolean {
  return Object.values(record).some((value) => value !== null && typeof value === "object");
}

function readPath(data: Data, path: string): unknown {
  try {
    return get(data, path);
  } catch {
    // A throwing getter makes the path unreadable.
    return undefined;
  }
}

// Each chunk needs the prefix and cache that the preceding read finished assembling.
function queuePartialReads(read: ComarkAdapter["read"]): ComarkAdapter["read"] {
  let pending: Promise<Block[]> | undefined;
  return (source, options) => {
    if (!options?.partial) return read(source, options);
    const run = () => read(source, options);
    return (pending = pending ? pending.then(run, run) : run());
  };
}

/** Reads every `::name{attrs}` fence of a Comark source as a block, nested ones included. */
export function comark(): ComarkAdapter {
  // Made on the first read, so `from` and `write` build no parser.
  let whole: ComarkParseFn | undefined;
  let streamed: ComarkParseFn | undefined;
  const reusableByDoc = new WeakMap<object, number>();
  let streamCache: (CachedTopNode | undefined)[] = [];
  let settled = UNSETTLED;
  let finished = "";
  // Comark answers with its last document when it cannot parse a tail, so a document keeps the
  // settled part and the open fences of the successful read.
  const settledByDoc = new WeakMap<
    object,
    { start: Settled; closing: number; root: Awaited<ReturnType<typeof openRoot>> }
  >();
  const parseWhole = (): ComarkParseFn =>
    (whole ??= createMarkdownParser({
      ...PARSER,
      autoClose: false,
      plugins: [createNoteBindings()],
    }));
  const parseStreamed = (): ComarkParseFn =>
    (streamed ??= createMarkdownParser({
      ...PARSER,
      plugins: [createNoteBindings(reusableByDoc)],
    }));

  // The settled part this source starts with, with what `finished` proposes added to it.
  const settle = async (source: string): Promise<Settled> => {
    // A link definition changes the links before it too.
    if (source.includes("]:")) return UNSETTLED;
    const from = source.startsWith(settled.text) ? settled : UNSETTLED;
    // Another stream, or a replay of less: an attempt that failed says nothing about it.
    if (!source.startsWith(finished)) return { ...from, retry: 0 };
    const isNew = finished.length > from.text.length && finished.length >= from.retry;
    return isNew ? settleUpTo(finished, from, parseWhole()) : from;
  };

  return {
    name: "comark",
    read: queuePartialReads(async (source, options) => {
      const { file, partial, data, whole: page } = options ?? {};
      if (!page && !partial && !COMPONENT_HINT.test(source)) return [];
      const schemas = page ? [page, ...(options?.blocks ?? [])] : options?.blocks;
      let start = UNSETTLED;
      if (partial && !page) settled = start = await settle(source);
      let root =
        partial && !page && start.text === "" ? await openRoot(source, parseWhole()) : undefined;
      // The rest starts at the blank line, so its first line is never read as front matter.
      const rest = start.head + source.slice(Math.max(0, start.text.length - 1));
      // A finished file is read as written. Only a block a model is still writing gets Comark's
      // auto-close, which also ends the half-typed bold or link at its tail.
      const document = partial
        ? await parseStreamed()(root ? source.slice(root.from) : rest, { streaming: true })
        : await parseWhole()(source);
      const answeredBefore = settledByDoc.get(document);
      if (answeredBefore) ({ start, root } = answeredBefore);
      const markers = start.head === "" ? 0 : 1;
      const tail = document.nodes.slice(markers);
      if (partial && !page && !root && !answeredBefore) {
        const end = finishedEnd(rest, tail);
        if (end > 0) finished = source.slice(0, source.length - rest.length + end);
      }
      const reusable = partial
        ? start.nodes.length + Math.max(0, (reusableByDoc.get(document) ?? 0) - markers)
        : 0;
      const nodes = [...start.nodes, ...tail];
      const frontmatter = start.frontmatter ?? document.frontmatter;
      const mergedData: Data = {
        frontmatter,
        meta: document.meta,
        ...data,
      };
      const blocks: Block[] = [];
      if (partial) {
        const closing = answeredBefore?.closing ?? closers(autoCloseMarkdown(rest)) - closers(rest);
        if (!answeredBefore) settledByDoc.set(document, { start, closing, root });
        // Never cache the trailing node when fences are still open so `markOpen` never mutates a cached block.
        const cacheLimit = closing > (root ? 1 : 0) ? Math.max(0, nodes.length - 1) : nodes.length;
        const reuseLimit = Math.min(reusable, cacheLimit);
        const nextCache: (CachedTopNode | undefined)[] = [];
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i]!;
          const prev = i < reuseLimit ? streamCache[i] : undefined;
          if (
            prev &&
            prev.node === node &&
            prev.file === file &&
            prev.pairs.every(([, b]) => richProps(schemas, b.name).length === 0) &&
            prev.deps.every(([path, expected]) => Object.is(readPath(mergedData, path), expected))
          ) {
            for (const [el, blk] of prev.pairs) {
              const block = copyBlock(blk);
              registerBlock(el, block);
              blocks.push(block);
            }
            nextCache[i] = prev;
            continue;
          }
          if (i < cacheLimit) {
            const pairs: [Element, Block][] = [];
            const deps: [string, unknown][] = [];
            registerNode(node, mergedData, file, blocks, pairs, deps);
            if (
              pairs.every(
                ([, b]) =>
                  richProps(schemas, b.name).length === 0 &&
                  !hasObjectValue(b.props) &&
                  (!b.unsafe || !hasObjectValue(b.unsafe)),
              )
            ) {
              for (const pair of pairs) pair[1] = copyBlock(pair[1]);
              nextCache[i] = { node, file, pairs, deps };
            }
          } else {
            registerNode(node, mergedData, file, blocks);
          }
        }
        streamCache = nextCache;
        if (root) {
          const element: Element = [root.node[0], root.node[1], ...nodes];
          const block = componentBlock(element, mergedData, file);
          registerBlock(element, block);
          blocks.unshift(block);
          if (closing > 0) markOpen([element], closing);
        } else if (closing > 0) markOpen(tail, closing);
      } else {
        register(nodes, mergedData, file, blocks);
      }
      if (page) {
        blocks.unshift({
          name: page.name,
          props: { ...frontmatter },
          children: nodes,
          ...(file !== undefined && { file }),
          line: 1,
        });
      }
      for (const block of blocks) {
        for (const key of richProps(schemas, block.name)) {
          const value = block.props[key];
          if (typeof value !== "string") continue;
          // One line of Markdown is one paragraph. Anything else stays the text it was written as.
          const [line, ...rest] = (await parseWhole()(value)).nodes;
          if (line !== undefined && typeOf(line) === "paragraph" && rest.length === 0) {
            register([line], {});
            block.props[key] = childrenOf(line);
          }
        }
      }
      return blocks;
    }),
    write(block) {
      return stringify([blockNode(block)]);
    },
    from(node, options) {
      registerNode(node, options?.data ?? {});
      const block = blockOf(node);
      if (!block) throw new TypeError(`comark().from() takes a component node, not <${node[0]}>.`);
      return block;
    },
  };
}

// A source that is one fence still open from its first line: the lines after the opener are a
// document of their own, so Comark's streaming parser reuses the blocks it finished there and reads
// only the tail again. A line that could close the fence, a slot or YAML props end that.
async function openRoot(
  source: string,
  parse: ComarkParseFn,
): Promise<{ node: Element; from: number } | undefined> {
  const opener = FENCE_OPENER.exec(source);
  if (!opener) return undefined;
  const from = opener[0].length;
  const colons = opener[1]!.length;
  const ends = new RegExp(`^[ \\t]*(?::{2,${colons}}(?!:)|#[A-Za-z])`, "m");
  if (source[from] === "-" || ends.test(source.slice(from))) return undefined;
  const { nodes } = await parse(`${opener[0]}${opener[1]}\n`);
  const [node, ...rest] = nodes;
  return node !== undefined &&
    rest.length === 0 &&
    isElement(node) &&
    isComponent(node) &&
    node.length === 2
    ? { node, from }
    : undefined;
}

// Where the last finished fence or heading before the last node ends, with its blank line. Comark
// notes the line a streamed node ends on.
function finishedEnd(text: string, nodes: readonly Node[]): number {
  for (let i = nodes.length - 2; i >= 0; i--) {
    const node = nodes[i]!;
    if (!isElement(node) || !endsAlone(node)) continue;
    let end = 0;
    for (let line = Number(node[1].$?.line); line > 0; line--) end = text.indexOf("\n", end) + 1;
    return SETTLED_END.test(text.slice(0, end + 1)) ? end + 1 : 0;
  }
  return 0;
}

// A list, a quote or a paragraph can go on after what looks like its end. These two cannot.
function endsAlone(node: Element): boolean {
  return isComponent(node) || typeOf(node) === "heading";
}

// `text` is settled when a fence written after it is a top-level node of its own, right after a
// fence or a heading: no HTML tag, code block or outer fence is still open there. Auto-close counts
// the open fences its own way, so it is asked too.
async function settleUpTo(text: string, from: Settled, parse: ComarkParseFn): Promise<Settled> {
  const part = from.head + text.slice(Math.max(0, from.text.length - 1));
  const refused = { ...from, retry: 2 * text.length - from.text.length };
  const opened = `${part}${MARKER_COLONS}${MARKER}`;
  if (autoCloseMarkdown(opened) !== `${opened}\n${MARKER_COLONS}`) return refused;
  const { nodes, frontmatter } = await parse(part + MARKER_FENCE);
  const marker = nodes.pop();
  const last = nodes.at(-1);
  // Front matter that has not closed takes everything up to a later `---`.
  const unclosed = /^\uFEFF?---/.test(part) && Object.keys(frontmatter).length === 0;
  if (!marker || marker[0] !== MARKER || !last || !isElement(last) || !endsAlone(last) || unclosed)
    return refused;
  return {
    text,
    head: text.includes("::") ? MARKER_FENCE : "",
    nodes: [...from.nodes, ...nodes.slice(from.head === "" ? 0 : 1)],
    frontmatter: from.frontmatter ?? frontmatter,
    retry: 0,
  };
}

// Every component element gets its block, read against `data`. A highlighted code block, raw HTML
// and a mark hold no component, so the walk stops there.
function register(nodes: readonly Node[], data: Data, file?: string, blocks?: Block[]): void {
  for (let i = 0; i < nodes.length; i++) {
    registerNode(nodes[i]!, data, file, blocks);
  }
}

function registerNode(
  node: Node,
  data: Data,
  file?: string,
  blocks?: Block[],
  pairs?: [Element, Block][],
  deps?: [string, unknown][],
): void {
  if (!isElement(node) || node[1].$?.html) return;
  const kind = typeOf(node);
  if (kind === "code" || kind === "inlineCode") return;
  if (isComponent(node)) {
    const block = componentBlock(node, data, file, deps);
    registerBlock(node, block);
    blocks?.push(block);
    pairs?.push([node, block]);
  }
  for (let i = 2; i < node.length; i++) {
    registerNode(childAt(node, i), data, file, blocks, pairs, deps);
  }
}

// A `span` (`[text]{.class}`) and a task checkbox are no component, nor is an alert.
function isComponent(node: Element): boolean {
  const tag = node[0];
  return tag !== "blockquote" && tag !== "span" && tag !== "input" && typeOf(node) === "block";
}

function componentBlock(
  node: Element,
  data: Data,
  file?: string,
  deps?: [string, unknown][],
): Block {
  const [tag, attrs] = node;
  const props: Record<string, unknown> = {};
  const unbound: Record<string, string> = {};
  const unsafeMap: Record<string, unknown> = {};
  const bound: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "$") continue;
    if (!key.startsWith(":") || typeof value !== "string") {
      own(props, key.replace(/^:/, ""), value);
      continue;
    }
    const name = key.slice(1);
    const { value: read, literal } = readBinding(value, data, deps);
    if (read === undefined) own(unbound, name, value);
    else if (unsafe(tag, name, read)) own(unsafeMap, name, read);
    else {
      own(props, name, read);
      if (!literal) own(bound, name, value);
    }
  }
  // An attribute noted before Comark's parser removed it: the parser refused it.
  const noted = entriesOf(attrs.$?.written);
  for (const [key, value] of noted) {
    if (Object.hasOwn(attrs, key)) continue;
    if (!key.startsWith(":")) own(unsafeMap, key, value);
    else if (typeof value === "string")
      own(unsafeMap, key.slice(1), readBinding(value, data, deps).value ?? value);
  }
  const hasUnbound = Object.keys(unbound).length > 0;
  const hasUnsafe = Object.keys(unsafeMap).length > 0;
  return {
    name: tag,
    props,
    children: sliceChildren(node),
    ...(file !== undefined && { file }),
    ...(hasUnbound && { unbound }),
    ...(hasUnsafe && { unsafe: unsafeMap }),
    ...(Object.keys(bound).length > 0 && { bound }),
    // `props` holds the others in the order they are written, so only these need a note.
    ...((hasUnbound || hasUnsafe) && {
      written: (noted.size > 0 ? [...noted.keys()] : Object.keys(attrs)).filter(
        (key) => key !== "$",
      ),
    }),
  };
}

// Auto-close appends one closer per open fence, and the open fences are the outermost blocks on
// the way down to the last node.
function markOpen(nodes: readonly Node[], closing: number): void {
  for (
    let node: Node | undefined = nodes.at(-1);
    node !== undefined && closing > 0;
    node = isElement(node) && node.length > 2 ? childAt(node, node.length - 1) : undefined
  ) {
    const block = blockOf(node);
    if (!block) continue;
    block.open = true;
    closing--;
  }
}

// The fence closers at the end of a source: lines of colons alone, blank lines aside.
function closers(source: string): number {
  let count = 0;
  let end = source.length;
  while (end > 0) {
    const prev = source.lastIndexOf("\n", end - 1);
    const line = source.slice(prev + 1, end);
    end = prev;
    if (CLOSER_LINE.test(line)) count++;
    else if (line.trim() !== "") break;
  }
  return count;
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

// `:count="3"` is the number and a bare `featured` arrives as `:featured="true"`.
function readBinding(
  value: string,
  data: Data,
  deps?: [string, unknown][],
): { value: unknown; literal: boolean } {
  const parsed = tryJson(value);
  if (parsed !== undefined) return { value: parsed, literal: true };
  // Not JSON: the binding is a path into the page's data, such as `frontmatter.title`, which
  // Comark's renderers look up the same way.
  const resolved = readPath(data, value);
  deps?.push([value, resolved]);
  return { value: resolved, literal: false };
}

// Comark's renderers leave out a bound value that is unsafe where it lands, such as a `javascript:`
// `href`. Its own resolver is asked, so the rule is Comark's.
function unsafe(tag: string, name: string, value: unknown): boolean {
  // The resolver assigns its result by key, which loses this one; it is no URL prop either.
  if (name === "__proto__") return false;
  try {
    const bound = { [`:${name}`]: typeof value === "string" ? JSON.stringify(value) : value };
    return !Object.hasOwn(
      resolveAttributes(bound, EMPTY_RENDER_DATA, { parseJson: true, tag }),
      name,
    );
  } catch {
    // Keep unreadable values for safeParse to report.
    return false;
  }
}
