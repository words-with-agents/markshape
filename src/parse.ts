// `safeParse`: reads a block against its schema. It never throws, and it keeps every value that is
// valid, so a page still renders what it can.
import {
  at,
  describeNode,
  issue,
  labelOf,
  oneOf,
  plural,
  quoted,
  separatorName,
  type Context,
  type Place,
} from "./issues.ts";
import {
  variantOptions,
  view,
  type ActionView,
  type AtomView,
  type BlockSchema,
  type InferOutput,
  type Shape,
} from "./model.ts";
import { isRecord } from "./attrs.ts";
import { countWords, inlineOf, plainText, soundNodes, tidyInline } from "./nodes.ts";
import { isPromiseLike, isStandardSchema } from "./standard.ts";
import type { Block, Issue, IssueCode, Node, Rest, Result } from "./types.ts";

type Emit = (code: IssueCode, place: Place, problem: string) => void;

/** What a fragment read. `whole` is false when an item was dropped, so its limits would miscount. */
interface Read {
  readonly value: unknown;
  readonly whole: boolean;
}

export function safeParse<S extends BlockSchema>(
  schema: S,
  block: Block,
  options?: { partial?: boolean },
): Result<InferOutput<S>> {
  const { output, issues, pending } = readBlock(schema, block, options?.partial === true);
  if (issues.length === 0 && pending.length === 0) {
    // SAFETY: `output` holds one valid value per key of the schema, which is what `InferOutput` describes.
    return { success: true, output: output as InferOutput<S>, issues: [], pending: [] };
  }
  // SAFETY: each key that is set holds a valid value of the schema, and `Partial` allows the rest to be absent.
  return { success: false, output: output as Partial<InferOutput<S>>, issues, pending };
}

/** What `safeParse` finds, before it is typed. A block's own `~standard` reads any value with it. */
export function readBlock(
  schema: BlockSchema,
  input: unknown,
  partial: boolean,
): { output: Record<string, unknown>; issues: Issue[]; pending: string[] } {
  // A block can come from an adapter outside this package or from a model's half-written output,
  // so its shape is checked once here and the readers below trust it.
  const source = isRecord(input) ? input : {};
  const props = new Map(Object.entries(isRecord(source.props) ? source.props : {}));
  const children = soundNodes(source.children);

  const context: Context = {
    name: schema.name,
    label: labelOf(children, props.get("title")),
    file: typeof source.file === "string" ? source.file : undefined,
    line: typeof source.line === "number" ? source.line : undefined,
  };
  const issues: Issue[] = [];
  const pending: string[] = [];
  const output: Record<string, unknown> = {};
  const emit: Emit = (code, place, problem) => issues.push(issue(context, code, place, problem));

  const shape = pickShape(schema, props, partial, pending, emit);
  if (shape) {
    readProps(shape, props, output, partial, pending, emit);
    if (schema.type === "block") {
      readFragments(shape, children, output, partial, pending, context, issues);
    }
  }
  return { output, issues, pending };
}

function pickShape(
  schema: BlockSchema,
  props: ReadonlyMap<string, unknown>,
  partial: boolean,
  pending: string[],
  emit: Emit,
): Shape | undefined {
  if (!schema.variant) return schema;
  const { key, shapes } = schema.variant;
  const value = props.get(key);
  const found = shapes.find((shape) =>
    variantOptions(shape, key).some((option) => option === value),
  );
  if (found) return found;
  if (partial && value === undefined) {
    pending.push(key);
    return undefined;
  }
  const all = oneOf(shapes.flatMap((shape) => variantOptions(shape, key)));
  emit(
    "variant-unknown",
    { path: [key], words: key },
    value === undefined
      ? `the prop is missing. Write ${all}.`
      : `${quoted(value)} matches no variant. Write ${all}.`,
  );
  return undefined;
}

