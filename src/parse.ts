// `safeParse`: reads a block against its schema. It never throws, and it keeps every value that is
// valid, so a page still renders what it can.
import {
  at,
  describeNode,
  issue,
  kindOf,
  nodePart,
  labelOf,
  nearest,
  oneOf,
  plural,
  quoted,
  separatorName,
  type Context,
  type Place,
} from "./issues.ts";
import {
  byFragment,
  variantOptions,
  view,
  type ActionView,
  type AtomView,
  type BlockSchema,
  type CheckIssue,
  type InferFailed,
  type InferOutput,
  type Shape,
} from "./model.ts";
import { entriesOf, isRecord, UNREADABLE } from "./attrs.ts";
import { besideText, countWords, inlineOf, plainText, soundNodes, tidyInline } from "./nodes.ts";
import { isPromiseLike, isStandardSchema, type StandardSchemaV1 } from "./standard.ts";
import type { Block, Issue, IssueCode, Node, Nodes, Result, RichText } from "./types.ts";

type Emit = (
  code: IssueCode,
  place: Place,
  problem: string,
  fix?: string,
  received?: unknown,
  more?: Pick<Issue, "rule" | "node">,
) => void;

// A fence carries these for the page, not for the component.
const PASS_THROUGH = /^(?:id|class|style|data-.+|aria-.+)$/;

/** What a fragment read. `whole` is false when an item was dropped, so its limits would miscount. */
interface Read {
  readonly value: unknown;
  readonly whole: boolean;
}

export function safeParse<S extends BlockSchema>(
  schema: S,
  block: Block,
  options?: { partial?: boolean },
): Result<InferOutput<S>, InferFailed<S>> {
  const { output, issues, pending } = readBlock(schema, block, options?.partial === true);
  if (issues.length === 0 && pending.length === 0) {
    // SAFETY: `output` holds one valid value per key of the schema, which is what `InferOutput` describes.
    return { success: true, output: output as InferOutput<S>, issues: [], pending: [] };
  }
  // SAFETY: each key that is set holds a valid value of the schema or a nested block kept the same
  // way, and `InferFailed` allows the rest to be absent in both.
  return { success: false, output: output as InferFailed<S>, issues, pending };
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
  const props = entriesOf(source.props);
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
  const emit: Emit = (...parts) => issues.push(issue(context, ...parts));
  const unbound = entriesOf(source.unbound);
  const unsafe = entriesOf(source.unsafe);
  const bound = entriesOf(source.bound);
  const written = Array.isArray(source.written) ? source.written.map(String) : undefined;

  const shape = pickShape(schema, props, children, partial, pending, emit);
  if (shape) {
    readProps(shape, { props, unbound, unsafe, bound, written }, output, partial, pending, emit);
    if (schema.type === "block") {
      readFragments(shape, children, output, partial, pending, context, issues);
    }
    // While a model is still writing, the key a check reads may be a token away.
    // Taken before the first check, so every check runs whatever the others found. What is wrong
    // inside a nested block is refused there, key by key, and not here.
    refused.set(
      output,
      new Set(issues.filter((found) => !deep.has(found)).map(({ path }) => path[0])),
    );
    if (pending.length === 0) runChecks(schema, shape, output, emit);
  }
  return { output, issues, pending };
}

function pickShape(
  schema: BlockSchema,
  props: ReadonlyMap<string, unknown>,
  children: readonly Node[],
  partial: boolean,
  pending: string[],
  emit: Emit,
): Shape | undefined {
  if (!schema.variant) return schema;
  const { key, shapes } = schema.variant;
  if (byFragment(schema.variant)) {
    // The first shape whose fragment finds its node, else the first one without that fragment.
    const fits = (shape: Shape): boolean => {
      const fragment = shape.fragments?.[key];
      return children.some(
        (child) => fragment !== undefined && matches(view(fragment), child, true),
      );
    };
    return shapes.find(fits) ?? shapes.find((shape) => !shape.fragments?.[key]) ?? shapes[0];
  }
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
    value === undefined ? "the prop is missing." : `${quoted(value)} matches no variant.`,
    `Write ${all}.`,
    value,
  );
  return undefined;
}

/** The props of a block as its adapter gave them. */
interface Written {
  readonly props: ReadonlyMap<string, unknown>;
  readonly unbound: ReadonlyMap<string, unknown>;
  readonly unsafe: ReadonlyMap<string, unknown>;
  /** The props written as a binding to a path. */
  readonly bound: ReadonlyMap<string, unknown>;
  /** The attribute names in source order, a bound one with its colon. */
  readonly written: readonly string[] | undefined;
}

