// Markdown from neutral nodes. The core's `write` and both adapters' `write` end here, so what it
// prints has to read back as the same nodes in Comark and in CommonMark with GFM.
import { isRecord } from "./attrs.ts";
import type { Node, Nodes } from "./types.ts";

const INLINE = new Set([
  "text",
  "strong",
  "emphasis",
  "delete",
  "inlineCode",
  "link",
  "image",
  "break",
]);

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
}

function flow(nodes: Nodes, scope: Scope): string {
  const chunks: string[] = [];
  let run: Node[] = [];
  let bullet = "";
  const flush = (): void => {
    // `html` is both a block and a tag inside a sentence; next to text it is the second.
    if (run.every((node) => node.type === "html"))
      chunks.push(...run.map((node) => node.value ?? ""));
    else chunks.push(inline(run, scope));
    run = [];
  };
  for (const node of nodes) {
    if (INLINE.has(node.type) || node.type === "html" || node.type === "cell") {
      run.push(node);
      continue;
    }
    if (run.length > 0) flush();
    // Two lists in a row with the same marker read back as one list.
    bullet = node.type === "list" || node.type === "item" ? marker(node, bullet) : "";
    chunks.push(block(node, scope, bullet));
  }
  if (run.length > 0) flush();
  return chunks.join("\n\n");
}

// The first line of a GitHub alert, as `escape` leaves it. Comark reads the marker as the quote's
// kind and drops it from the text, so only a plain file keeps it unescaped.
const ALERT = /^\\\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\\\](?=\n|$)/i;

function marker(node: Node, previous: string): string {
  if (node.attrs?.ordered === true) return previous === "." ? ")" : ".";
  return previous === "-" ? "*" : "-";
}