function readProps(
  shape: Shape,
  props: ReadonlyMap<string, unknown>,
  output: Record<string, unknown>,
  partial: boolean,
  pending: string[],
  emit: Emit,
): void {
  const known = shape.props ?? {};
  const missing = (key: string, place: Place): void => {
    if (partial) pending.push(key);
    else emit("prop-missing", place, "the prop is missing. Add it to the block.");
  };

  for (const [key, prop] of Object.entries(known)) {
    const place: Place = { path: [key], words: key };
    const raw = props.get(key);
    if (isStandardSchema(prop)) {
      const result = prop["~standard"].validate(raw);
      if (isPromiseLike(result)) {
        emit(
          "prop-invalid",
          place,
          "its validator is async, and a block is read in one go. Use a validator that is not async.",
        );
      } else if (result.issues) {
        const reason = result.issues[0]?.message ?? "the validator refused it";
        if (raw === undefined) missing(key, place);
        else emit("prop-invalid", place, `${quoted(raw)} is not valid: ${sentence(reason)}`);
      } else if (result.value !== undefined) {
        output[key] = result.value;
      }
      continue;
    }
    const atom = view(prop);
    if (raw === undefined || raw === null) {
      if (!atom.optional) missing(key, place);
      else if (atom.fallback !== undefined) output[key] = atom.fallback;
      continue;
    }
    const value = readScalar(atom, raw, place, emit, "prop-invalid");
    if (value !== undefined && runPipe(atom, value, place, emit)) output[key] = value;
  }

  const names = Object.keys(known);
  for (const key of props.keys()) {
    // A fence carries `id` and `class` for the page, not for the component.
    if (Object.hasOwn(known, key) || key === "id" || key === "class") continue;
    emit(
      "prop-unknown",
      { path: [key], words: key },
      names.length === 0
        ? "the block takes no props. Remove it."
        : `the block has no such prop. Remove it, or use one of ${names.join(", ")}.`,
    );
  }
}

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

function readScalar(
  atom: AtomView,
  raw: unknown,
  place: Place,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
): unknown {
  if (atom.type === "string") {
    if (typeof raw === "string") return raw;
    emit(
      code,
      place,
      raw === true
        ? "it has no value. Write one after it."
        : `${quoted(raw)} is not text. Put it in quotes.`,
    );
    return undefined;
  }
  if (atom.type === "number") {
    const value =
      typeof raw === "number"
        ? raw
        : typeof raw === "string" && raw.trim() !== ""
          ? Number(raw)
          : NaN;
    if (Number.isFinite(value)) return value;
    emit(code, place, `${quoted(raw)} is not a number. Write a number such as 8.`);
    return undefined;
  }
  if (atom.type === "boolean") {
    if (raw === true || raw === "true") return true;
    if (raw === false || raw === "false") return false;
    emit(code, place, `${quoted(raw)} is neither true nor false. Write true or false.`);
    return undefined;
  }
  const options = atom.options ?? [];
  if (options.some((option) => option === raw)) return raw;
  emit(code, place, `${quoted(raw)} is not an option. Write ${oneOf(options)}.`);
  return undefined;
}

function readPart(atom: AtomView, nodes: readonly Node[], place: Place, emit: Emit): unknown {
  let value: unknown;
  if (atom.type === "text") value = plainText(nodes).trim();
  else if (atom.type === "inline") value = tidyInline(nodes);
  else if (atom.type === "entry") value = readEntry(atom, nodes, place, emit);
  else value = readScalar(atom, plainText(nodes).trim(), place, emit, "fragment-invalid");
  return value !== undefined && runPipe(atom, value, place, emit) ? value : undefined;
}

