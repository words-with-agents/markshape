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

// Comark's parser removes a value it refuses before anyone reads the tree, so the attributes of a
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
    if (isComponent(child)) {
      const written = Object.entries(attrs).filter(([key]) => key !== "$");
      if (written.length > 0) (attrs.$ ??= {}).written = Object.fromEntries(written);
    }
    note(inner);
  }
}

// `autoUnwrap` would drop the paragraph around a block's only line, and a block inside that line
// could then not be told from a nested one. `headingIds` would add an `id` nobody wrote.
const PARSER = { autoUnwrap: false, headingIds: false, plugins: [/* @__PURE__ */ noteBindings()] };
const CLOSER_LINE = /^\s*:{2,}\s*$/;

/** Reads every `::name{attrs}` fence of a Comark source as a block, nested ones included. */
export function comark(): ComarkAdapter {
  // Made on the first read, so `from` and `write` build no parser.
  let whole: ComarkParseFn | undefined;
  let streamed: ComarkParseFn | undefined;
  const parseWhole = (): ComarkParseFn =>
    (whole ??= createMarkdownParser({ ...PARSER, autoClose: false }));

  return {
    name: "comark",
    async read(source, options) {
      const { file, partial, data, whole: page } = options ?? {};
      const schemas = page ? [page, ...(options?.blocks ?? [])] : options?.blocks;
      // A finished file is read as written. Only a block a model is still writing gets Comark's
      // auto-close, which also ends the half-typed bold or link at its tail.
      const document = partial
        ? await (streamed ??= createSerializedMarkdownParser(PARSER))(source, { streaming: true })
        : await parseWhole()(source);
      const { nodes } = document;
      const blocks: Block[] = [];
      register(
        nodes,
        { frontmatter: document.frontmatter, meta: document.meta, ...data },
        file,
        blocks,
      );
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

// Every component element gets its block, read against `data`. A highlighted code block, raw HTML
// and a mark hold no component, so the walk stops there.
function register(nodes: readonly Node[], data: Data, file?: string, blocks?: Block[]): void {
  for (const node of nodes) {
    if (!isElement(node) || node[1].$?.html) continue;
    const kind = typeOf(node);
    if (kind === "code" || kind === "inlineCode") continue;
    if (isComponent(node)) {
      const block = componentBlock(node, data, file);
      registerBlock(node, block);
      blocks?.push(block);
    }
    register(childrenOf(node), data, file, blocks);
  }
}

// A `span` (`[text]{.class}`) and a task checkbox are no component, nor is an alert.
function isComponent(node: Element): boolean {
  return typeOf(node) === "block" && !["blockquote", "span", "input"].includes(node[0]);
}

function componentBlock(node: Element, data: Data, file?: string): Block {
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
    const { value: read, literal } = readBinding(value, data);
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
      own(unsafeMap, key.slice(1), readBinding(value, data).value ?? value);
  }
  const hasUnbound = Object.keys(unbound).length > 0;
  const hasUnsafe = Object.keys(unsafeMap).length > 0;
  return {
    name: tag,
    props,
    children: childrenOf(node).slice(),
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
  for (let node = nodes.at(-1); node !== undefined && closing > 0; node = childrenOf(node).at(-1)) {
    const block = blockOf(node);
    if (!block) continue;
    block.open = true;
    closing--;
  }
}

// The fence closers at the end of a source: lines of colons alone, blank lines aside.
function closers(source: string): number {
  let count = 0;
  for (const line of source.trimEnd().split("\n").reverse()) {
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
function readBinding(value: string, data: Data): { value: unknown; literal: boolean } {
  const parsed = tryJson(value);
  if (parsed !== undefined) return { value: parsed, literal: true };
  // Not JSON: the binding is a path into the page's data, such as `frontmatter.title`, which
  // Comark's renderers look up the same way.
  try {
    return { value: get(data, value), literal: false };
  } catch {
    // A getter on the way threw, so the path gives nothing a block can read.
    return { value: undefined, literal: false };
  }
}

// Comark's renderers leave out a bound value that is unsafe where it lands, such as a `javascript:`
// `href`. Its own resolver is asked, so the rule is Comark's.
function unsafe(tag: string, name: string, value: unknown): boolean {
  // The resolver assigns its result by key, which loses this one; it is no URL prop either.
  if (name === "__proto__") return false;
  try {
    const bound = { [`:${name}`]: typeof value === "string" ? JSON.stringify(value) : value };
    return !Object.hasOwn(
      resolveAttributes(
        bound,
        { frontmatter: {}, meta: {}, data: {}, props: {} },
        { parseJson: true, tag },
      ),
      name,
    );
  } catch {
    // A value that cannot be read is kept, and `safeParse` reports it.
    return false;
  }
}
