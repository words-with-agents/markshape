// The neutral node model of SPEC.md: what adapters produce and the core reads. Types only, so the
// core depends on no Markdown parser and no framework.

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
   * heading `{ depth }`, list `{ ordered }`, item `{ checked }`, code `{ lang, meta }`,
   * link `{ href, title }`, image `{ src, alt, title }`, cell `{ align }`, block `{ name, props }`.
   */
  attrs?: Record<string, unknown>;
  /** The 1-based source line, when the adapter has one. */
  line?: number;
}

export type Nodes = readonly Node[];

/** What `rest()` gives. The brand lets a renderer's `Props<T>` find the key that becomes the slot. */
export interface Rest extends ReadonlyArray<Node> {
  readonly "~rest": true;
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
}

/** Says where a block sits in a file. */
export interface Adapter {
  name: string;
  /** A promise when the parser behind the adapter is asynchronous, as Comark's is. */
  read(source: string, options?: { file?: string; partial?: boolean }): Block[] | Promise<Block[]>;
  write(block: Block): string;
}

export type IssueCode =
  | "prop-missing"
  | "prop-invalid"
  | "prop-unknown"
  | "fragment-missing"
  | "fragment-invalid"
  | "content-unexpected"
  | "entry-separator"
  | "too-short"
  | "too-long"
  | "too-many-words"
  | "pattern"
  | "url"
  | "custom"
  | "variant-unknown";

export interface Issue {
  code: IssueCode;
  /** One sentence: the block, where in it, what is wrong, and the fix. */
  message: string;
  path: (string | number)[];
  block: string;
  file?: string;
  line?: number;
}

export type Result<Output> =
  | { success: true; output: Output; issues: []; pending: [] }
  | { success: false; output: Partial<Output>; issues: Issue[]; pending: string[] };