function readEntry(atom: AtomView, nodes: readonly Node[], place: Place, emit: Emit): unknown {
  const parts = Object.entries(atom.shape ?? {}).map(([key, part]) => [key, view(part)] as const);
  const separator = atom.separator ?? ":";
  // Only text at the top level splits, so a colon inside a link or bold text stays in its piece.
  const pieces: Node[][] = [[]];
  for (const node of nodes) {
    let current = node;
    while (pieces.length < parts.length && current.type === "text") {
      const value = current.value ?? "";
      const index = value.indexOf(separator);
      if (index < 0) break;
      pieces.at(-1)?.push({ ...current, value: value.slice(0, index) });
      pieces.push([]);
      current = { ...current, value: value.slice(index + separator.length) };
    }
    pieces.at(-1)?.push(current);
  }

  const needed = parts.findLastIndex(([, part]) => !part.optional) + 1;
  if (pieces.length < needed) {
    const text = plainText(nodes).trim();
    const name = separatorName(separator);
    const found = pieces.length - 1;
    const [first, ...others] = text.split(/\s+/);
    const fix =
      parts.length === 2 && found === 0 && first && others.length > 0
        ? `${first}${separator} ${others.join(" ")}`
        : parts.map(([key]) => key).join(`${separator} `);
    emit(
      "entry-separator",
      place,
      `${quoted(text)} has ${found === 0 ? `no ${name}` : `${plural(found, name)} and needs ${needed - 1}`}. Write it as ${quoted(fix)}.`,
    );
    return undefined;
  }

  const out: Record<string, unknown> = {};
  let valid = true;
  for (const [index, [key, part]] of parts.entries()) {
    const piece = pieces[index];
    if (!piece) {
      if (part.fallback !== undefined) out[key] = part.fallback;
      continue;
    }
    const value = readPart(part, piece, at(place, key, `${place.words}, ${key}`), emit);
    if (value === undefined) valid = false;
    else out[key] = value;
  }
  return valid ? out : undefined;
}

function runPipe(atom: AtomView, value: unknown, place: Place, emit: Emit): boolean {
  let passed = true;
  for (const action of atom.pipe ?? []) {
    const problem = check(action, value);
    if (!problem) continue;
    emit(problem[0], place, problem[1]);
    passed = false;
  }
  return passed;
}

function check(action: ActionView, value: unknown): [IssueCode, string] | undefined {
  const limit = action.value ?? 0;
  if (action.type === "minLength" || action.type === "maxLength") {
    // `pipe` types these two for a string or a list, and nothing else has a length to check.
    if (typeof value !== "string" && !Array.isArray(value)) return undefined;
    const size = value.length;
    const has = `it has ${plural(size, typeof value === "string" ? "character" : "item")}`;
    if (action.type === "minLength" && size < limit) {
      return ["too-short", `${has} and needs at least ${limit}. Add ${limit - size} more.`];
    }
    if (action.type === "maxLength" && size > limit) {
      return ["too-long", `${has} and the limit is ${limit}. Remove ${size - limit}.`];
    }
    return undefined;
  }
  if (action.type === "maxWords") {
    const words = countWords(typeof value === "string" ? value : plainText(soundNodes(value)));
    return words > limit
      ? [
          "too-many-words",
          `it has ${plural(words, "word")} and the limit is ${limit}. Cut ${words - limit}.`,
        ]
      : undefined;
  }
  if (action.type === "pattern") {
    // `search` ignores a regex's `lastIndex`, so one with the `g` flag gives the same answer twice.
    return action.regex && String(value).search(action.regex) < 0
      ? ["pattern", `${quoted(value)} does not match. ${action.fix ?? ""}`]
      : undefined;
  }
  if (action.type === "url") {
    return isSafeUrl(String(value))
      ? undefined
      : [
          "url",
          `${quoted(value)} is not a link a page can use. Write an http, https or mailto URL, or a path.`,
        ];
  }
  // SAFETY: `custom` is the only action left, and `pipe` types its check for the value of its atom.
  return action.check?.(value as never) === false ? ["custom", action.fix ?? ""] : undefined;
}

function isSafeUrl(value: string): boolean {
  // A browser drops tabs and line breaks inside a scheme, so `java\tscript:` is refused with them.
  if (value === "" || /\s/.test(value) || value.startsWith("//")) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(value)?.[1];
  return scheme === undefined || ["http", "https", "mailto"].includes(scheme.toLowerCase());
}

function sole(node: Node, type: Node["type"]): Node | undefined {
  const [first, ...others] = (node.children ?? []).filter(
    (child) => child.type !== "text" || (child.value ?? "").trim() !== "",
  );
  return first?.type === type && others.length === 0 ? first : undefined;
}

