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

export function stringify(nodes: Nodes): string {
  return flow(nodes, { depth: 0, plain: false });
}

export function stringifyPlain(nodes: Nodes): string {
  return flow(nodes, { depth: 0, plain: true });
}

interface Scope {
  depth: number;
  plain: boolean;
  cell?: boolean;
}

const ALERT = /^\\\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\\\](?=\n|$)/i;
const ALERT_KINDS = new Set(["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"]);
const ALIGN = /text-align:\s*(left|right|center)/;
const ALIGN_RULE = new Map([
  ["left", ":--"],
  ["right", "--:"],
  ["center", ":-:"],
]);
const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "source", "wbr"]);
const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

function flow(nodes: Nodes, scope: Scope): string {
  const chunks: string[] = [];
  let run: Node[] = [];
  let bullet = "";
  const flush = (): void => {
    if (run.length === 0) return;
    chunks.push(
      ...(run.every((node) => typeOf(node) === "html")
        ? run.map(htmlSource)
        : [inline(run, scope)]),
    );
    run = [];
  };
  for (const node of nodes) {
    if (isInline(node)) {
      run.push(node);
      continue;
    }
    flush();
    const type = typeOf(node);
    // Two lists in a row with the same marker read back as one list.
    bullet =
      type === "list" || type === "item"
        ? node[0] === "ol"
          ? bullet === "."
            ? ")"
            : "."
          : bullet === "-"
            ? "*"
            : "-"
        : "";
    chunks.push(block(node, scope, bullet));
  }
  flush();
  return chunks.join("\n\n");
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
      const text = inline(children, scope, false).replace(/\n/g, " ").replace(/#+$/, "\\$&");
      const id = scope.plain ? string(node[1].id) : "";
      const attrs = scope.plain ? "" : mark(node, scope, [], true);
      return `${"#".repeat(Number(node[0]?.slice(1)))} ${text}${id && ` {#${id}}`}${attrs}`.trimEnd();
    }
    case "paragraph":
      return inline(children, scope);
    case "list": {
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
      // SAFETY: `typeOf` gives `code` to an element only.
      const { lang, meta, value } = codeOf(node as Element);
      const fence = "`".repeat(Math.max(3, longestBacktickRun(value) + 1));
      return `${fence}${[lang, meta].filter(Boolean).join(" ")}\n${value}\n${fence}`;
    }
    case "quote": {
      const body = flow(children, scope);
      return quoted(scope.plain ? body.replace(ALERT, "[!$1]") : body);
    }
    case "rule":
      // Not `---`: at the top of a fence or file that opens YAML props.
      return "***";
    case "block": {
      // SAFETY: `typeOf` gives `block` to an element only.
      const element = node as Element;
      const kind = (alertOf(element) ?? (scope.plain ? element[0] : "")).toUpperCase();
      if (alertOf(element) !== undefined || ALERT_KINDS.has(kind)) {
        return quoted(`[!${kind}]\n${flow(children, scope)}`.trimEnd());
      }
      const [inlineProps, yamlProps] = attributes(element, true);
      if (children.length > 0 && children.every(isInline) && yamlProps === "") {
        return inline([node], scope);
      }
      const colons = ":".repeat(scope.depth + 2);
      const within = { ...scope, depth: scope.depth + 1 };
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
      return `${colons}${element[0]}${inlineProps}\n${yamlProps}${body && `${body}\n`}${colons}`;
    }
    case "cell":
      return cellText(node, scope);
    default:
      return inline([node], scope);
  }
}

function item(node: Node, scope: Scope, bullet: string, number: number): string {
  const mark = bullet === "-" || bullet === "*" ? bullet : `${number}${bullet}`;
  const checked = checkedOf(node);
  const task = checked === undefined ? "" : checked ? "[x] " : "[ ] ";
  const children =
    checked === undefined
      ? blockChildren(childrenOf(node))
      : [["p", {}, ...inlineOf(node)] satisfies Node, ...besideText(node)];
  let body = "";
  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    if (i > 0) {
      // A list right under its paragraph keeps the list tight.
      body += typeOf(children[i - 1]!) === "paragraph" && typeOf(child) === "list" ? "\n" : "\n\n";
    }
    body += flow([child], scope);
  }
  return `${mark} ${task}${body}`
    .replace(/\n(?=[^\n])/g, `\n${" ".repeat(mark.length + 1)}`)
    .trimEnd();
}

function rowsOf(node: Node): Node[] {
  return childrenOf(node).flatMap((child) => (child[0] === "tr" ? [child] : rowsOf(child)));
}

