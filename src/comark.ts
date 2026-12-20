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

/** Reads every `::name{attrs}` fence of a Comark source as a block, nested ones included. */
export function comark(): ComarkAdapter {
  // Made on the first read, so `from` and `write` build no parser.
  let whole: ComarkParseFn | undefined;
  let streamed: ComarkParseFn | undefined;

  return {
    name: "comark",
    async read(source, options) {
      const { file, partial, data, whole: page } = options ?? {};
      const schemas = page ? [page, ...(options?.blocks ?? [])] : options?.blocks;
      const document = partial
        ? await (streamed ??= createSerializedMarkdownParser(PARSER))(source, { streaming: true })
        : await (whole ??= createMarkdownParser({ ...PARSER, autoClose: false }))(source);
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
  const notes: Record<string, unknown> = attrs.$ ?? {};
  const noted = entriesOf(notes.written);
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
    // A throwing getter makes the path unreadable.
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
    // Keep unreadable values for safeParse to report.
    return false;
  }
}
