// Markdown from Comark's tree. The core's `write` and both adapters' `write` end here, so what it
// prints has to read back as the same tree in Comark and in CommonMark with GFM.
import { isRecord } from "./attrs.ts";
import {
  alertOf,
  besideText,
  blockChildren,
  checkedOf,
  childrenOf,
  codeOf,
  deepText,
  inlineOf,
  isInline,
  slotOf,
  typeOf,
} from "./nodes.ts";
import type { Element, Node, Nodes } from "./types.ts";

/** Markdown for `nodes`. Inline nodes side by side make one paragraph. */
export function stringify(nodes: Nodes): string {
  return flow(nodes, { depth: 0, plain: false });
}

/**
 * Markdown for a file no Comark parser reads, which is what `markshape/markdown` writes: a `{`, a
 * footnote and the marker of a GitHub alert stay as they are, and a heading gets its ` {#id}` back.
 */
export function stringifyPlain(nodes: Nodes): string {
  return flow(nodes, { depth: 0, plain: true });
}

interface Scope {
  /** The fences around the nodes: a fence inside another needs one more colon. */
  depth: number;
  /** Set for plain Markdown, where Comark's own syntax is ordinary text. */
  plain: boolean;
  /** Set inside a table cell, where a `|` ends the cell even in a code span. */
  cell?: boolean;
}

function flow(nodes: Nodes, scope: Scope): string {
  const chunks: string[] = [];
  let run: Node[] = [];
  let bullet = "";
  const flush = (): void => {
    // `html` is both a block and a tag inside a sentence; next to text it is the second.
    if (run.every((node) => typeOf(node) === "html")) chunks.push(...run.map(htmlSource));
    else chunks.push(inline(run, scope));
    run = [];
  };
  for (const node of nodes) {
    if (isInline(node)) {
      run.push(node);
      continue;
    }
    if (run.length > 0) flush();
    // Two lists in a row with the same marker read back as one list.
    const type = typeOf(node);
    bullet = type === "list" || type === "item" ? marker(node, bullet) : "";
    chunks.push(block(node, scope, bullet));
  }
  if (run.length > 0) flush();
  return chunks.join("\n\n");
}

// The first line of a GitHub alert, as `escape` leaves it. Comark reads the marker as the quote's
// kind and drops it from the text, so only a plain file keeps it unescaped.
const ALERT = /^\\\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\\\](?=\n|$)/i;

const ALERT_KINDS = new Set(["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"]);

function marker(node: Node, previous: string): string {
  if (node[0] === "ol") return previous === "." ? ")" : ".";
  return previous === "-" ? "*" : "-";
}

function quoted(lines: string): string {
  return lines
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
}

