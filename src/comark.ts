// `markshape/comark`: the adapter for Comark fences. Comark's tree is compact tuples,
// `[tag, attrs, ...children]`; this maps it to the neutral nodes the core reads.
import {
  autoCloseMarkdown,
  createMarkdownParser,
  createSerializedMarkdownParser,
  defineComarkPlugin,
} from "comark";
import type { ComarkParseFn, ElementNode, Node as ComarkChild } from "comark";
import { escapeHtml, get, isHtmlVoidElement, resolveAttributes } from "comark/utils";
import { defined, entriesOf } from "./attrs.ts";
import { richProps, type BlockSchema } from "./model.ts";
import { tagNode } from "./nodes.ts";
import { stringify } from "./stringify.ts";
import type { Adapter, Block, Node } from "./types.ts";

export type { Adapter, Block } from "./types.ts";

/** An element of Comark's tree, as a renderer receives it: `[tag, attrs, ...children]`. */
export type ComarkNode = ElementNode;

/** A child of a Comark element: an element, a string of text, or a comment. */
export type { ComarkChild };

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
  from(node: ComarkNode, options?: { data?: Data }): Block;
}

/** What `:prop="frontmatter.title"` reads from. */
export type Data = Record<string, unknown>;

// Comark's parser removes a value it refuses before anyone reads the tree, so the attributes of an
// element are noted first, under the `$` key Comark keeps for its own notes on an element. A user
// plugin runs before Comark's `security`, which is what removes them.
const noteBindings = /* @__PURE__ */ defineComarkPlugin(() => ({
  name: "markshape-bindings",
  post(state) {
    // A streaming parse hands back the nodes it read before, which hold their notes already.
    note(state.tree.nodes.slice(state.reusableNodes?.length ?? 0));
  },
}));

function note(children: readonly ComarkChild[]): void {
  for (const child of children) {
    if (!isElement(child)) continue;
    const [, attrs, ...inner] = child;
    const written = Object.entries(attrs).filter(([key]) => key !== "$");
    if (written.length > 0) {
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
  comarkChildren: ComarkChild[];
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
    const nodes = flow(document.nodes, {
      frontmatter: document.frontmatter,
      meta: document.meta,
      ...data,
    });
    const blocks: Block[] = [];
    collect(nodes, file, blocks);
    if (partial) {
      // Auto-close appends one closer per open fence, and the open fences are the outermost
      // blocks on the way down to the last node.
      let open = closers(autoCloseMarkdown(source)) - closers(source);
      for (let node = nodes.at(-1); node && open > 0; node = node.children?.at(-1)) {
        const block = blockOf.get(node);
        if (!block) continue;
        block.open = true;
        open--;
      }
    }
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
    const tailNodes = flow(tailDoc.nodes, {
      frontmatter: tailDoc.frontmatter,
      meta: tailDoc.meta,
      ...data,
    });
    const outerNode = tailNodes[0];
    const outerBlock = outerNode && blockOf.get(outerNode);
    if (!outerNode || !outerBlock || !tailRoot || !isElement(tailRoot)) return undefined;
    const combinedChildren = [...active.children, ...(outerNode.children ?? [])];
    outerNode.children = combinedChildren;
    outerBlock.children = combinedChildren;
    sources.set(outerNode, [
      tailRoot[0],
      tailRoot[1],
      ...active.comarkChildren,
      ...childrenOf(tailRoot),
    ]);
    const blocks: Block[] = [];
    collect(tailNodes, file, blocks);
    let open = closers(autoCloseMarkdown(tailSource)) - closers(tailSource);
    for (let node = tailNodes.at(-1); node && open > 0; node = node.children?.at(-1)) {
      const block = blockOf.get(node);
      if (!block) continue;
      block.open = true;
      open--;
    }
    return blocks;
  }

  async function commitChunk(
    opener: string,
    openerColons: number,
    chunk: string,
    data: Data | undefined,
  ): Promise<{ children: Node[]; comarkChildren: ComarkChild[] } | undefined> {
    const close = ":".repeat(openerColons);
    whole ??= createMarkdownParser({ ...PARSER, autoClose: false });
    const chunkDoc = await whole(`${opener}${chunk}\n${close}\n`);
    const chunkRoot = chunkDoc.nodes[0];
    if (!chunkRoot || !isElement(chunkRoot) || chunkDoc.nodes.length !== 1) return undefined;
    const chunkNodes = flow(chunkDoc.nodes, {
      frontmatter: chunkDoc.frontmatter,
      meta: chunkDoc.meta,
      ...data,
    });
    const chunkBlockNode = chunkNodes[0];
    if (!chunkBlockNode || !blockOf.has(chunkBlockNode)) return undefined;
    return { children: chunkBlockNode.children ?? [], comarkChildren: childrenOf(chunkRoot) };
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
              cache.children = [...cache.children, ...part.children];
              cache.comarkChildren = [...cache.comarkChildren, ...part.comarkChildren];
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
                children: part.children,
                comarkChildren: part.comarkChildren,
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
          const [line, ...rest] = flow((await whole(value)).nodes, {});
          if (line?.type === "paragraph" && rest.length === 0)
            block.props[key] = line.children ?? [];
        }
      }
      return blocks;
    },
    write(block) {
      return stringify([toNode(block)]);
    },
    from(node, options) {
      const [read] = element(node, false, options?.data ?? {});
      const block = read && blockOf.get(read);
      if (!block) throw new TypeError(`comark().from() takes a component node, not <${node[0]}>.`);
      return block;
    },
  };
}