function table(rows: Nodes, scope: Scope): string {
  const header = rows[0] ? childrenOf(rows[0]) : [];
  const rule = header.map((cell) => {
    const align = typeof cell !== "string" ? ALIGN.exec(string(cell[1].style))?.[1] : undefined;
    return ALIGN_RULE.get(align ?? "") ?? "---";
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
  const text =
    children.length === 1 && typeof children[0] === "string"
      ? escape(children[0], false, true, scope.plain)
      : inline(children, { ...scope, cell: true }, false);
  return text.replace(NEWLINE_GLOBAL, " ");
}

function inline(nodes: Nodes, scope: Scope, lineStart = true, parent?: Node): string {
  let out = "";
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node !== undefined) {
      out += phrase(node, scope, out === "" ? lineStart : out.endsWith("\n"), parent, nodes[i + 1]);
    }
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
        [children[0], children.at(-1)].some((c) => c !== undefined && typeOf(c) === "strong");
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
      const runs = new Set(value.match(/`+/g)?.map((run) => run.length));
      let length = 1;
      while (runs.has(length)) length++;
      const fence = "`".repeat(length);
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
      return node[0] === "span"
        ? `[${content}]${props || "{}"}`
        : `:${node[0]}${content && `[${content}]`}${props}`;
    }
    default:
      return block(node, scope, "-");
  }
}

export function rawHtml(node: Node): string {
  return html(node, (value) => value);
}

function htmlSource(node: Node): string {
  return html(node, (value) => value.replace(/[&<>"]/g, (ch) => HTML_ENTITIES[ch] ?? ch));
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

function wrap(delim: string, content: string, attrs = ""): string {
  const [, lead = "", core = "", trail = ""] = /^(\s*)(.*?)(\s*)$/s.exec(content) ?? [];
  return core ? `${lead}${delim}${core}${delim}${attrs}${trail}` : content;
}

function mark(
  node: Exclude<Node, string>,
  scope: Scope,
  own: string[],
  leadingSpace = false,
): string {
  if (scope.plain) return "";
  const kept = { ...node[1] };
  for (const key of own) delete kept[key];
  const [attrs] = attributes(["mark", kept], false);
  if (!attrs) return "";
  return leadingSpace ? ` ${attrs}` : cellBars(attrs, scope);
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

function attributes(node: Element, fence: boolean): [inline: string, yaml: string] {
  const parts: string[] = [];
  const lines: string[] = [];
  for (const [key, value] of Object.entries(node[1])) {
    if (key === "$" || value === undefined) continue;
    const name = key.replace(/^:/, "");
    const bound = key.startsWith(":");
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
    } else parts.push(binding(`:${name}`, JSON.stringify(value)));
  }
  return [
    parts.length > 0 ? `{${parts.join(" ")}}` : "",
    lines.length > 0 ? `---\n${lines.join("\n")}\n---\n` : "",
  ];
}

// Comark keeps backslashes in quoted values and jumps two characters ahead after each backslash.
function escapesClosingQuote(value: string): boolean {
  if (!value.endsWith("\\")) return false;
  for (let i = value.indexOf("\\"); i !== -1; i = value.indexOf("\\", i + 3)) {
    if (i === value.length - 1) return true;
  }
  return false;
}

function binding(key: string, value: string): string {
  return /["\n\\]/.test(value)
    ? `${key}='${value.replaceAll("'", "\\u0027")}'`
    : `${key}="${value}"`;
}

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
      return `\n${indent}${lead}${lead === "-" ? below.replace(/^\n */, " ") : below}`;
    })
    .join("");
}

function yamlScalar(value: unknown): string {
  const bare =
    typeof value === "string" &&
    /^[A-Za-z][\w./-]*(?: [\w./-]+)*$/.test(value) &&
    !/^(?:true|false|null|yes|no|on|off|y|n)$/i.test(value);
  return bare ? value : (JSON.stringify(value) ?? "null");
}

function string(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function longestBacktickRun(value: string): number {
  let longest = 0;
  for (const [run] of value.matchAll(/`+/g)) longest = Math.max(longest, run.length);
  return longest;
}

const NEWLINE_GLOBAL = /\n/g;
const LOOSE_UNDERSCORE = /(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;
const HTML_ENTITY = /&(?=#?\w+;)/g;

function escape(value: string, atStart: boolean, atEnd: boolean, plain: boolean): string {
  if (value === "") return "";
  let text = value
    .replace(/(?<! ) +\n/g, "\n")
    .replace(plain ? /[\\*`[\]<~|]/g : /[\\*`[\]<~|{]/g, "\\$&");
  if (plain) text = text.replace(/\\\[(\^[\w-]+)\\\](?!\()/g, "[$1]");
  text = text
    .replace(LOOSE_UNDERSCORE, "\\_")
    .replace(HTML_ENTITY, "\\&")
    .replace(/(?<![\p{L}\p{N}:]):(?=[A-Za-z])/gu, "\\:")
    .replace(/\b(https?):(?=\/\/)/gi, "$1\\:")
    .replace(/\bwww\.(?=\S)/gi, "www\\.")
    .replace(/(?<=\w)@(?=\w)/g, "\\@");
  const lines = text.split("\n");
  return lines
    .map((line, i) =>
      i > 0 || atStart ? escapeLineStart(line, i < lines.length - 1 || atEnd) : line,
    )
    .join("\n");
}

function escapeAlt(value: string, scope: Scope): string {
  const marks = scope.cell && !scope.plain ? /[*`[\]<]/g : /[\\*`[\]<]/g;
  return cellBars(
    value
      .replace(marks, "\\$&")
      .replace(LOOSE_UNDERSCORE, "\\_")
      .replace(HTML_ENTITY, "\\&")
      .replace(NEWLINE_GLOBAL, " "),
    scope,
  );
}

function escapeLineStart(line: string, whole: boolean): string {
  const out = line
    .replace(/^(\s*)([#>:])/, "$1\\$2")
    .replace(/^(\s*)([+-])(?=\s|$)/, "$1\\$2")
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, "$1\\$2");
  return whole ? out.replace(/^(\s*)([=-])(?=[=\s-]*$)/, "$1\\$2") : out;
}