function block(node: Node, scope: Scope, bullet: string): string {
  if (typeof node === "string") return inline([node], scope);
  const children = childrenOf(node);
  switch (typeOf(node)) {
    case "heading": {
      // A closing run of `#` is dropped by a parser unless it is escaped.
      const text = inline(children, scope, false).replace(/\n/g, " ").replace(/#+$/, "\\$&");
      // Comark reads the attributes of a heading; a plain file only knows `{#id}`.
      const id = scope.plain ? string(node[1].id) : "";
      const attrs = scope.plain ? "" : markAttributes(node, []);
      return `${"#".repeat(Number(node[0]?.slice(1)))} ${text}${id && ` {#${id}}`}${attrs}`.trimEnd();
    }
    case "paragraph":
      return inline(children, scope);
    case "list": {
      // Comark gives `start` as a string.
      const start = Number(node[1].start ?? 1);
      return children.map((child, index) => item(child, scope, bullet, start + index)).join("\n");
    }
    case "item":
      return item(node, scope, bullet, 1);
    case "table":
      return table(rowsOf(node), scope);
    case "row":
      return table([node], scope);
    case "code": {
      // SAFETY: `typeOf` gives `code` to an element only, never to a string or a comment.
      const { lang, meta, value } = codeOf(node as Element);
      const fence = "`".repeat(Math.max(3, longestRun(value, "`") + 1));
      const info = [lang, meta].filter(Boolean).join(" ");
      return `${fence}${info}\n${value}\n${fence}`;
    }
    case "quote": {
      const body = flow(children, scope);
      return quoted(scope.plain ? body.replace(ALERT, "[!$1]") : body);
    }
    case "rule":
      // Not `---`: at the top of a fence or of a file that opens YAML props.
      return "***";
    case "block": {
      // SAFETY: `typeOf` gives `block` to an element only.
      const element = node as Element;
      // `:badge[x]` alone reads as the component with its text; a fence would add a paragraph.
      const lone = children.length > 0 && children.every(isInline) && !isPlainBlock(element, scope);
      return lone ? inline([node], scope) : component(element, scope);
    }
    case "cell":
      return cellText(node, scope);
    default:
      return inline([node], scope);
  }
}

// A fence the writer must keep: an alert, or a component whose props need the YAML block.
function isPlainBlock(node: Element, scope: Scope): boolean {
  return (
    alertOf(node) !== undefined ||
    (ALERT_KINDS.has(node[0].toUpperCase()) && scope.plain) ||
    attributes(node, true)[1] !== ""
  );
}

function component(node: Element, scope: Scope): string {
  const children = childrenOf(node);
  // A `blockquote` with an `as` is how Comark reads `> [!NOTE]`; a plain file also gives a block
  // named after a kind that form.
  const kind = (alertOf(node) ?? (scope.plain ? node[0] : "")).toUpperCase();
  if (alertOf(node) !== undefined || ALERT_KINDS.has(kind)) {
    return quoted(`[!${kind}]\n${flow(children, scope)}`.trimEnd());
  }
  const colons = ":".repeat(scope.depth + 2);
  const within = { ...scope, depth: scope.depth + 1 };
  // Comark reads `#name` up to the next one or the end of the fence, so only the slots that
  // close a fence are written that way. One with content after it stays a `template` fence.
  let end = children.length;
  while (slotOf(children[end - 1]) !== undefined) end--;
  const body = [
    flow(children.slice(0, end), within),
    ...children
      .slice(end)
      .map((slot) => `#${slotOf(slot)}\n${flow(childrenOf(slot), within)}`.trimEnd()),
  ]
    .filter(Boolean)
    .join("\n\n");
  const [inlineProps, yamlProps] = attributes(node, true);
  return `${colons}${node[0]}${inlineProps}\n${yamlProps}${body && `${body}\n`}${colons}`;
}

function item(node: Node, scope: Scope, bullet: string, number: number): string {
  const mark = bullet === "-" || bullet === "*" ? bullet : `${number}${bullet}`;
  const checked = checkedOf(node);
  const task = checked === undefined ? "" : checked ? "[x] " : "[ ] ";
  // A task's checkbox is written as `[x] `, so its paragraph is rebuilt without it.
  const children =
    checked === undefined
      ? blockChildren(childrenOf(node))
      : [["p", {}, ...inlineOf(node)] satisfies Node, ...besideText(node)];
  let body = "";
  let previous: Node | undefined;
  for (const child of children) {
    // A list right under its paragraph keeps the list tight.
    const tight =
      previous !== undefined && typeOf(previous) === "paragraph" && typeOf(child) === "list";
    if (previous) body += tight ? "\n" : "\n\n";
    body += flow([child], scope);
    previous = child;
  }
  const indent = " ".repeat(mark.length + 1);
  return `${mark} ${task}${body}`.replace(/\n(?=[^\n])/g, `\n${indent}`).trimEnd();
}

// The rows of a table, in a `thead` and a `tbody` or beside each other.
function rowsOf(node: Node): Node[] {
  return childrenOf(node).flatMap((child) => (child[0] === "tr" ? [child] : rowsOf(child)));
}

const ALIGN = /text-align:\s*(left|right|center)/;

function table(rows: Nodes, scope: Scope): string {
  const header = rows[0] ? childrenOf(rows[0]) : [];
  const rule = header.map((cell) => {
    const align = typeof cell !== "string" ? ALIGN.exec(string(cell[1].style))?.[1] : undefined;
    return align === "left"
      ? ":--"
      : align === "right"
        ? "--:"
        : align === "center"
          ? ":-:"
          : "---";
  });
  const line = (cells: Nodes): string =>
    cells.length === 0 ? "|  |" : `| ${cells.map((cell) => cellText(cell, scope)).join(" | ")} |`;
  return [
    line(header),
    `| ${rule.join(" | ")} |`,
    ...rows.slice(1).map((row) => line(childrenOf(row))),
  ].join("\n");
}

function cellBars(value: string, scope: Scope): string {
  return scope.cell ? value.replaceAll("|", "\\|") : value;
}

function cellText(cell: Node, scope: Scope): string {
  const children = childrenOf(cell);
  if (children.length === 0) return "";
  const [only] = children;
  const text =
    children.length === 1 && typeof only === "string"
      ? escape(only, false, true, scope.plain)
      : inline(children, { ...scope, cell: true }, false);
  return text.replace(NEWLINE_GLOBAL, " ");
}

// `lineStart` is false where the text follows a marker on its line, such as a heading's `#`.
function inline(nodes: Nodes, scope: Scope, lineStart = true, parent?: Node): string {
  let out = "";
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (node === undefined) continue;
    const atStart = out === "" ? lineStart : out.endsWith("\n");
    out += phrase(node, scope, atStart, parent, nodes[index + 1]);
  }
  return out;
}

function phrase(node: Node, scope: Scope, atStart: boolean, parent?: Node, next?: Node): string {
  if (typeof node === "string") return escape(node, atStart, next === undefined, scope.plain);
  const children = childrenOf(node);
  const attrs = node[1];
  switch (typeOf(node)) {
    case "strong":
      return wrap("**", inline(children, scope, false, node), mark(node, scope, []));
    case "emphasis": {
      // `***a***` reads back as emphasis around strong, whichever was outside.
      const besideStrong =
        (parent !== undefined && typeOf(parent) === "strong") ||
        [children[0], children.at(-1)].some(
          (child) => child !== undefined && typeOf(child) === "strong",
        );
      return wrap(
        besideStrong ? "_" : "*",
        inline(children, scope, false, node),
        mark(node, scope, []),
      );
    }
    case "delete":
      return wrap("~~", inline(children, scope, false, node), mark(node, scope, []));
    case "inlineCode": {
      const value = cellBars(deepText(children), scope);
      // The shortest run the value does not hold. Comark takes a line that starts with three
      // backticks for a code block, so one more than the longest run is one too many.
      const runs = new Set(value.match(/`+/g)?.map((run) => run.length));
      let length = 1;
      while (runs.has(length)) length++;
      const fence = "`".repeat(length);
      // A parser strips one space on each side, which lets a value start or end with a backtick.
      const pad = /^`|`$|^ .* $/s.test(value) && value.trim() !== "" ? " " : "";
      return `${fence}${pad}${value}${pad}${fence}${mark(node, scope, [])}`;
    }
    case "link":
      return `[${inline(children, scope, false, node)}](${target(attrs.href, attrs.title, scope)})${mark(node, scope, ["href", "title"])}`;
    case "image":
      return `![${escapeAlt(string(attrs.alt), scope)}](${target(attrs.src, attrs.title, scope)})${mark(node, scope, ["src", "alt", "title"])}`;
    case "break":
      return "\\\n";
    case "html":
      return htmlSource(node);
    case "block": {
      if (alertOf(node) !== undefined) return block(node, scope, "-");
      const content = inline(children, scope, false, node);
      // SAFETY: `typeOf` gives `block` to an element only.
      const props = cellBars(attributes(node as Element, false)[0], scope);
      // Comark's span is `[text]{attrs}`; `:span[text]` reads back as a block of its own.
      if (node[0] === "span") return `[${content}]${props || "{}"}`;
      return `:${node[0]}${content && `[${content}]`}${props}`;
    }
    default:
      return block(node, scope, "-");
  }
}

const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "source", "wbr"]);

// Raw HTML as it was written: a source kept whole, or an element put back as its tag. A comment
// that is no HTML source is `<!-- … -->`. This is what a page shows; `htmlSource` is what a file gets.
export function rawHtml(node: Node): string {
  return html(node, (value) => value);
}

// The same for a file: the text and the attribute values of an element were unescaped when read,
// so they are escaped again, and `&lt;script&gt;` does not come back as a live `<script>`.
function htmlSource(node: Node): string {
  return html(node, escapeHtml);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function html(node: Node, escapeValue: (value: string) => string): string {
  if (typeof node === "string") return node;
  if (node[0] === null) return node[1].$?.html ? node[2] : `<!--${node[2]}-->`;
  const attrs = Object.entries(node[1])
    .filter(([key, value]) => key !== "$" && value !== undefined && value !== false)
    .map(([key, value]) => (value === true ? ` ${key}` : ` ${key}="${escapeValue(string(value))}"`))
    .join("");
  if (VOID.has(node[0])) return `<${node[0]}${attrs}>`;
  const inner = childrenOf(node)
    .map((child) => (typeof child === "string" ? escapeValue(child) : html(child, escapeValue)))
    .join("");
  return `<${node[0]}${attrs}>${inner}</${node[0]}>`;
}

// `** a**` is not bold, so the spaces move outside the marks.
function wrap(mark: string, content: string, attrs = ""): string {
  const [, lead = "", core = "", trail = ""] = /^(\s*)(.*?)(\s*)$/s.exec(content) ?? [];
  return core ? `${lead}${mark}${core}${mark}${attrs}${trail}` : content;
}

// Comark's `{#id .class key="value"}` after a heading, a mark, a link or an image. What the syntax
// of the element itself gives is left out; a plain file has no such syntax.
function markAttributes(node: Exclude<Node, string>, own: string[]): string {
  const kept = { ...node[1] };
  for (const key of own) delete kept[key];
  const [attrs] = attributes(["mark", kept], false);
  return attrs && ` ${attrs}`;
}

function mark(node: Exclude<Node, string>, scope: Scope, own: string[]): string {
  return scope.plain ? "" : cellBars(markAttributes(node, own).trimStart(), scope);
}

function target(url: unknown, title: unknown, scope: Scope): string {
  const href = scope.cell ? string(url).replaceAll("\\", "\\\\") : string(url);
  const destination =
    href === "" || /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, "\\$&")}>` : href;
  const result =
    typeof title === "string" && title
      ? `${destination} "${title.replace(/["\\]/g, "\\$&")}"`
      : destination;
  return cellBars(result, scope);
}