/** The `missing` of a pipe: the sentence and the rule of the issue when the value is missing. */
function ownMissing(atom: AtomView): { fix?: string; rule?: string } {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  const own = actions.find((action) => action.type === "missing");
  return {
    ...(typeof own?.fix === "string" ? { fix: own.fix } : {}),
    ...(own?.id === undefined ? {} : { rule: own.id }),
  };
}

function readProps(
  shape: Shape,
  { props, unbound, unsafe, bound, written }: Written,
  output: Record<string, unknown>,
  partial: boolean,
  pending: string[],
  report: Emit,
): void {
  const known = shape.props ?? {};
  // Issues are told in the order the props are written, so each is kept with its prop until the end.
  const found: [key: string, parts: Parameters<Emit>][] = [];
  let current = "";
  const emit: Emit = (...parts) => found.push([current, parts]);
  const missing = (key: string, place: Place, atom?: AtomView): void => {
    if (partial) return void pending.push(key);
    const { fix, rule } = atom ? ownMissing(atom) : {};
    emit("prop-missing", place, "the prop is missing.", fix ?? "Add it to the block.", undefined, {
      rule,
    });
  };

  for (const [key, path] of unbound) {
    current = key;
    // A binding that names nothing would render as its own path, or as nothing at all.
    emit(
      "prop-unbound",
      { path: [key], words: key },
      `\`:${key}\` points at ${String(path)}, which is not in the data.`,
      `Fix the path, or write ${key}="…" with the value.`,
      path,
    );
  }

  for (const [key, value] of unsafe) {
    current = key;
    // Without the adapter's note of how it was written, the value came from a binding.
    const fixed = written?.includes(key) === true && !written.includes(`:${key}`);
    // The adapter left the value out, as a page would, so the prop reads what else was written.
    emit(
      "prop-unsafe",
      { path: [key], words: key },
      `\`${fixed ? "" : ":"}${key}\` ${fixed ? "is" : "gives"} ${quoted(value)}, which Comark leaves out as unsafe.`,
      `${fixed ? "Write" : "Bind"} an http or https URL, or a path.`,
      value,
    );
  }

  for (const [key, prop] of Object.entries(known)) {
    current = key;
    const place: Place = { path: [key], words: key };
    const raw = props.get(key);
    if (unbound.has(key)) continue;
    // Refused and written nowhere else: that issue says it, and the prop is not also missing.
    if (unsafe.has(key) && raw === undefined) continue;
    if (raw === UNREADABLE) {
      emit("prop-invalid", place, "its value cannot be read.", "Write the value in the block.");
      continue;
    }
    if (isStandardSchema(prop)) {
      const result = validated(prop, raw);
      if (result === undefined) {
        emit(
          "prop-invalid",
          place,
          "its validator threw.",
          "Write a value the validator can read.",
        );
      } else if (isPromiseLike(result)) {
        emit(
          "prop-invalid",
          place,
          "its validator is async, and a block is read in one go.",
          "Use a validator that is not async.",
        );
      } else if (result.issues) {
        const [first] = result.issues;
        const reason = first?.message ?? "the validator refused it";
        if (raw === undefined) missing(key, place);
        else {
          const inner = inside(place, raw, first?.path ?? []);
          emit(
            "prop-invalid",
            inner.place,
            inner.value === undefined
              ? sentence(reason)
              : `${kindOf(inner.value) ?? quoted(inner.value)} is not valid: ${sentence(reason)}`,
            undefined,
            inner.value,
          );
        }
      } else if (result.value !== undefined) {
        output[key] = result.value;
      }
      continue;
    }
    const atom = view(prop);
    if (raw === undefined || raw === null) {
      if (!atom.optional) missing(key, place, atom);
      else if (atom.fallback !== undefined) output[key] = atom.fallback;
      continue;
    }
    if (atom.type === "bound" && !bound.has(key)) {
      emit(
        "prop-literal",
        place,
        `${quoted(raw)} is written as a value, and the prop takes a binding.`,
        `Write :${key}="…" with a path into the data, such as frontmatter.${key}.`,
        raw,
      );
      continue;
    }
    const value = readScalar(atom, raw, place, emit, "prop-invalid");
    if (value !== undefined && runPipe(atom, value, place, emit, textOf(raw))) output[key] = value;
  }

  const names = Object.keys(known);
  for (const key of shape.loose === true ? [] : props.keys()) {
    current = key;
    if (Object.hasOwn(known, key) || PASS_THROUGH.test(key)) continue;
    const near = nearest(key, names);
    emit(
      "prop-unknown",
      { path: [key], words: key },
      names.length === 0 ? "the block takes no props." : "the block has no such prop.",
      names.length === 0
        ? "Remove it."
        : near === undefined
          ? `Remove it, or use one of ${names.join(", ")}.`
          : `Did you mean \`${near}\`?`,
    );
  }

  // A prop that is not written, which can only be missing, comes after the written ones.
  const order = written?.map((name) => name.replace(/^:/, "")) ?? [
    ...props.keys(),
    ...unbound.keys(),
    ...unsafe.keys(),
  ];
  const rank = (key: string): number => {
    const index = order.indexOf(key);
    return index < 0 ? order.length : index;
  };
  // `sort` is stable, so the issues of one prop, and the missing props, keep the order they were found in.
  for (const [, parts] of found.sort(([a], [b]) => rank(a) - rank(b))) report(...parts);
}

