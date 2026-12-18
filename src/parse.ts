// `safeParse`: reads a block against its schema. It never throws, and it keeps every value that is
// valid, so a page still renders what it can.
import {
  at,
  describeNode,
  issue,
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
import { countWords, inlineOf, plainText, soundNodes, tidyInline } from "./nodes.ts";
import { isPromiseLike, isStandardSchema, type StandardSchemaV1 } from "./standard.ts";
import type { Block, Issue, IssueCode, Node, Nodes, Rest, Result } from "./types.ts";

type PlaceInput = Place | (() => Place);

function resolvePlace(place: PlaceInput): Place {
  return typeof place === "function" ? place() : place;
}

type Emit = (
  code: IssueCode,
  place: PlaceInput,
  problem: string,
  fix?: string,
  received?: unknown,
  more?: Pick<Issue, "rule" | "node">,
) => void;

// A fence carries these for the page, not for the component.
const PASS_THROUGH = /^(?:id|class|style|data-.+|aria-.+)$/;
const ENDS_SENTENCE = /[.!?]$/;
const HAS_SPACE = /\s/;
const URL_SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const EMPTY_ISSUES: Issue[] = [];
const EMPTY_PENDING: string[] = [];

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
  const source = isRecord(input) ? input : undefined;
  const props = entriesOf(source?.props);
  const children = schema.type === "block" ? soundNodes(source?.children) : [];

  let cachedContext: Context | undefined;
  const getContext = (): Context => {
    if (cachedContext) return cachedContext;
    const nodes = schema.type === "block" ? children : soundNodes(source?.children);
    cachedContext = {
      name: schema.name,
      label: labelOf(nodes, props.get("title")),
      file: typeof source?.file === "string" ? source.file : undefined,
      line: typeof source?.line === "number" ? source.line : undefined,
    };
    return cachedContext;
  };

  let issues: Issue[] | undefined;
  let pending: string[] | undefined;
  const output: Record<string, unknown> = {};
  const emit: Emit = (code, place, problem, fix, received, more) => {
    issues ??= [];
    issues.push(issue(getContext(), code, resolvePlace(place), problem, fix, received, more));
  };
  const addPending = (key: string): void => {
    pending ??= [];
    pending.push(key);
  };
  const unbound = entriesOf(source?.unbound);
  const unsafe = entriesOf(source?.unsafe);
  const bound = entriesOf(source?.bound);
  const written = Array.isArray(source?.written) ? source.written.map(String) : undefined;

  const shape = pickShape(schema, props, children, partial, addPending, emit);
  if (shape) {
    readProps(shape, { props, unbound, unsafe, bound, written }, output, partial, addPending, emit);
    if (schema.type === "block") {
      readFragments(
        shape,
        children,
        output,
        partial,
        () => (pending ??= []),
        getContext,
        () => (issues ??= []),
      );
    }
    // While a model is still writing, the key a check reads may be a token away.
    // Taken before the first check, so every check runs whatever the others found. What is wrong
    // inside a nested block is refused there, key by key, and not here.
    if (issues && issues.length > 0) {
      let ownRefused: Set<unknown> | undefined;
      let hasDeep = false;
      for (const found of issues) {
        if (deep.has(found)) {
          hasDeep = true;
        } else {
          ownRefused ??= new Set();
          ownRefused.add(found.path[0]);
        }
      }
      if (ownRefused) refused.set(output, ownRefused);
      if (hasDeep) nestedRefused.add(output);
    }
    if (!pending || pending.length === 0) runChecks(schema, shape, output, emit);
  }
  return { output, issues: issues ?? EMPTY_ISSUES, pending: pending ?? EMPTY_PENDING };
}