// The attributes of a component and, for a fence, its `---` block of YAML props: the place sites
// give a list or an object. An inline component has no such block, so there they stay JSON. A
// `:name` attribute is a binding and holds its path or JSON as written.
function attributes(node: Element, fence: boolean): [inline: string, yaml: string] {
  const attrs = node[1];
  const parts: string[] = [];
  const lines: string[] = [];
  for (const key in attrs) {
    if (key === "$" || !Object.hasOwn(attrs, key)) continue;
    const value = attrs[key];
    if (value === undefined) continue;
    // A leading `:` is Comark's raw binding; its value is held under the bare name.
    const name = key.replace(/^:/, "");
    const bound = key.startsWith(":");
    // Comark reads a bare `key` as the binding `:key="true"`.
    if (bound && value === "true") parts.push(name);
    else if (bound && typeof value === "string") parts.push(binding(key, value));
    else if (fence && typeof value === "object" && value !== null)
      lines.push(`${yamlScalar(name)}:${yaml(value, "  ")}`);
    else if (value === true) parts.push(name);
    else if (
      typeof value === "string" &&
      !value.includes("\n") &&
      !escapesClosingQuote(value) &&
      !(value.includes('"') && value.includes("'"))
    ) {
      const quote = value.includes('"') ? "'" : '"';
      parts.push(`${name}=${quote}${value}${quote}`);
    }
    // A `:` attribute holds JSON, the one form that carries a number, `false`, a list or any string.
    else parts.push(binding(`:${name}`, JSON.stringify(value)));
  }
  return [
    parts.length > 0 ? `{${parts.join(" ")}}` : "",
    lines.length > 0 ? `---\n${lines.join("\n")}\n---\n` : "",
  ];
}