/** The text a value was read from, for a check that needs to tell `+5` from `5`. */
function textOf(raw: unknown): string | undefined {
  return typeof raw === "string" ? raw : undefined;
}

function validated(
  prop: StandardSchemaV1,
  raw: unknown,
): ReturnType<StandardSchemaV1["~standard"]["validate"]> | undefined {
  try {
    return prop["~standard"].validate(raw);
  } catch {
    // Another library's validator met a value it cannot read, such as a revoked proxy.
    return undefined;
  }
}

/** Where a validator's issue is under its prop, as `links item 2, to`, and the value it found there. */
function inside(
  prop: Place,
  raw: unknown,
  path: readonly (PropertyKey | { readonly key: PropertyKey })[],
): { place: Place; value: unknown } {
  let place = prop;
  let value = raw;
  for (const segment of path) {
    const key = typeof segment === "object" ? segment.key : segment;
    if (Array.isArray(value) && typeof key === "number") {
      place = at(place, key, `${place.words} item ${key + 1}`);
      value = value[key];
    } else {
      // A validator names a key of a `Map` or a symbol too: both read as the text of the key.
      place = at(place, String(key), `${place.words}, ${String(key)}`);
      value = entriesOf(value).get(String(key));
    }
  }
  return { place, value };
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
  // A rich text prop: the nodes an adapter parsed, or the string as one text node.
  if (atom.type === "richText" && typeof raw === "string")
    return raw === "" ? [] : [{ type: "text", value: raw }];
  if (atom.type === "richText" && Array.isArray(raw) && soundNodes(raw).length === raw.length)
    return soundNodes(raw);
  if (atom.type === "string" || atom.type === "richText") {
    if (typeof raw === "string") return raw;
    if (raw === true) emit(code, place, "it has no value.", "Write one after it.");
    else if (kindOf(raw))
      emit(code, place, `it is ${kindOf(raw)}, not text.`, "Write one line of text.", raw);
    else emit(code, place, `${quoted(raw)} is not text.`, "Put it in quotes.", raw);
    return undefined;
  }
  if (atom.type === "flag" && atom.of) {
    if (raw === true || raw === "true") return true;
    // Written off, as in `log="false"`, the flag is off.
    if (raw === false || raw === "false") return false;
    return readInner(view(atom.of), raw, place, emit, code);
  }
  // Whether it was written as a binding is the block's to say; the value it gave is read here.
  if (atom.type === "bound")
    return atom.of ? readInner(view(atom.of), raw, place, emit, code) : raw;
  if (atom.type === "number") {
    const value =
      typeof raw === "number"
        ? raw
        : typeof raw === "string" && DECIMAL.test(raw)
          ? Number(raw)
          : NaN;
    if (Number.isFinite(value)) return value;
    emit(code, place, `${quoted(raw)} is not a number.`, "Write a number such as 8.", raw);
    return undefined;
  }
  if (atom.type === "boolean") {
    if (raw === true || raw === "true") return true;
    if (raw === false || raw === "false") return false;
    emit(code, place, `${quoted(raw)} is neither true nor false.`, "Write true or false.", raw);
    return undefined;
  }
  const options = atom.options ?? [];
  if (options.some((option) => option === raw)) return raw;
  const near = nearest(raw, options);
  emit(
    code,
    place,
    `${quoted(raw)} is not an option.`,
    near === undefined ? `Write ${oneOf(options)}.` : `Did you mean ${quoted(near)}?`,
    raw,
  );
  return undefined;
}

function readInner(
  inner: AtomView,
  raw: unknown,
  place: Place,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
): unknown {
  const value = readScalar(inner, raw, place, emit, code);
  return value !== undefined && runPipe(inner, value, place, emit, textOf(raw)) ? value : undefined;
}

