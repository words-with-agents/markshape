// Builds every message: the block the way a reader finds it, where in it, what is wrong, the fix.
import { isRecord } from "./attrs.ts";
import { alertOf, blockOf, childrenOf, lineOf, plainText, typeOf } from "./nodes.ts";
import type { Issue, IssueCode, Node } from "./types.ts";

/** What one `safeParse` call knows about the block it reads. */
export interface Context {
  readonly name: string;
  /** The first heading, else a `title` prop. A fence has no line, so this is how a reader finds it. */
  readonly label: string | undefined;
  readonly file: string | undefined;
  readonly line: number | undefined;
}

/** Where an issue is: the path for a program, the same path in words for a reader. */
export interface Place {
  readonly path: readonly (string | number)[];
  readonly words: string;
  /** The top-level node the value came from. */
  readonly node?: Node | undefined;
  /** The line of the item or row inside that node, when the adapter gave one. */
  readonly line?: number | undefined;
}

/** The line a node starts on: its own note, else the line of the fence an adapter read it from. */
function lineAt(node: Node | undefined): number | undefined {
  return node === undefined ? undefined : (lineOf(node) ?? blockOf(node)?.line);
}

/** The name a block is written with: the tag of a component, or the kind of an alert. */
export function blockName(node: Node): string | undefined {
  return alertOf(node) ?? (typeof node === "string" ? undefined : (node[0] ?? undefined));
}

/** `inner` is the item or row the key names: its line is closer to the mistake than the fragment's. */
export function at(place: Place, key: string | number, words: string, inner?: Node): Place {
  return {
    path: [...place.path, key],
    words,
    node: place.node,
    line: lineAt(inner) ?? place.line,
  };
}

export function issue(
  context: Context,
  code: IssueCode,
  place: Place,
  problem: string,
  fix?: string,
  received?: unknown,
  more: Pick<Issue, "rule" | "node"> = {},
): Issue {
  const label = context.label === undefined ? "" : ` ${quoted(context.label)}`;
  const where = place.words === "" ? "" : `, ${place.words}`;
  const line = place.line ?? lineAt(place.node) ?? context.line;
  const said = [problem, fix].filter(Boolean).join(" ");
  return {
    code,
    message: `${context.name}${label}${where}: ${said}`,
    path: [...place.path],
    block: context.name,
    ...(context.label === undefined ? {} : { label: context.label }),
    where: place.words,
    problem,
    ...(fix === undefined ? {} : { fix }),
    ...(received === undefined ? {} : { received }),
    ...(more.rule === undefined ? {} : { rule: more.rule }),
    ...(more.node === undefined ? {} : { node: more.node }),
    ...(context.file === undefined ? {} : { file: context.file }),
    ...(line === undefined ? {} : { line }),
  };
}

export function labelOf(children: readonly Node[], title: unknown): string | undefined {
  const heading = children.find((node) => typeOf(node) === "heading");
  if (heading) return plainText(childrenOf(heading)).trim();
  return typeof title === "string" ? title : undefined;
}

export function quoted(value: unknown): string {
  if (typeof value === "string") return `"${value}"`;
  try {
    return String(value);
  } catch {
    // A revoked proxy, or an object whose `toString` throws: it is named, not printed.
    return "a value that cannot be read";
  }
}

/** `a list` or `an object`, for a value a sentence cannot print. A date prints, so it has none. */
export function kindOf(value: unknown): string | undefined {
  try {
    if (Array.isArray(value)) return "a list";
    return isRecord(value) && !isDate(value) ? "an object" : undefined;
  } catch {
    // A revoked proxy: `quoted` names it.
    return undefined;
  }
}

function isDate(value: unknown): boolean {
  try {
    Date.prototype.getTime.call(value);
    return true;
  } catch {
    // `getTime` throws on anything but a date, from this realm or another, as YAML's may be.
    return false;
  }
}

/** `"plain" or "outline"`, `"a", "b" or "c"`. */
export function oneOf(options: readonly string[]): string {
  const all = options.map(quoted);
  const last = all.pop() ?? "";
  return all.length === 0 ? last : `${all.join(", ")} or ${last}`;
}

/** The option a typo most likely meant: within two edits, and fewer than half its letters. */
export function nearest(value: unknown, options: readonly string[]): string | undefined {
  if (typeof value !== "string") return undefined;
  let best: string | undefined;
  let least = 3;
  for (const option of options) {
    const edits = distance(value.toLowerCase(), option.toLowerCase());
    if (edits < least && edits < Math.min(value.length, option.length) / 2) {
      best = option;
      least = edits;
    }
  }
  return best;
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        (row[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const SEPARATOR_NAMES = new Map([
  [":", "colon"],
  [";", "semicolon"],
  [",", "comma"],
  ["=", "equals sign"],
  ["|", "bar"],
  ["-", "dash"],
]);

export function separatorName(separator: string): string {
  return SEPARATOR_NAMES.get(separator) ?? quoted(separator);
}

const NODE_NAMES = new Map([
  ["heading", "heading"],
  ["paragraph", "paragraph"],
  ["list", "list"],
  ["table", "table"],
  ["code", "code block"],
  ["quote", "quote"],
  ["rule", "rule"],
  ["html", "HTML"],
  ["block", "block"],
]);

/**
 * What an issue keeps of a node, so a consumer names it in its own words. A text has the tag
 * `#text` and a comment `#comment`, as no element has.
 */
export function nodePart(node: Node): NonNullable<Issue["node"]> {
  const tag = typeof node === "string" ? "#text" : (node[0] ?? "#comment");
  return { type: typeOf(node), tag };
}

/** `the paragraph "Download the map before…"`, short enough to find in the file. */
export function describeNode(node: Node): string {
  const type = typeOf(node);
  const name = NODE_NAMES.get(type) ?? "text";
  if (type === "block") return `the ${blockName(node) ?? ""} block`;
  if (type !== "heading" && type !== "paragraph") return `the ${name}`;
  const text = plainText(childrenOf(node)).trim();
  return `the ${name} ${quoted(text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text)}`;
}