// Comark keeps backslashes in quoted values. After a backslash it checks the character
// two places ahead for the closing quote, then resumes scanning at the next character.
function escapesClosingQuote(value: string): boolean {
  if (!value.endsWith("\\")) return false;
  for (let i = value.indexOf("\\"); i !== -1; i = value.indexOf("\\", i + 3)) {
    if (i === value.length - 1) return true;
  }
  return false;
}

function binding(key: string, value: string): string {
  return UNQUOTED_DOUBLE.test(value)
    ? `${key}='${value.replace(SINGLE_QUOTE_GLOBAL, "\\u0027")}'`
    : `${key}="${value}"`;
}

// What follows a key or a `-`: a scalar on the same line, a list or an object on the lines below.
function yaml(value: unknown, indent: string): string {
  const entries = Array.isArray(value)
    ? value.map((item) => ["-", item] as const)
    : isRecord(value)
      ? Object.entries(value)
          .filter(([, item]) => item !== undefined)
          .map(([key, item]) => [`${yamlScalar(key)}:`, item] as const)
      : [];
  if (entries.length === 0) return ` ${yamlScalar(value)}`;
  return entries
    .map(([lead, item]) => {
      const below = yaml(item, `${indent}  `);
      // The first key of an item sits beside its dash.
      return `\n${indent}${lead}${lead === "-" ? below.replace(/^\n */, " ") : below}`;
    })
    .join("");
}

// JSON is YAML, so every value has a form. A word that YAML cannot take for anything else is bare.
function yamlScalar(value: unknown): string {
  const bare =
    typeof value === "string" &&
    /^[A-Za-z][\w./-]*(?: [\w./-]+)*$/.test(value) &&
    !/^(?:true|false|null|yes|no|on|off|y|n)$/i.test(value);
  return bare ? value : (JSON.stringify(value) ?? "null");
}