/** Whether a fragment can claim a node. Not `exact` ignores the options, to report them instead. */
function matches(atom: AtomView, node: Node, exact: boolean): boolean {
  if (atom.type === "heading") {
    return (
      node.type === "heading" &&
      (!exact || atom.depth === undefined || node.attrs?.depth === atom.depth)
    );
  }
  if (atom.type === "list") {
    return (
      node.type === "list" &&
      (!exact || atom.ordered === undefined || (node.attrs?.ordered === true) === atom.ordered)
    );
  }
  if (atom.type === "code") {
    return (
      node.type === "code" &&
      (!exact || atom.lang === undefined || atom.lang.some((lang) => lang === node.attrs?.lang))
    );
  }
  if (atom.type === "image" || atom.type === "link") {
    return node.type === "paragraph" && sole(node, atom.type) !== undefined;
  }
  return node.type === atom.type;
}

function readFragment(atom: AtomView, node: Node, place: Place, emit: Emit): Read | undefined {
  if (!matches(atom, node, true)) {
    emit("fragment-invalid", place, wrongOption(atom, node));
    return undefined;
  }
  const part = atom.part && view(atom.part);
  if (part && atom.type !== "list") {
    const value = readPart(part, inlineOf(node), place, emit);
    return value === undefined ? undefined : { value, whole: true };
  }
  if (part) {
    const items = (node.children ?? []).filter((child) => child.type === "item");
    const values = items.map((item, index) =>
      readPart(
        part,
        inlineOf(item),
        at(place, index, `${place.words} item ${index + 1}`, item),
        emit,
      ),
    );
    const kept = values.filter((value) => value !== undefined);
    return { value: kept, whole: kept.length === values.length };
  }
  if (atom.type === "table") return readTable(atom, node, place, emit);
  if (atom.type === "code") {
    const { lang, meta } = node.attrs ?? {};
    const info = typeof meta === "string" ? meta : "";
    // The info string names the file as `[src/a.ts]` and the lines to highlight as `{1,3-4}`.
    const filename = /^\[([^\]]+)\]/.exec(info)?.[1];
    const spans = /(?:^|\s|\])\{([\d,\s-]+)\}/.exec(info)?.[1];
    return {
      value: {
        ...(typeof lang === "string" ? { lang } : {}),
        ...(info === "" ? {} : { meta: info }),
        ...(filename === undefined ? {} : { filename }),
        ...(spans === undefined ? {} : { highlights: lineNumbers(spans) }),
        value: node.value ?? "",
      },
      whole: true,
    };
  }
  if (atom.type === "image" || atom.type === "link") {
    const inner = sole(node, atom.type);
    const { src, alt, href, title } = inner?.attrs ?? {};
    const text = plainText(inner?.children ?? []);
    const end = typeof title === "string" ? { title } : {};
    return {
      value:
        atom.type === "image"
          ? { src: asText(src), alt: typeof alt === "string" ? alt : text, ...end }
          : { href: asText(href), text, ...end },
      whole: true,
    };
  }
  return { value: node.children ?? [], whole: true };
}

