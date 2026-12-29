// Builds every message: the block the way a reader finds it, where in it, what is wrong, the fix.
import { isRecord, own } from "./attrs.ts";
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
  readonly inner?: Place;
  /** The top-level node the value came from. */
  readonly node?: Node | undefined;
  /** The line of the item or row inside that node, when the adapter gave one. */
  readonly line?: number | undefined;
}

const SEPARATOR_NAMES = {
  ":": "colon",
  ";": "semicolon",
  ",": "comma",
  "=": "equals sign",
  "|": "bar",
  "-": "dash",
} satisfies Record<string, string>;

const NODE_NAMES = {
  heading: "heading",
  paragraph: "paragraph",
  list: "list",
  table: "table",
  code: "code block",
  quote: "quote",
  rule: "rule",
  html: "HTML",
} satisfies Record<string, string>;

export const lineAt = (node: Node | undefined): number | undefined =>
  node === undefined ? undefined : (lineOf(node) ?? blockOf(node)?.line);

/** The name a block is written with: the tag of a component, or the kind of an alert. */
export const blockName = (node: Node): string | undefined =>
  alertOf(node) ?? (typeof node === "string" ? undefined : (node[0] ?? undefined));

/** `inner` is the item or row the key names: its line is closer to the mistake than the fragment's. */
export function at(place: Place, key: string | number, words: string, inner?: Node): Place {
  return { path: [...place.path, key], words, node: place.node, line: lineAt(inner) ?? place.line };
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
  return {
    code,
    message: `${context.name}${label}${where}: ${[problem, fix].filter(Boolean).join(" ")}`,
    path: [...place.path],
    block: context.name,
    ...(context.label !== undefined && { label: context.label }),
    where: place.words,
    problem,
    ...(fix !== undefined && { fix }),
    ...(received !== undefined && { received }),
    ...(more.rule !== undefined && { rule: more.rule }),
    ...(more.node !== undefined && { node: more.node }),
    ...(context.file !== undefined && { file: context.file }),
    ...(line !== undefined && { line }),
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
  } catch {
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  try {
    Date.prototype.getTime.call(value);
  } catch {
    // `getTime` throws on anything but a date, from this realm or another, as YAML's may be.
    return "an object";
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
  const written = value.toLowerCase();
  let best: string | undefined;
  let least = 3;
  for (const option of options) {
    const edits = distance(written, option.toLowerCase(), least);
    if (edits < least && edits < Math.min(value.length, option.length) / 2) {
      best = option;
      least = edits;
    }
  }
  return best;
}

/**
 * The edits from `a` to `b`, or `limit` when it takes that many. A picklist can hold thousands of
 * options, so it tries an edit only where the two differ, and `limit` keeps those tries few.
 */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) >= limit) return limit;
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  const [restA, restB] = [a.slice(same), b.slice(same)];
  if (restA === "" || restB === "") return restA.length + restB.length;
  const [nextA, nextB] = [restA.slice(1), restB.slice(1)];
  return (
    1 +
    Math.min(
      distance(nextA, nextB, limit - 1),
      distance(nextA, restB, limit - 1),
      distance(restA, nextB, limit - 1),
    )
  );
}

export const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

export const separatorName = (separator: string): string =>
  own(SEPARATOR_NAMES, separator) ?? quoted(separator);

/**
 * What an issue keeps of a node, so a consumer names it in its own words. A text has the tag
 * `#text` and a comment `#comment`, as no element has.
 */
export function nodePart(node: Node): NonNullable<Issue["node"]> {
  return { type: typeOf(node), tag: typeof node === "string" ? "#text" : (node[0] ?? "#comment") };
}

/** `the paragraph "Download the map before…"`, short enough to find in the file. */
export function describeNode(node: Node): string {
  const type = typeOf(node);
  if (type === "block") return `the ${blockName(node) ?? ""} block`;
  const name = own(NODE_NAMES, type) ?? "text";
  if (type !== "heading" && type !== "paragraph") return `the ${name}`;
  const text = plainText(childrenOf(node)).trim();
  return `the ${name} ${quoted(text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text)}`;
}