// `attrs` is open to any value; what is written as text has to be a string.
function string(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function longestRun(value: string, char: string): number {
  let longest = 0;
  let current = 0;
  for (const c of value) {
    current = c === char ? current + 1 : 0;
    longest = Math.max(longest, current);
  }
  return longest;
}

const NEWLINE_GLOBAL = /\n/g;
const UNQUOTED_DOUBLE = /["\n\\]/;
const SINGLE_QUOTE_GLOBAL = /'/g;
const NEEDS_INLINE_ESCAPE = /[\n\\*`[\]<~|{_&:@]|www\./i;
const NEEDS_LINE_START = /^\s*(?:[#>:+-=]|\d+[.)](?:\s|$))/;
const TRAILING_SPACES_NL = / +\n/g;
const SPECIAL_INLINE = /[\\*`[\]<~|{]/g;
const SPECIAL_INLINE_PLAIN = /[\\*`[\]<~|]/g;
const ESCAPED_FOOTNOTE = /\\\[(\^[\w-]+)\\\](?!\()/g;
const LOOSE_UNDERSCORE = /(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;
const HTML_ENTITY = /&(?=#?\w+;)/g;
const INLINE_COMPONENT = /(?<![\p{L}\p{N}:]):(?=[A-Za-z])/gu;
const PROTOCOL_COLON = /\b(https?):(?=\/\/)/gi;
const BARE_WWW = /\bwww\.(?=\S)/gi;
const EMAIL_AT = /(?<=\w)@(?=\w)/g;
const LINE_PREFIX_MARK = /^(\s*)([#>:])/;
const LINE_LIST_MARK = /^(\s*)([+-])(?=\s|$)/;
const LINE_ORDERED_MARK = /^(\s*\d+)([.)])(?=\s|$)/;
const LINE_SETEXT_MARK = /^(\s*)([=-])(?=[=\s-]*$)/;

function escape(value: string, atStart: boolean, atEnd: boolean, plain: boolean): string {
  if (value === "") return "";
  if (!NEEDS_INLINE_ESCAPE.test(value)) {
    return atStart && NEEDS_LINE_START.test(value) ? escapeLineStart(value, atEnd) : value;
  }
  let text = value;
  if (text.includes("\n")) text = text.replace(TRAILING_SPACES_NL, "\n");
  // `{` opens attributes and a binding in Comark alone.
  text = text.replace(plain ? SPECIAL_INLINE_PLAIN : SPECIAL_INLINE, "\\$&");
  // A footnote, which Comark would read as a span: `[^1]` and the `[^1]:` of its definition.
  if (plain && text.includes("[^")) text = text.replace(ESCAPED_FOOTNOTE, "[$1]");
  if (text.includes("_")) text = text.replace(LOOSE_UNDERSCORE, "\\_");
  if (text.includes("&")) text = text.replace(HTML_ENTITY, "\\&");
  if (text.includes(":")) {
    text = text.replace(INLINE_COMPONENT, "\\:").replace(PROTOCOL_COLON, "$1\\:");
  }
  if (text.includes(".")) text = text.replace(BARE_WWW, "www\\.");
  if (text.includes("@")) text = text.replace(EMAIL_AT, "\\@");
  if (!text.includes("\n")) {
    return atStart && NEEDS_LINE_START.test(text) ? escapeLineStart(text, atEnd) : text;
  }
  const lines = text.split("\n");
  return lines
    .map((line, index) => {
      const last = index === lines.length - 1;
      return (index > 0 || atStart) && NEEDS_LINE_START.test(line)
        ? escapeLineStart(line, !last || atEnd)
        : line;
    })
    .join("\n");
}

// Comark keeps an image's text as it is in the source, backslashes included, so this escapes
// only what CommonMark would read as a mark.
function escapeAlt(value: string, scope: Scope): string {
  const marks = scope.cell && !scope.plain ? /[*`[\]<]/g : /[\\*`[\]<]/g;
  const alt = value
    .replace(marks, "\\$&")
    .replace(LOOSE_UNDERSCORE, "\\_")
    .replace(HTML_ENTITY, "\\&")
    .replace(NEWLINE_GLOBAL, " ");
  return cellBars(alt, scope);
}

// What would open a heading, a quote, a list, a fence or a setext underline at the start of a line.
function escapeLineStart(line: string, whole: boolean): string {
  let out = line
    .replace(LINE_PREFIX_MARK, "$1\\$2")
    .replace(LINE_LIST_MARK, "$1\\$2")
    .replace(LINE_ORDERED_MARK, "$1\\$2");
  if (whole) out = out.replace(LINE_SETEXT_MARK, "$1\\$2");
  return out;
}
