// The neutral node model of SPEC.md: what adapters produce and the core reads. Types only, so the
// core depends on no Markdown parser and no framework.
import type { BlockSchema } from "./model.ts";

export type NodeType =
  | "heading"
  | "paragraph"
  | "list"
  | "item"
  | "table"
  | "row"
  | "cell"
  | "code"
  | "quote"
  | "rule"
  | "html"
  | "block"
  | "text"
  | "strong"
  | "emphasis"
  | "delete"
  | "inlineCode"
  | "link"
  | "image"
  | "break";

export interface Node {
  type: NodeType;
  /** The text of `text`, `inlineCode`, `code` and `html`. */
  value?: string;
  children?: Node[];
  /**
   * heading `{ depth, id }`, list `{ ordered }`, item `{ checked }`, code `{ lang, meta }`,
   * link `{ href, title }`, image `{ src, alt, title }`, cell `{ align }`, block `{ name, props }`.
   */
  attrs?: Record<string, unknown>;
  /** The 1-based source line, when the adapter has one. */
  line?: number;
}

export type Nodes = readonly Node[];

/** What `richText()` gives as a fragment. The brand lets a renderer's `Props<T>` find the key that becomes the slot. */
export interface RichText extends ReadonlyArray<Node> {
  readonly "~richText": true;
}

/** One component in a file, as an adapter read it. */
export interface Block {
  name: string;
  props: Record<string, unknown>;
  children: Node[];
  file?: string;
  line?: number;
  /** Set while a model is still writing the block. */
  open?: boolean;
  /** Bound props that resolved to nothing: the prop's name and the path its `:name="…"` gave. */
  unbound?: Record<string, string>;
  /** Props the adapter left out as unsafe where they land, bound or not: the prop's name and the value refused. */
  unsafe?: Record<string, unknown>;
  /** Props written as a binding to a path, as in `:author="frontmatter.author"`: the prop's name and the path. */
  bound?: Record<string, string>;
  /**
   * The attribute names in the order they are written, a bound one with its colon, as in
   * `["src", ":href"]`. Set when `props` alone does not hold them all.
   */
  written?: string[];
}

/** Says where a block sits in a file. */
export interface Adapter {
  name: string;
  /** A promise when the parser behind the adapter is asynchronous, as Comark's is. */
  read(
    source: string,
    options?: {
      file?: string;
      partial?: boolean;
      data?: Record<string, unknown>;
      /** The schemas of the blocks in the source: the adapter parses the Markdown of their `richText()` props. */
      blocks?: readonly BlockSchema[];
      /**
       * The schema of the whole file. The adapter then returns the file first, as one block of
       * that schema's name: its front matter as props and its body as children. The blocks inside
       * it follow, each sharing `children` with its `block` node in the file.
       */
      whole?: BlockSchema;
    },
  ): Block[] | Promise<Block[]>;
  write(block: Block): string;
}

export type IssueCode =
  | "prop-missing"
  | "prop-invalid"
  | "prop-unknown"
  | "prop-unbound"
  | "prop-unsafe"
  | "prop-literal"
  | "fragment-missing"
  | "fragment-invalid"
  | "content-unexpected"
  | "block-unknown"
  | "entry-separator"
  | "too-short"
  | "too-long"
  | "too-many-words"
  | "not-integer"
  | "too-small"
  | "too-large"
  | "regex"
  | "url"
  | "check"
  | "variant-unknown";

export interface Issue {
  code: IssueCode;
  /** One sentence, built from the parts below: `block "label", where: problem fix`. */
  message: string;
  path: (string | number)[];
  block: string;
  /** How a reader finds the block: its first heading, else its `title` prop. */
  label?: string;
  /** The path in words, such as `stats item 2`; empty for the block itself. */
  where: string;
  /** What is wrong, as a sentence; empty when the fix says it all. */
  problem: string;
  /** What to write instead, as a sentence. */
  fix?: string;
  /** The value that was refused, when there is one. */
  received?: unknown;
  /** The `id` of the `regex`, `check` or `missing` that raised it, when it was given one. */
  rule?: string;
  /**
   * On `content-unexpected` and `block-unknown`, the node that does not belong: its type, and the
   * tag the adapter read it from when it has one, such as Comark's `ul`.
   */
  node?: { type: NodeType; tag?: string };
  file?: string;
  line?: number;
}

/** `Failed` is what a read with issues holds: any key may be absent, in a nested block too. */
export type Result<Output, Failed = unknown extends Output ? unknown : Partial<Output>> =
  | { success: true; output: Output; issues: []; pending: [] }
  | { success: false; output: Failed; issues: Issue[]; pending: string[] };