/** `1,3-4` as `[1, 3, 4]`. */
function lineNumbers(spans: string): number[] {
  return spans.split(",").flatMap((span) => {
    const [start = Number.NaN, end = start] = span.split("-").map(Number);
    if (!Number.isInteger(start) || !Number.isInteger(end)) return [];
    return Array.from({ length: Math.max(end - start + 1, 0) }, (_, index) => start + index);
  });
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function wrongOption(atom: AtomView, node: Node): string {
  if (atom.type === "heading") {
    return `the heading is level ${String(node.attrs?.depth)}. Write it with ${"#".repeat(atom.depth ?? 0)}.`;
  }
  if (atom.type === "list") {
    return atom.ordered
      ? "the list has bullets. Number its items, as in 1. and 2."
      : "the list is numbered. Start each item with a dash.";
  }
  const lang = node.attrs?.lang;
  return `the code block ${typeof lang === "string" ? `is ${quoted(lang)}` : "names no language"}. Open it with \`\`\`${atom.lang?.[0] ?? ""}.`;
}

function readTable(atom: AtomView, node: Node, place: Place, emit: Emit): Read | undefined {
  const rows = (node.children ?? []).filter((child) => child.type === "row");
  const cells = (row: Node | undefined): Node[] =>
    (row?.children ?? []).filter((child) => child.type === "cell");
  const headers = cells(rows[0]).map((cell) => plainText(inlineOf(cell)).trim().toLowerCase());
  const columns = Object.entries(atom.columns ?? {}).map(
    ([key, part]) => [key, view(part), headers.indexOf(key.toLowerCase())] as const,
  );

  const absent = columns.filter(([, part, index]) => index < 0 && !part.optional);
  for (const [key] of absent) {
    emit(
      "fragment-invalid",
      at(place, key, `${place.words}, column ${key}`),
      `the table has no ${quoted(key)} column. Add a column with that header.`,
    );
  }
  if (absent.length > 0) return undefined;

  const kept: Record<string, unknown>[] = [];
  const body = rows.slice(1);
  for (const [rowIndex, row] of body.entries()) {
    const out: Record<string, unknown> = {};
    let valid = true;
    const rowPlace = at(place, rowIndex, `${place.words} row ${rowIndex + 1}`, row);
    for (const [key, part, index] of columns) {
      const cell = cells(row)[index];
      const inline = cell && inlineOf(cell);
      // An optional column with nothing in its cell reads as a column left out of the table.
      if (!inline || (part.optional && plainText(inline).trim() === "")) {
        if (part.fallback !== undefined) out[key] = part.fallback;
        continue;
      }
      const value = readPart(part, inline, at(rowPlace, key, `${rowPlace.words}, ${key}`), emit);
      if (value === undefined) valid = false;
      else out[key] = value;
    }
    if (valid) kept.push(out);
  }
  return { value: kept, whole: kept.length === body.length };
}

function readFragments(
  shape: Shape,
  children: Node[],
  output: Record<string, unknown>,
  partial: boolean,
  pending: string[],
  context: Context,
  issues: Issue[],
): void {
  const fragments = Object.entries(shape.fragments ?? {}).map(
    ([name, fragment]) => [name, view(fragment)] as const,
  );
  // Two rounds, so a fragment whose options fit claims its node before one that would only report it.
  const claimed = new Map<string, Node>();
  const taken = new Set<Node>();
  for (const exact of [true, false]) {
    for (const [name, atom] of fragments) {
      if (atom.type === "rest" || claimed.has(name) || (!exact && atom.optional)) continue;
      const node = children.find((child) => !taken.has(child) && matches(atom, child, exact));
      if (!node) continue;
      claimed.set(name, node);
      taken.add(node);
    }
  }

  const last = children.at(-1);
  const left = children.filter((child) => !taken.has(child));
  for (const [name, atom] of fragments) {
    const node = claimed.get(name);
    const place: Place = { path: [name], words: name, node };
    const found: Issue[] = [];
    const emit: Emit = (code, where, problem) => found.push(issue(context, code, where, problem));

    let read: Read | undefined;
    if (atom.type === "rest") {
      read = { value: brand(left), whole: true };
    } else if (node) {
      read = readFragment(atom, node, place, emit);
    } else {
      if (atom.optional) {
        if (atom.fallback !== undefined) output[name] = atom.fallback;
      } else if (partial) {
        pending.push(name);
      } else {
        const kind = atom.type === "code" ? "code block" : atom.type;
        issues.push(issue(context, "fragment-missing", place, `the ${kind} is missing. Add one.`));
      }
      continue;
    }

    const passed = read?.whole === true && runPipe(atom, read.value, place, emit);
    // While a model is still writing, the last node is unfinished: its problems may be gone a token later.
    const held =
      partial && found.length > 0 && (atom.type === "rest" ? left.at(-1) : node) === last;
    if (held) pending.push(name);
    else issues.push(...found);
    if (read && (passed || held || !read.whole)) output[name] = read.value;
  }

  if (fragments.some(([, atom]) => atom.type === "rest")) return;
  for (const node of left) {
    if (partial && node === last) continue;
    issues.push(
      issue(
        context,
        "content-unexpected",
        { path: [], words: "", node },
        `${describeNode(node)} fits no fragment. Remove it.`,
      ),
    );
  }
}

function brand(nodes: Node[]): Rest {
  // Not enumerable, so the rest still compares and spreads as a plain list of nodes.
  // SAFETY: `defineProperty` sets the `~rest` key that its return type does not show.
  return Object.defineProperty(nodes, "~rest", { value: true }) as Node[] & { "~rest": true };
}