// What a person writes for a number: digits, with a sign or a fraction. `Number()` would also read
// `0x10`, `1e3` and `Infinity`, which a check after it could not tell from what was meant.
const DECIMAL = /^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/;

function readPart(atom: AtomView, nodes: readonly Node[], place: Place, emit: Emit): unknown {
  let value: unknown;
  let raw: string | undefined;
  if (atom.type === "text") value = plainText(nodes).trim();
  else if (atom.type === "richText") value = tidyInline(nodes);
  else if (atom.type === "entry") value = readEntry(atom, nodes, place, emit);
  else {
    raw = plainText(nodes).trim();
    value = readScalar(atom, raw, place, emit, "fragment-invalid");
  }
  return value !== undefined && runPipe(atom, value, place, emit, raw) ? value : undefined;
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
      `${quoted(text)} has ${found === 0 ? `no ${name}` : `${plural(found, name)} and needs ${needed - 1}`}.`,
      `Write it as ${quoted(fix)}.`,
      text,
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

function runPipe(atom: AtomView, value: unknown, place: Place, emit: Emit, raw?: string): boolean {
  let passed = true;
  const actions: readonly ActionView[] = atom.pipe ?? [];
  for (const action of actions) {
    if (!act(atom, action, value, place, emit, raw)) passed = false;
  }
  return passed;
}

/** One action on one value. False when it raised an issue. */
function act(
  owner: AtomView | BlockSchema,
  action: ActionView,
  value: unknown,
  place: Place,
  emit: Emit,
  raw?: string,
): boolean {
  let problems: Problem[];
  try {
    problems = check(action, value, raw);
  } catch (error) {
    // Reading a key with an issue ends the check, its fix and its path alike: that key is reported.
    if (error === UNREAD) return true;
    // `safeParse` never throws, so an error of the check's own is an issue that names the check.
    emit(
      "check",
      place,
      `${action.id === undefined ? "a check" : `the check \`${action.id}\``} threw ${quoted(error instanceof Error ? error.message : error)}.`,
      "Fix the check in the schema: it returns what it finds and does not throw.",
      undefined,
      { rule: action.id },
    );
    return false;
  }
  for (const [code, problem, fix, received, path, rule] of problems) {
    const where: Place = path
      ? { ...place, path: [...place.path, ...path], words: below(owner, place.words, path) }
      : place;
    emit(code, where, problem, fix, received, { rule: rule ?? action.id });
  }
  return problems.length === 0;
}

// What the output of a block throws when a check reads a key that did not parse.
const UNREAD = new Error("A block check read a key that has an issue.");
// The keys of each output that have an issue, and the issues that came from inside a nested block.
const refused = new WeakMap<object, ReadonlySet<unknown>>();
const deep = new WeakSet<Issue>();

/** The value a check reads: a key that has an issue throws, in the block and in each nested one. */
function guard(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const failed = refused.get(value);
  const nested = Array.isArray(value) && value.some((item) => isRecord(item) && refused.has(item));
  if (!failed && !nested) return value;
  return new Proxy(value, {
    get(target, key, receiver): unknown {
      if (typeof key === "string" && failed?.has(key)) throw UNREAD;
      return guard(Reflect.get(target, key, receiver));
    },
  });
}

/**
 * The checks of a whole block. Each one runs unless it reads a prop or a fragment that has an
 * issue: that key is already reported, and a check of the other keys still has something to say.
 */
function runChecks(
  schema: BlockSchema,
  shape: Shape,
  output: Record<string, unknown>,
  emit: Emit,
): void {
  // The checks of the shape a variant read, then the block's. A path is told by that shape's fragments.
  const own: readonly ActionView[] = shape === schema ? [] : (shape.pipe ?? []);
  const actions: readonly ActionView[] = [...own, ...(schema.pipe ?? [])];
  const owner: BlockSchema = { ...schema, fragments: shape.fragments ?? {} };
  for (const action of actions) act(owner, action, guard(output), { path: [], words: "" }, emit);
}

/**
 * A path under a place in the words the readers use for it: `stats item 2`, `data row 3, before`,
 * `route 2, label`. On a block the first key names the fragment that says what a number counts.
 */
function below(
  owner: AtomView | BlockSchema,
  start: string,
  path: readonly (string | number)[],
): string {
  const [first] = path;
  let atom: AtomView | undefined;
  if (!("fragments" in owner)) atom = owner;
  else if (typeof first === "string" && Object.hasOwn(owner.fragments, first)) {
    const named = owner.fragments[first];
    atom = named && view(named);
  }
  let words = start;
  for (const key of path) {
    if (typeof key === "string") words = words === "" ? key : `${words}, ${key}`;
    else if (atom?.type === "array") words = `${atom.schema?.name ?? ""} ${key + 1}`;
    else {
      const unit = atom?.type === "list" ? "item " : atom?.type === "table" ? "row " : "";
      words = `${words} ${unit}${key + 1}`.trim();
    }
    // Only the first number counts items, rows or nested blocks; what is under it has no name here.
    if (typeof key === "number") atom = undefined;
  }
  return words;
}

/** The fix an action carries: a sentence, or one built from the value that failed. */
function fixOf(action: ActionView, value: unknown): string {
  // SAFETY: `regex` and `check` type a fix function for the value of their atom.
  return typeof action.fix === "function" ? action.fix(value as never) : (action.fix ?? "");
}

type Problem = [
  code: IssueCode,
  problem: string,
  fix?: string,
  received?: unknown,
  path?: readonly (string | number)[],
  rule?: string,
];

function check(action: ActionView, value: unknown, raw: string | undefined): Problem[] {
  if (action.type !== "check") {
    const problem = limitOf(action, value);
    return problem ? [problem] : [];
  }
  // SAFETY: `pipe` types the check, the fix and the path of a `check` for the value of its atom.
  const result = action.check?.(value as never, raw === undefined ? {} : { raw });
  const found = result === false ? [{}] : Array.isArray(result) ? result : [];
  if (found.length === 0) return [];
  // SAFETY: as above, `pipe` types the path function for the value of its atom.
  const path = typeof action.path === "function" ? action.path(value as never) : action.path;
  return found.map((one: CheckIssue): Problem => [
    "check",
    "",
    one.fix ?? fixOf(action, value),
    // What a check on a prop or on text was given is what was refused. A list or a whole output
    // is no value anyone wrote, so its check names one itself.
    one.received ?? (typeof value === "object" ? undefined : value),
    one.path ?? path,
    one.id,
  ]);
}

function limitOf(action: ActionView, value: unknown): Problem | undefined {
  const limit = action.value ?? 0;
  if (action.type === "minLength" || action.type === "maxLength") {
    // `pipe` types these two for a string or a list, and nothing else has a length to check.
    if (typeof value !== "string" && !Array.isArray(value)) return undefined;
    const size = value.length;
    const has = `it has ${plural(size, typeof value === "string" ? "character" : "item")}`;
    if (action.type === "minLength" && size < limit) {
      return ["too-short", `${has} and needs at least ${limit}.`, `Add ${limit - size} more.`];
    }
    if (action.type === "maxLength" && size > limit) {
      return ["too-long", `${has} and the limit is ${limit}.`, `Remove ${size - limit}.`];
    }
    return undefined;
  }
  if (action.type === "maxWords") {
    const words = countWords(typeof value === "string" ? value : plainText(soundNodes(value)));
    return words > limit
      ? [
          "too-many-words",
          `it has ${plural(words, "word")} and the limit is ${limit}.`,
          `Cut ${words - limit}.`,
        ]
      : undefined;
  }
  if (action.type === "regex") {
    // `search` ignores a regex's `lastIndex`, so one with the `g` flag gives the same answer twice.
    return action.regex && String(value).search(action.regex) < 0
      ? ["regex", `${quoted(value)} does not match.`, fixOf(action, value), value]
      : undefined;
  }
  if (action.type === "url") {
    return isSafeUrl(String(value))
      ? undefined
      : [
          "url",
          `${quoted(value)} is not a link a page can use.`,
          "Write an http, https or mailto URL, or a path.",
          value,
        ];
  }
  if (typeof value !== "number") return undefined;
  if (action.type === "integer" && !Number.isInteger(value)) {
    return [
      "not-integer",
      `${value} is not a whole number.`,
      "Write it without a fraction.",
      value,
    ];
  }
  if (action.type === "minValue" && value < limit) {
    return ["too-small", `${value} is below ${limit}.`, `Write ${limit} or more.`, value];
  }
  if (action.type === "maxValue" && value > limit) {
    return ["too-large", `${value} is above ${limit}.`, `Write ${limit} or less.`, value];
  }
  return undefined;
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

/** Whether a node may stay in rich text that takes only the named blocks. */
function fits(node: Node, allowed: readonly string[]): boolean {
  return node.type !== "block" || allowed.some((name) => name === node.attrs?.name);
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
  if (atom.type === "block" || atom.type === "array") {
    return node.type === "block" && node.attrs?.name === atom.schema?.name;
  }
  return node.type === atom.type;
}

function readFragment(atom: AtomView, node: Node, place: Place, emit: Emit): Read | undefined {
  if (!matches(atom, node, true)) {
    emit("fragment-invalid", place, ...wrongOption(atom, node));
    return undefined;
  }
  const part = atom.part && view(atom.part);
  if (part && atom.type !== "list") {
    const value = readPart(part, inlineOf(node), place, emit);
    return value === undefined ? undefined : { value, whole: true };
  }
  if (part) {
    const items = (node.children ?? []).filter((child) => child.type === "item");
    const values = items.map((item, index) => {
      const inner = at(place, index, `${place.words} item ${index + 1}`, item);
      // An item is read as its one paragraph, so what follows it would be lost without a word.
      for (const extra of besideText(item)) {
        emit(
          "content-unexpected",
          { ...inner, line: extra.line ?? inner.line },
          `${describeNode(extra)} is inside the item, which takes one paragraph.`,
          "Move it out of the list.",
          undefined,
          { node: nodePart(extra) },
        );
      }
      return readPart(part, inlineOf(item), inner, emit);
    });
    const kept = values.filter((value) => value !== undefined);
    return { value: kept, whole: kept.length === values.length };
  }
  if (atom.type === "table") return readTable(atom, node, place, emit);
  if (atom.type === "code") {
    const { lang, meta } = node.attrs ?? {};
    const info = typeof meta === "string" ? meta : "";
    // The info string names the file as `[src/a.ts]` and the lines to highlight as `{1,3-4}`.
    // `[[1, 4, "x"]]` marks steps in React's docs and names no file.
    const filename =
      /\[([^[\]]+)\]/.exec(info.replace(/\[\[.*\]\]/, ""))?.[1] ??
      /(?:^|\s)(?:title|filename)=(["'])(.*?)\1/.exec(info)?.[2];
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

function wrongOption(
  atom: AtomView,
  node: Node,
): [problem: string, fix: string, received?: unknown] {
  if (atom.type === "heading") {
    return [
      `the heading is level ${String(node.attrs?.depth)}.`,
      `Write it with ${"#".repeat(atom.depth ?? 0)}.`,
    ];
  }
  if (atom.type === "list") {
    return atom.ordered
      ? ["the list has bullets.", "Number its items, as in 1. and 2."]
      : ["the list is numbered.", "Start each item with a dash."];
  }
  const lang = node.attrs?.lang;
  return [
    `the code block ${typeof lang === "string" ? `is ${quoted(lang)}` : "names no language"}.`,
    `Open it with \`\`\`${atom.lang?.[0] ?? ""}.`,
    lang,
  ];
}

/** What a missing fragment is, as the words of a fix: `a bullet list`, `a \`\`\`ts code block`. */
function wanted(atom: AtomView): string {
  switch (atom.type) {
    case "heading":
      return atom.depth === undefined ? "a heading" : `a level ${atom.depth} heading`;
    case "list":
      return atom.ordered === undefined
        ? "a list"
        : `a ${atom.ordered ? "numbered" : "bullet"} list`;
    case "table": {
      const columns = Object.keys(atom.columns ?? {});
      return columns.length === 0 ? "a table" : `a table with the columns ${columns.join(", ")}`;
    }
    case "code":
      return atom.lang ? `a \`\`\`${atom.lang[0] ?? ""} code block` : "a code block";
    case "block":
      return `a nested ${atom.schema?.name ?? ""} block`;
    case "image":
      return "an image";
    default:
      return `a ${atom.type}`;
  }
}

function kindName(atom: AtomView): string {
  if (atom.type === "code") return "code block";
  return atom.type === "block" ? `${atom.schema?.name ?? ""} block` : atom.type;
}

/** One nested block per node, read by its own schema. Its issues are told from the parent. */
function readNested(
  atom: AtomView,
  nodes: readonly Node[],
  place: Place,
  partial: boolean,
  emit: Emit,
): Read & { pending: boolean } {
  const schema = atom.schema;
  const kept: unknown[] = [];
  let pending = false;
  for (const [index, node] of nodes.entries()) {
    if (!schema) continue;
    const many = atom.type === "array";
    const inner = readBlock(
      schema,
      { name: schema.name, ...node.attrs, children: node.children ?? [], line: node.line },
      partial,
    );
    const name = many ? `${schema.name} ${index + 1}` : schema.name;
    for (const found of inner.issues) {
      emit(
        found.code,
        {
          path: [...place.path, ...(many ? [index] : []), ...found.path],
          words: found.where === "" ? name : `${name}, ${found.where}`,
          node,
          line: found.line,
        },
        found.problem,
        found.fix,
        found.received,
        found,
      );
    }
    pending ||= inner.pending.length > 0;
    // What is valid in a nested block stays, as in any block: its issues say what is not.
    kept.push(inner.output);
  }
  return { value: atom.type === "array" ? kept : kept[0], whole: true, pending };
}

function readTable(atom: AtomView, node: Node, place: Place, emit: Emit): Read | undefined {
  const rows = (node.children ?? []).filter((child) => child.type === "row");
  const cells = (row: Node | undefined): Node[] =>
    (row?.children ?? []).filter((child) => child.type === "cell");
  const written = cells(rows[0]).map((cell) => plainText(inlineOf(cell)).trim());
  const headers = written.map((header) => header.toLowerCase());
  const columns = Object.entries(atom.columns ?? {}).map(
    ([key, part]) => [key, view(part), headers.indexOf(key.toLowerCase())] as const,
  );

  const absent = columns.filter(([, part, index]) => index < 0 && !part.optional);
  for (const [key] of absent) {
    emit(
      "fragment-invalid",
      at(place, key, `${place.words}, column ${key}`),
      `the table has no ${quoted(key)} column.`,
      "Add a column with that header.",
    );
  }
  if (absent.length > 0) return undefined;

  // The columns no key names. A row keeps them by header, so each needs one of its own.
  const free = atom.rest ? view(atom.rest) : undefined;
  const named = new Set(columns.map(([, , index]) => index));
  const others = free ? written.map((_, index) => index).filter((index) => !named.has(index)) : [];
  let sound = true;
  for (const index of others) {
    const header = written[index] ?? "";
    const where = at(
      at(place, "headers", place.words),
      index,
      `${place.words}, column ${index + 1}`,
      rows[0],
    );
    if (header === "") {
      emit("fragment-invalid", where, "the column has no header.", "Name it in the first row.");
    } else if (written.indexOf(header) !== index) {
      emit(
        "fragment-invalid",
        where,
        `the table has two columns named ${quoted(header)}.`,
        "Give each column its own header.",
        header,
      );
    } else continue;
    sound = false;
  }
  if (!sound) return undefined;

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
    const rest: Record<string, unknown> = {};
    for (const index of free ? others : []) {
      const header = written[index] ?? "";
      const cell = cells(row)[index];
      const inline = cell ? inlineOf(cell) : [];
      // An empty cell of a free column is a value left out, as in a chart with a gap.
      if (!free || plainText(inline).trim() === "") continue;
      const value = readPart(
        free,
        inline,
        at(rowPlace, header, `${rowPlace.words}, ${header}`),
        emit,
      );
      if (value === undefined) valid = false;
      else rest[header] = value;
    }
    if (free) out.rest = rest;
    if (valid) kept.push(out);
  }
  const whole = kept.length === body.length;
  return free ? { value: { headers: written, rows: kept }, whole } : { value: kept, whole };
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
  const nested = new Map<string, Node[]>();
  const taken = new Set<Node>();
  for (const exact of [true, false]) {
    for (const [name, atom] of fragments) {
      if (atom.type === "array") {
        // Every nested block of the name, so the limits of its `pipe` count them all.
        const all = children.filter((child) => !taken.has(child) && matches(atom, child, true));
        if (exact) nested.set(name, all);
        for (const node of all) taken.add(node);
        continue;
      }
      if (atom.type === "richText" || claimed.has(name) || (!exact && atom.optional)) continue;
      const node = children.find((child) => !taken.has(child) && matches(atom, child, exact));
      if (!node) continue;
      claimed.set(name, node);
      taken.add(node);
    }
  }

  const last = children.at(-1);
  const left = children.filter((child) => !taken.has(child));
  // Rich text that names its blocks keeps only those: any other block is reported and left out.
  const allowed = fragments.find(([, atom]) => atom.type === "richText")?.[1].blocks;
  const unknown = allowed ? left.filter((node) => !fits(node, allowed)) : [];
  const kept = unknown.length === 0 ? left : left.filter((node) => !unknown.includes(node));
  claims.set(
    output,
    new Map(
      fragments.map(([name, atom]) => {
        const one = claimed.get(name);
        return [name, atom.type === "richText" ? kept : (nested.get(name) ?? (one ? [one] : []))];
      }),
    ),
  );
  for (const [index, [name, atom]] of fragments.entries()) {
    const blocks = nested.get(name) ?? [];
    const node = atom.type === "array" ? blocks.at(-1) : claimed.get(name);
    const place: Place = { path: [name], words: name, node };
    const found: Issue[] = [];
    const emit: Emit = (...parts) => found.push(issue(context, ...parts));

    let read: Read | undefined;
    if (atom.type === "richText") {
      const names = [
        ...fragments.flatMap(([, other]) => (other.schema ? [other.schema.name] : [])),
        ...(allowed ?? []),
      ];
      for (const one of unknown) {
        const written = one.attrs?.name;
        const near = nearest(written, names);
        emit(
          "block-unknown",
          { ...place, node: one },
          `${describeNode(one)} is not one this block takes.`,
          near !== undefined
            ? `Did you mean \`${near}\`?`
            : names.length === 0
              ? "Remove it: this block takes no nested block."
              : `Remove it, or use ${names.length === 1 ? `the ${names[0] ?? ""} block` : `one of the blocks ${names.join(", ")}`}.`,
          written,
          { node: nodePart(one) },
        );
      }
      read = { value: brand(kept), whole: true };
    } else if (atom.type === "array" || (atom.type === "block" && node)) {
      const inner = readNested(
        atom,
        node && atom.type === "block" ? [node] : blocks,
        place,
        partial,
        (...parts) => {
          emit(...parts);
          const last = found.at(-1);
          if (last) deep.add(last);
        },
      );
      if (inner.pending && !pending.includes(name)) pending.push(name);
      read = inner;
    } else if (node) {
      read = readFragment(atom, node, place, emit);
    } else {
      if (atom.optional) {
        if (atom.fallback !== undefined) output[name] = atom.fallback;
      } else if (partial) {
        pending.push(name);
      } else {
        // The fix says where it goes: beside the nearest fragment of the schema that is there.
        const there = ([other]: readonly [string, AtomView]): boolean => claimed.has(other);
        const before = fragments.slice(0, index).findLast(there);
        const after = fragments.slice(index + 1).find(there);
        const beside = before ?? after;
        const where = beside ? ` ${before ? "after" : "before"} the ${kindName(beside[1])}` : "";
        // Beside one of its own kind, as the second code block of a diff, it is one more of them.
        const what =
          beside && kindName(beside[1]) === kindName(atom)
            ? wanted(atom).replace(/^an? /, "another ")
            : wanted(atom);
        const { fix, rule } = ownMissing(atom);
        issues.push(
          issue(
            context,
            "fragment-missing",
            place,
            `the ${kindName(atom)} is missing.`,
            fix ?? `Add ${what}${where}.`,
            undefined,
            { rule },
          ),
        );
      }
      continue;
    }

    const inside = atom.type === "block" || atom.type === "array";
    const passed =
      read?.whole === true && runPipe(atom, inside ? guard(read.value) : read.value, place, emit);
    // While a model is still writing, the last node is unfinished: its problems may be gone a token later.
    const held =
      partial && found.length > 0 && (atom.type === "richText" ? left.at(-1) : node) === last;
    if (held) pending.push(name);
    else issues.push(...found);
    // A nested block that did not read leaves no value, and a key set to `undefined` is not a valid one.
    if (read && read.value !== undefined && (passed || held || !read.whole)) {
      output[name] = read.value;
    }
  }

  if (fragments.some(([, atom]) => atom.type === "richText")) return;
  for (const node of left) {
    if (partial && node === last) continue;
    issues.push(
      issue(
        context,
        "content-unexpected",
        { path: [], words: "", node },
        `${describeNode(node)} fits no fragment.`,
        "Remove it.",
        undefined,
        { node: nodePart(node) },
      ),
    );
  }
}

// The nodes each fragment of an output claimed. Beside the output, which stays the plain data `write` takes.
const claims = new WeakMap<object, ReadonlyMap<string, readonly Node[]>>();

type KeyOf<O> = O extends unknown ? keyof O & string : never;

/**
 * The top-level nodes a fragment of `output` claimed, in document order: one for most fragments,
 * every nested block for `array`, what is left for `richText`. A prop, or a fragment with no node, is
 * `[]`. The output must be the object `safeParse` returned, or a nested block's inside it.
 */
export function nodesOf<O extends object>(output: O, key: KeyOf<O>): Nodes {
  return claims.get(output)?.get(key) ?? [];
}

function brand(nodes: Node[]): RichText {
  // Not enumerable, so the rich text still compares and spreads as a plain list of nodes.
  // SAFETY: `defineProperty` sets the `~richText` key that its return type does not show.
  return Object.defineProperty(nodes, "~richText", { value: true }) as Node[] & {
    "~richText": true;
  };
}