function block(node: Node, scope: Scope, bullet: string): string {
  const children = node.children ?? [];
  switch (node.type) {
    case "heading": {
      // A closing run of `#` is dropped by a parser unless it is escaped.
      const text = inline(children, scope, false).replace(/\n/g, " ").replace(/#+$/, "\\$&");
      const id = scope.plain ? string(node.attrs?.id) : "";
      return `${"#".repeat(Number(node.attrs?.depth ?? 1))} ${text}${id && ` {#${id}}`}`.trimEnd();
    }
    case "paragraph":
      return inline(children, scope);
    case "list":
      return children.map((child, index) => item(child, scope, bullet, index)).join("\n");
    case "item":
      return item(node, scope, bullet, 0);
    case "table":
      return table(children, scope);
    case "row":
      return table([node], scope);
    case "code": {
      const value = node.value ?? "";
      const fence = "`".repeat(Math.max(3, longestRun(value, "`") + 1));
      const info = [node.attrs?.lang, node.attrs?.meta].filter(Boolean).join(" ");
      return `${fence}${info}\n${value}\n${fence}`;
    }
    case "quote": {
      const body = flow(children, scope);
      return (scope.plain ? body.replace(ALERT, "[!$1]") : body)
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
    }
    case "rule":
      // Not `---`: at the top of a fence or of a file that opens YAML props.
      return "***";
    case "block": {
      const colons = ":".repeat(scope.depth + 2);
      const body = flow(children, { ...scope, depth: scope.depth + 1 });
      const [inline, yaml] = attributes(node, true);
      return `${colons}${string(node.attrs?.name)}${inline}\n${yaml}${body && `${body}\n`}${colons}`;
    }
    default:
      return inline([node], scope);
  }
}

function item(node: Node, scope: Scope, bullet: string, index: number): string {
  const mark = bullet === "-" || bullet === "*" ? bullet : `${index + 1}${bullet}`;
  const checked = node.attrs?.checked;
  const task = checked === undefined ? "" : checked === true ? "[x] " : "[ ] ";
  let body = "";
  let previous: Node | undefined;
  for (const child of node.children ?? []) {
    // A list right under its paragraph keeps the list tight.
    const tight = previous?.type === "paragraph" && child.type === "list";
    if (previous) body += tight ? "\n" : "\n\n";
    body += flow([child], scope);
    previous = child;
  }
  const indent = " ".repeat(mark.length + 1);
  return `${mark} ${task}${body}`.replace(/\n(?=[^\n])/g, `\n${indent}`).trimEnd();
}

function table(rows: Nodes, scope: Scope): string {
  const lines = rows.map(
    (row) => `| ${(row.children ?? []).map((cell) => cellText(cell, scope)).join(" | ")} |`,
  );
  const header = rows[0]?.children ?? [];
  const rule = header.map((cell) => {
    const align = cell.attrs?.align;
    return align === "left"
      ? ":--"
      : align === "right"
        ? "--:"
        : align === "center"
          ? ":-:"
          : "---";
  });
  lines.splice(1, 0, `| ${rule.join(" | ")} |`);
  return lines.join("\n");
}

function cellText(cell: Node, scope: Scope): string {
  return inline(cell.children ?? [], scope, false).replace(/\n/g, " ");
}

// `lineStart` is false where the text follows a marker on its line, such as a heading's `#`.
function inline(nodes: Nodes, scope: Scope, lineStart = true, parent?: Node): string {
  let out = "";
  for (const [index, node] of nodes.entries()) {
    const atStart = out === "" ? lineStart : out.endsWith("\n");
    out += phrase(node, scope, atStart, parent, nodes[index + 1]);
  }
  return out;
}

function phrase(node: Node, scope: Scope, atStart: boolean, parent?: Node, next?: Node): string {
  const children = node.children ?? [];
  switch (node.type) {
    case "text":
      return escape(node.value ?? "", atStart, next === undefined, scope.plain);
    case "strong":
      return wrap("**", inline(children, scope, false, node));
    case "emphasis": {
      // `***a***` reads back as emphasis around strong, whichever was outside.
      const besideStrong =
        parent?.type === "strong" ||
        children[0]?.type === "strong" ||
        children.at(-1)?.type === "strong";
      return wrap(besideStrong ? "_" : "*", inline(children, scope, false, node));
    }
    case "delete":
      return wrap("~~", inline(children, scope, false, node));
    case "inlineCode": {
      const value = node.value ?? "";
      // The shortest run the value does not hold. Comark takes a line that starts with three
      // backticks for a code block, so one more than the longest run is one too many.
      const runs = new Set(value.match(/`+/g)?.map((run) => run.length));
      let length = 1;
      while (runs.has(length)) length++;
      const fence = "`".repeat(length);
      // A parser strips one space on each side, which lets a value start or end with a backtick.
      const pad = /^`|`$|^ .* $/s.test(value) && value.trim() !== "" ? " " : "";
      return `${fence}${pad}${value}${pad}${fence}`;
    }
    case "link":
      return `[${inline(children, scope, false, node)}](${target(node.attrs?.href, node.attrs?.title)})`;
    case "image":
      return `![${escapeAlt(string(node.attrs?.alt))}](${target(node.attrs?.src, node.attrs?.title)})`;
    case "break":
      return "\\\n";
    case "html":
      return node.value ?? "";
    case "block": {
      const content = inline(children, scope, false, node);
      return `:${string(node.attrs?.name)}${content && `[${content}]`}${attributes(node, false)[0]}`;
    }
    case "cell":
      return cellText(node, scope);
    default:
      return block(node, scope, "-");
  }
}

// `** a**` is not bold, so the spaces move outside the marks.
function wrap(mark: string, content: string): string {
  const [, lead = "", core = "", trail = ""] = /^(\s*)(.*?)(\s*)$/s.exec(content) ?? [];
  return core ? `${lead}${mark}${core}${mark}${trail}` : content;
}

function target(url: unknown, title: unknown): string {
  const href = string(url);
  const destination =
    href === "" || /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, "\\$&")}>` : href;
  return typeof title === "string" && title
    ? `${destination} "${title.replace(/["\\]/g, "\\$&")}"`
    : destination;
}