function pickShape(
  schema: BlockSchema,
  props: ReadonlyMap<string, unknown>,
  children: readonly Node[],
  partial: boolean,
  addPending: (key: string) => void,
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
    addPending(key);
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

/** The `required` of a pipe: the sentence and the rule of the issue when the value is missing. */
function ownMissing(atom: AtomView): { fix?: string; rule?: string } {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  const own = actions.find((action) => action.type === "required");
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
  addPending: (key: string) => void,
  report: Emit,
): void {
  const known = shape.props;
  // Issues are told in the order the props are written, so each is kept with its prop until the end.
  let found: [key: string, parts: Parameters<Emit>][] | undefined;
  let current = "";
  const propPlace = (): Place => ({ path: [current], words: current });
  const emit: Emit = (code, place, problem, fix, received, more) => {
    found ??= [];
    found.push([current, [code, resolvePlace(place), problem, fix, received, more]]);
  };
  const missing = (key: string, atom?: AtomView): void => {
    if (partial) return addPending(key);
    const { fix, rule } = atom ? ownMissing(atom) : {};
    emit(
      "prop-missing",
      propPlace,
      "the prop is missing.",
      fix ?? "Add it to the block.",
      undefined,
      {
        rule,
      },
    );
  };

  if (unbound.size > 0) {
    for (const [key, path] of unbound) {
      current = key;
      // A binding that names nothing would render as its own path, or as nothing at all.
      emit(
        "prop-unbound",
        propPlace,
        `\`:${key}\` points at ${String(path)}, which is not in the data.`,
        `Fix the path, or write ${key}="…" with the value.`,
        path,
      );
    }
  }

  if (unsafe.size > 0) {
    for (const [key, value] of unsafe) {
      current = key;
      // Without the adapter's note of how it was written, the value came from a binding.
      const fixed = written?.includes(key) === true && !written.includes(`:${key}`);
      // The adapter left the value out, as a page would, so the prop reads what else was written.
      emit(
        "prop-unsafe",
        propPlace,
        `\`${fixed ? "" : ":"}${key}\` ${fixed ? "is" : "gives"} ${quoted(value)}, which Comark leaves out as unsafe.`,
        `${fixed ? "Write" : "Bind"} an http or https URL, or a path.`,
        value,
      );
    }
  }

  if (known) {
    for (const key in known) {
      if (!Object.hasOwn(known, key)) continue;
      const prop = known[key];
      if (!prop) continue;
      current = key;
      const raw = props.get(key);
      if (unbound.size > 0 && unbound.has(key)) continue;
      // Refused and written nowhere else: that issue says it, and the prop is not also missing.
      if (unsafe.size > 0 && unsafe.has(key) && raw === undefined) continue;
      if (raw === UNREADABLE) {
        emit(
          "prop-invalid",
          propPlace,
          "its value cannot be read.",
          "Write the value in the block.",
        );
        continue;
      }
      if (isStandardSchema(prop)) {
        const result = validated(prop, raw);
        if (result === undefined) {
          emit(
            "prop-invalid",
            propPlace,
            "its validator threw.",
            "Write a value the validator can read.",
          );
        } else if (isPromiseLike(result)) {
          emit(
            "prop-invalid",
            propPlace,
            "its validator is async, and a block is read in one go.",
            "Use a validator that is not async.",
          );
        } else if (result.issues) {
          const reason = result.issues[0]?.message ?? "the validator refused it";
          if (raw === undefined) missing(key);
          else {
            emit(
              "prop-invalid",
              propPlace,
              `${quoted(raw)} is not valid: ${sentence(reason)}`,
              undefined,
              raw,
            );
          }
        } else if (result.value !== undefined) {
          output[key] = result.value;
        }
        continue;
      }
      const atom = view(prop);
      if (raw === undefined || raw === null) {
        if (!atom.optional) missing(key, atom);
        else if (atom.fallback !== undefined) output[key] = atom.fallback;
        continue;
      }
      if (atom.type === "bound" && !bound.has(key)) {
        emit(
          "prop-literal",
          propPlace,
          `${quoted(raw)} is written as a value, and the prop takes a binding.`,
          `Write :${key}="…" with a path into the data, such as frontmatter.${key}.`,
          raw,
        );
        continue;
      }
      const value = readScalar(atom, raw, propPlace, emit, "prop-invalid");
      if (
        value !== undefined &&
        (!atom.pipe || runPipe(atom, value, propPlace, emit, textOf(raw)))
      ) {
        output[key] = value;
      }
    }
  }

  if (props.size > 0) {
    let names: string[] | undefined;
    for (const key of props.keys()) {
      if ((known && Object.hasOwn(known, key)) || PASS_THROUGH.test(key)) continue;
      current = key;
      names ??= known ? Object.keys(known) : [];
      const near = nearest(key, names);
      emit(
        "prop-unknown",
        propPlace,
        names.length === 0 ? "the block takes no props." : "the block has no such prop.",
        names.length === 0
          ? "Remove it."
          : near === undefined
            ? `Remove it, or use one of ${names.join(", ")}.`
            : `Did you mean \`${near}\`?`,
      );
    }
  }

  if (!found || found.length === 0) return;
  if (found.length === 1) {
    const first = found[0];
    if (first) report(...first[1]);
    return;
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

function sentence(text: string): string {
  return ENDS_SENTENCE.test(text) ? text : `${text}.`;
}

function readScalar(
  atom: AtomView,
  raw: unknown,
  place: PlaceInput,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
): unknown {
  if (atom.type === "string") {
    if (typeof raw === "string") return raw;
    if (raw === true) emit(code, place, "it has no value.", "Write one after it.");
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
  for (const option of options) {
    if (option === raw) return raw;
  }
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
  place: PlaceInput,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
): unknown {
  const value = readScalar(inner, raw, place, emit, code);
  return value !== undefined && (!inner.pipe || runPipe(inner, value, place, emit, textOf(raw)))
    ? value
    : undefined;
}

// What a person writes for a number: digits, with a sign or a fraction. `Number()` would also read
// `0x10`, `1e3` and `Infinity`, which a check after it could not tell from what was meant.
const DECIMAL = /^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/;

function readPart(atom: AtomView, nodes: readonly Node[], place: Place, emit: Emit): unknown {
  let value: unknown;
  let raw: string | undefined;
  if (atom.type === "text") value = plainText(nodes).trim();
  else if (atom.type === "inline") value = tidyInline(nodes);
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

function runPipe(
  atom: AtomView,
  value: unknown,
  place: PlaceInput,
  emit: Emit,
  raw?: string,
): boolean {
  const actions: readonly ActionView[] | undefined = atom.pipe;
  if (!actions || actions.length === 0) return true;
  let passed = true;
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
  place: PlaceInput,
  emit: Emit,
  raw?: string,
): boolean {
  if (action.type !== "custom") {
    const problem = limitOf(action, value);
    if (!problem) return true;
    emit(problem[0], place, problem[1], problem[2], problem[3], { rule: problem[5] ?? action.id });
    return false;
  }
  let problems: Problem[] | undefined;
  try {
    problems = checkCustom(action, value, raw);
  } catch (error) {
    // Reading a key with an issue ends the check, its fix and its path alike: that key is reported.
    if (error === UNREAD) return true;
    // `safeParse` never throws, so an error of the check's own is an issue that names the check.
    emit(
      "custom",
      place,
      `${action.id === undefined ? "a check" : `the check \`${action.id}\``} threw ${quoted(error instanceof Error ? error.message : error)}.`,
      "Fix the check in the schema: it returns what it finds and does not throw.",
      undefined,
      { rule: action.id },
    );
    return false;
  }
  if (!problems || problems.length === 0) return true;
  const base = resolvePlace(place);
  for (const [code, problem, fix, received, path, rule] of problems) {
    const where: Place = path
      ? { ...base, path: [...base.path, ...path], words: below(owner, base.words, path) }
      : base;
    emit(code, where, problem, fix, received, { rule: rule ?? action.id });
  }
  return false;
}

// What the output of a block throws when a check reads a key that did not parse.
const UNREAD = new Error("A block check read a key that has an issue.");
// The keys of each output that have an issue, and the issues that came from inside a nested block.
const refused = new WeakMap<object, ReadonlySet<unknown>>();
const nestedRefused = new WeakSet<object>();
const deep = new WeakSet<Issue>();

/** The value a check reads: a key that has an issue throws, in the block and in each nested one. */
function guard(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const failed = refused.get(value);
  const hasNested = nestedRefused.has(value);
  const nested =
    hasNested ||
    (Array.isArray(value) &&
      value.some((item) => isRecord(item) && (refused.has(item) || nestedRefused.has(item))));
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
  const own: readonly ActionView[] | undefined = shape === schema ? undefined : shape.pipe;
  const blockPipe: readonly ActionView[] | undefined = schema.pipe;
  if ((!own || own.length === 0) && (!blockPipe || blockPipe.length === 0)) return;
  // The checks of the shape a variant read, then the block's. A path is told by that shape's fragments.
  const owner: BlockSchema =
    shape === schema ? schema : { ...schema, fragments: shape.fragments ?? {} };
  const guarded = guard(output);
  const rootPlace: Place = { path: [], words: "" };
  if (own) {
    for (const action of own) act(owner, action, guarded, rootPlace, emit);
  }
  if (blockPipe) {
    for (const action of blockPipe) act(owner, action, guarded, rootPlace, emit);
  }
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
    else if (atom?.type === "children") words = `${atom.schema?.name ?? ""} ${key + 1}`;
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
  // SAFETY: `pattern` and `custom` type a fix function for the value of their atom.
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

function checkCustom(
  action: ActionView,
  value: unknown,
  raw: string | undefined,
): Problem[] | undefined {
  // SAFETY: `pipe` types the check, the fix and the path of a `custom` for the value of its atom.
  const result = action.check?.(value as never, raw === undefined ? {} : { raw });
  if (result === true || result === undefined) return undefined;
  const found = result === false ? [{}] : Array.isArray(result) ? result : undefined;
  if (!found || found.length === 0) return undefined;
  // SAFETY: as above, `pipe` types the path function for the value of its atom.
  const path = typeof action.path === "function" ? action.path(value as never) : action.path;
  return found.map((one: CheckIssue): Problem => [
    "custom",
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
    if (action.type === "minLength") {
      if (size >= limit) return undefined;
      const has = `it has ${plural(size, typeof value === "string" ? "character" : "item")}`;
      return ["too-short", `${has} and needs at least ${limit}.`, `Add ${limit - size} more.`];
    }
    if (size <= limit) return undefined;
    const has = `it has ${plural(size, typeof value === "string" ? "character" : "item")}`;
    return ["too-long", `${has} and the limit is ${limit}.`, `Remove ${size - limit}.`];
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
  if (action.type === "pattern") {
    // `search` ignores a regex's `lastIndex`, so one with the `g` flag gives the same answer twice.
    return action.regex && String(value).search(action.regex) < 0
      ? ["pattern", `${quoted(value)} does not match.`, fixOf(action, value), value]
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
  if (value === "" || HAS_SPACE.test(value) || value.startsWith("//")) return false;
  const scheme = URL_SCHEME.exec(value)?.[1];
  if (scheme === undefined) return true;
  const lower = scheme.toLowerCase();
  return lower === "http" || lower === "https" || lower === "mailto";
}

function sole(node: Node, type: Node["type"]): Node | undefined {
  const [first, ...others] = (node.children ?? []).filter(
    (child) => child.type !== "text" || (child.value ?? "").trim() !== "",
  );
  return first?.type === type && others.length === 0 ? first : undefined;
}

/** Whether a node may stay in a rest that takes only the named blocks. */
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
  if (atom.type === "child" || atom.type === "children") {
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
    case "child":
      return `a nested ${atom.schema?.name ?? ""} block`;
    case "image":
      return "an image";
    default:
      return `a ${atom.type}`;
  }
}

function kindName(atom: AtomView): string {
  if (atom.type === "code") return "code block";
  return atom.type === "child" ? `${atom.schema?.name ?? ""} block` : atom.type;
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
    const many = atom.type === "children";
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
  return { value: atom.type === "children" ? kept : kept[0], whole: true, pending };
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
  getPending: () => string[],
  getContext: () => Context,
  getIssues: () => Issue[],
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
      if (atom.type === "children") {
        // Every nested block of the name, so the limits of its `pipe` count them all.
        const all = children.filter((child) => !taken.has(child) && matches(atom, child, true));
        if (exact) nested.set(name, all);
        for (const node of all) taken.add(node);
        continue;
      }
      if (atom.type === "rest" || claimed.has(name) || (!exact && atom.optional)) continue;
      const node = children.find((child) => !taken.has(child) && matches(atom, child, exact));
      if (!node) continue;
      claimed.set(name, node);
      taken.add(node);
    }
  }

  const last = children.at(-1);
  const left = children.filter((child) => !taken.has(child));
  // A rest that names its blocks keeps only those: any other block is reported and left out.
  const allowed = fragments.find(([, atom]) => atom.type === "rest")?.[1].blocks;
  const unknown = allowed ? left.filter((node) => !fits(node, allowed)) : [];
  const kept = unknown.length === 0 ? left : left.filter((node) => !unknown.includes(node));
  claims.set(
    output,
    new Map(
      fragments.map(([name, atom]) => {
        const one = claimed.get(name);
        return [name, atom.type === "rest" ? kept : (nested.get(name) ?? (one ? [one] : []))];
      }),
    ),
  );
  for (const [index, [name, atom]] of fragments.entries()) {
    const blocks = nested.get(name) ?? [];
    const node = atom.type === "children" ? blocks.at(-1) : claimed.get(name);
    const place: Place = { path: [name], words: name, node };
    let found: Issue[] | undefined;
    const emit: Emit = (code, where, problem, fix, received, more) => {
      found ??= [];
      found.push(issue(getContext(), code, resolvePlace(where), problem, fix, received, more));
    };

    let read: Read | undefined;
    if (atom.type === "rest") {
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
    } else if (atom.type === "children" || (atom.type === "child" && node)) {
      const inner = readNested(
        atom,
        node && atom.type === "child" ? [node] : blocks,
        place,
        partial,
        (...parts) => {
          emit(...parts);
          const emitted = found?.at(-1);
          if (emitted) deep.add(emitted);
        },
      );
      if (inner.pending) {
        const pending = getPending();
        if (!pending.includes(name)) pending.push(name);
      }
      read = inner;
    } else if (node) {
      read = readFragment(atom, node, place, emit);
    } else {
      if (atom.optional) {
        if (atom.fallback !== undefined) output[name] = atom.fallback;
      } else if (partial) {
        getPending().push(name);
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
        getIssues().push(
          issue(
            getContext(),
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

    const inside = atom.type === "child" || atom.type === "children";
    const passed =
      read?.whole === true &&
      (!atom.pipe || runPipe(atom, inside ? guard(read.value) : read.value, place, emit));
    // While a model is still writing, the last node is unfinished: its problems may be gone a token later.
    const held =
      partial &&
      found !== undefined &&
      found.length > 0 &&
      (atom.type === "rest" ? left.at(-1) : node) === last;
    if (held) getPending().push(name);
    else if (found && found.length > 0) getIssues().push(...found);
    // A nested block that did not read leaves no value, and a key set to `undefined` is not a valid one.
    if (read && read.value !== undefined && (passed || held || !read.whole)) {
      output[name] = read.value;
    }
  }

  if (fragments.some(([, atom]) => atom.type === "rest")) return;
  for (const node of left) {
    if (partial && node === last) continue;
    getIssues().push(
      issue(
        getContext(),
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
 * every nested block for `children`, what is left for `rest`. A prop, or a fragment with no node, is
 * `[]`. The output must be the object `safeParse` returned, or a nested block's inside it.
 */
export function nodesOf<O extends object>(output: O, key: KeyOf<O>): Nodes {
  return claims.get(output)?.get(key) ?? [];
}

function brand(nodes: Node[]): Rest {
  // Not enumerable, so the rest still compares and spreads as a plain list of nodes.
  // SAFETY: `defineProperty` sets the `~rest` key that its return type does not show.
  return Object.defineProperty(nodes, "~rest", { value: true }) as Node[] & { "~rest": true };
}