function sameItems(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === b) return true;
  return a?.length === b?.length && a?.every((item, index) => item === b?.[index]) === true;
}

function toNode(block: Block): Node {
  return {
    type: "block",
    // A nested block is read from its node, so what did not resolve travels with it.
    attrs: defined({
      name: block.name,
      props: block.props,
      unbound: block.unbound,
      unsafe: block.unsafe,
      bound: block.bound,
      written: block.written,
    }),
    children: block.children,
  };
}

// The block of each `block` node, made where the node is: its name and props are typed there
// and are `unknown` once inside `attrs`.
const blockOf = new WeakMap<Node, Block>();

function collect(nodes: Node[], file: string | undefined, blocks: Block[]): void {
  for (const node of nodes) {
    const block = blockOf.get(node);
    if (block) {
      if (file !== undefined) block.file = file;
      blocks.push(block);
    }
    if (node.children) collect(node.children, file, blocks);
  }
}

function isElement(child: ComarkChild): child is ElementNode {
  return typeof child !== "string" && child[0] !== null;
}

function childrenOf([, , ...children]: ElementNode): ComarkChild[] {
  return children;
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

const PHRASING = new Set(["strong", "em", "del", "code", "a", "img", "br", "span", "input"]);

function isPhrasing(child: ElementNode): boolean {
  return child[1].$?.html ? !child[1].$.block : PHRASING.has(child[0]);
}

// Children of a block, an item or a quote. Comark's own renderers unwrap a lone paragraph, so a
// node handed to `from` can hold bare text where a parsed one holds a paragraph.
function flow(children: readonly ComarkChild[], data: Data): Node[] {
  const nodes: Node[] = [];
  let run: ComarkChild[] = [];
  const flush = (): void => {
    const content = phrasing(run, data);
    if (content.some((node) => node.type !== "text" || node.value?.trim())) {
      const read: Node = { type: "paragraph", children: content };
      // Loose text has no element of its own: its source is the children it was read from.
      loose.set(read, run);
      nodes.push(read);
    }
    run = [];
  };
  for (const child of children) {
    if (!isElement(child) || isPhrasing(child)) {
      run.push(child);
      continue;
    }
    flush();
    for (const read of element(child, false, data)) {
      tagNode(read, child[0]);
      sources.set(read, child);
      nodes.push(read);
    }
  }
  flush();
  return nodes;
}

function phrasing(children: readonly ComarkChild[], data: Data): Node[] {
  return children.flatMap((child) => {
    if (typeof child === "string") return [{ type: "text", value: child }];
    if (!isElement(child)) return [{ type: "html", value: `<!--${child[2]}-->` }];
    return element(child, true, data);
  });
}

// A fence named like an HTML tag (`::code`, `::a`) cannot be told from that tag and is read as it.
function element(node: ElementNode, inline: boolean, data: Data): Node[] {
  const [tag, attrs, ...children] = node;
  if (attrs.$?.html) return [{ type: "html", value: html(node, data) }];
  switch (tag) {
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return [
        { type: "heading", attrs: { depth: Number(tag[1]) }, children: phrasing(children, data) },
      ];
    case "p":
      return [{ type: "paragraph", children: phrasing(children, data) }];
    case "ul":
    case "ol":
      return [
        {
          type: "list",
          attrs: { ordered: tag === "ol" },
          children: children.filter(isElement).flatMap((child) => element(child, false, data)),
        },
      ];
    case "li":
      return [item(children, data)];
    case "table":
      return [{ type: "table", children: rows(children, data) }];
    case "pre":
      return [code(node)];
    case "blockquote":
      return [{ type: "quote", children: flow(children, data) }];
    case "hr":
      return [{ type: "rule" }];
    case "strong":
      return [{ type: "strong", children: phrasing(children, data) }];
    case "em":
      return [{ type: "emphasis", children: phrasing(children, data) }];
    case "del":
      return [{ type: "delete", children: phrasing(children, data) }];
    case "code":
      return [{ type: "inlineCode", value: plain(children) }];
    case "br":
      return [{ type: "break" }];
    case "a":
      return [
        {
          type: "link",
          attrs: defined({ href: attrs.href, title: attrs.title }),
          children: phrasing(children, data),
        },
      ];
    case "img":
      return [
        {
          type: "image",
          attrs: defined({ src: attrs.src, alt: attrs.alt ?? "", title: attrs.title }),
        },
      ];
    // `[text]{.class}` has no node of its own: its text stays, its attributes go.
    case "span":
      return phrasing(children, data);
    // A task checkbox is read where its item is.
    case "input":
      return [];
    default: {
      const { read, unbound, refused, bound, written } = props(tag, attrs, data);
      const left = Object.keys(unbound).length + Object.keys(refused).length > 0;
      const block: Block = {
        name: tag,
        props: read,
        children: inline ? phrasing(children, data) : flow(children, data),
        ...(Object.keys(unbound).length === 0 ? {} : { unbound }),
        ...(Object.keys(refused).length === 0 ? {} : { unsafe: refused }),
        ...(Object.keys(bound).length === 0 ? {} : { bound }),
        // `props` holds the others in the order they are written, so only these need a note.
        ...(left ? { written } : {}),
      };
      const made = toNode(block);
      blockOf.set(made, block);
      sources.set(made, node);
      return [made];
    }
  }
}

function item(children: ComarkChild[], data: Data): Node {
  // A task's checkbox is the first node of the item, or of its paragraph.
  const [first, ...below] = children;
  const paragraph = first !== undefined && isElement(first) && first[0] === "p" ? first : undefined;
  const [box, after, ...others] = paragraph ? childrenOf(paragraph) : children;
  if (box === undefined || !isElement(box) || box[0] !== "input") {
    return { type: "item", children: flow(children, data) };
  }
  // The space between the box and the text is not part of the text.
  const label = typeof after === "string" ? after.trimStart() : after;
  const content = label === undefined ? others : [label, ...others];
  const wrapped: ElementNode = ["p", {}, ...content];
  return {
    type: "item",
    attrs: { checked: box[1][":checked"] === "true" },
    children: flow(paragraph ? [wrapped, ...below] : content, data),
  };
}

function rows(children: ComarkChild[], data: Data): Node[] {
  return children.flatMap((child): Node[] => {
    if (!isElement(child)) return [];
    const [tag, attrs, ...inner] = child;
    if (tag === "thead" || tag === "tbody") return rows(inner, data);
    if (tag === "tr") return [{ type: "row", children: rows(inner, data) }];
    const align = /text-align:\s*(left|right|center)/.exec(
      typeof attrs.style === "string" ? attrs.style : "",
    )?.[1];
    return [{ type: "cell", ...(align && { attrs: { align } }), children: phrasing(inner, data) }];
  });
}

function code(node: ElementNode): Node {
  const [, attrs, inner] = node;
  // A highlighter such as Shiki replaces the text with one `span.line` per line, each holding its
  // tokens and its own line break, so the source is the text of everything inside.
  const value = inner !== undefined && isElement(inner) ? deepText(childrenOf(inner)) : "";
  // Comark splits the info string into a filename, highlighted lines and the rest; `meta` is
  // the string as it was written.
  const meta = [
    typeof attrs.filename === "string" && `[${attrs.filename}]`,
    Array.isArray(attrs.highlights) && `{${ranges(attrs.highlights)}}`,
    attrs.meta,
  ].filter(Boolean);
  const read: Node = {
    type: "code",
    value,
    attrs: defined({ lang: attrs.language, meta: meta.join(" ") || undefined }),
  };
  sources.set(read, node);
  return read;
}

// A neutral node has no token spans, so the element a node was read from stays reachable: that is
// where a renderer finds Shiki's lines and the theme's `class` and `style`.
const sources = new WeakMap<Node, ElementNode>();
// The children a paragraph of loose text was read from. Comark has no element around them.
const loose = new WeakMap<Node, readonly ComarkChild[]>();

/**
 * The Comark element a node was read from: any node at the top level of a block, an item or a
 * quote, and a block inside a sentence. A code block has its highlighted lines if it has them.
 * Loose text has no element, so its paragraph gives `undefined`: `sourcesOf` gives its children.
 */
export function sourceOf(node: Node): ComarkNode | undefined {
  return sources.get(node);
}

/**
 * The Comark children a list of nodes was read from, as Comark holds them: one element per node,
 * and for loose text its strings and inline elements, with no paragraph around them.
 */
export function sourcesOf(nodes: readonly Node[]): ComarkChild[] {
  return nodes.flatMap((node) => {
    const element = sources.get(node);
    return element ? [element] : (loose.get(node) ?? []);
  });
}

function deepText(children: readonly ComarkChild[]): string {
  let out = "";
  for (const child of children) {
    if (typeof child === "string") out += child;
    else if (isElement(child)) out += deepText(childrenOf(child));
  }
  return out;
}

// Code holds text alone.
function plain(children: readonly ComarkChild[]): string {
  return children.filter((child) => typeof child === "string").join("");
}

// `[1, 3, 4]` back to `1,3-4`.
function ranges(lines: readonly unknown[]): string {
  const spans: [start: number, end: number][] = [];
  for (const line of lines) {
    if (typeof line !== "number") continue;
    const last = spans.at(-1);
    if (last && last[1] + 1 === line) last[1] = line;
    else spans.push([line, line]);
  }
  return spans.map(([start, end]) => (start === end ? `${start}` : `${start}-${end}`)).join(",");
}

// The props of a block, the bound ones that name nothing in `data`, by the path they gave, the ones
// Comark refuses, by the value they gave, the ones bound to a path, and every name as written.
function props(
  tag: string,
  attrs: ElementNode[1],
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

// Raw HTML is one `html` node, so the element Comark parsed is written back as its source.
function html(node: ElementNode, data: Data): string {
  const [tag, attrs, ...children] = node;
  let open = `<${tag}`;
  for (const [key, value] of Object.entries(attrs)) {
    if (key !== "$")
      open += value === true || value === "" ? ` ${key}` : ` ${key}="${escapeHtml(String(value))}"`;
  }
  if (isHtmlVoidElement(tag)) return `${open}>`;
  const inner = children.map((child) => {
    if (typeof child === "string") return child;
    if (!isElement(child)) return `<!--${child[2]}-->`;
    return child[1].$?.html ? html(child, data) : stringify(element(child, true, data));
  });
  return `${open}>${inner.join("")}</${tag}>`;
}