// The attributes of a block and, for a fence, its `---` block of YAML props: the place sites give a
// list or an object. An inline component has no such block, so there they stay JSON.
function attributes(node: Node, fence: boolean): [inline: string, yaml: string] {
  const props = node.attrs?.props;
  const bound = node.attrs?.bound;
  const paths = new Map(isRecord(bound) ? Object.entries(bound) : []);
  const parts: string[] = [];
  const lines: string[] = [];
  for (const [key, value] of Object.entries(isRecord(props) ? props : {})) {
    const path = paths.get(key);
    if (value === undefined) continue;
    // A prop bound to a path is written as the binding, which a reader resolves from its own data.
    if (typeof path === "string" && !/["\n\\]/.test(path)) parts.push(`:${key}="${path}"`);
    else if (fence && typeof value === "object" && value !== null)
      lines.push(`${yamlScalar(key)}:${yaml(value, "  ")}`);
    else if (value === true) parts.push(key);
    else if (typeof value === "string" && !/["\n\\]/.test(value)) parts.push(`${key}="${value}"`);
    else if (typeof value === "string" && !/['\n\\]/.test(value)) parts.push(`${key}='${value}'`);
    // A `:` attribute holds JSON, the one form that carries a number, `false`, a list or any string.
    else {
      const json = JSON.stringify(value);
      parts.push(
        json.includes('"') ? `:${key}='${json.replace(/'/g, "\\u0027")}'` : `:${key}="${json}"`,
      );
    }
  }
  return [
    parts.length > 0 ? `{${parts.join(" ")}}` : "",
    lines.length > 0 ? `---\n${lines.join("\n")}\n---\n` : "",
  ];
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

function escape(value: string, atStart: boolean, atEnd: boolean, plain: boolean): string {
  const marks = value
    // Two spaces before a line end would read back as a break.
    .replace(/ +\n/g, "\n")
    // `{` opens attributes and a binding in Comark alone.
    .replace(plain ? /[\\*`[\]<~|]/g : /[\\*`[\]<~|{]/g, "\\$&");
  // A footnote, which Comark would read as a span: `[^1]` and the `[^1]:` of its definition.
  const text = (plain ? marks.replace(/\\\[(\^[\w-]+)\\\](?!\()/g, "[$1]") : marks)
    // `snake_case` needs no escape: `_` inside a word marks nothing.
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_")
    .replace(/&(?=#?\w+;)/g, "\\&")
    // `:name` after a space is an inline Comark component.
    .replace(/(?<![\p{L}\p{N}:]):(?=[A-Za-z])/gu, "\\:")
    // GFM and Comark turn a bare URL or address into a link.
    .replace(/\b(https?):(?=\/\/)/gi, "$1\\:")
    .replace(/\bwww\.(?=\S)/gi, "www\\.")
    .replace(/(?<=\w)@(?=\w)/g, "\\@");
  const lines = text.split("\n");
  return lines
    .map((line, index) => {
      const last = index === lines.length - 1;
      return index > 0 || atStart ? escapeLineStart(line, !last || atEnd) : line;
    })
    .join("\n");
}

// Comark keeps an image's text as it is in the source, backslashes included, so this escapes
// only what CommonMark would read as a mark.
function escapeAlt(value: string): string {
  return value
    .replace(/[\\*`[\]<]/g, "\\$&")
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .replace(/\n/g, " ");
}

// What would open a heading, a quote, a list, a fence or a setext underline at the start of a line.
function escapeLineStart(line: string, whole: boolean): string {
  const start = line
    .replace(/^(\s*)([#>:])/, "$1\\$2")
    .replace(/^(\s*)([+-])(?=\s|$)/, "$1\\$2")
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, "$1\\$2");
  return whole ? start.replace(/^(\s*)([=-])(?=[=\s-]*$)/, "$1\\$2") : start;
}
