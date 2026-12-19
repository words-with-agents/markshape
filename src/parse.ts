// `safeParse`: reads a block against its schema. It never throws, and it keeps every value that is
// valid, so a page still renders what it can.
import {
  at,
  blockName,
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
  nameOf,
  nestedOf,
  schemaOf,
  sectionDepth,
  shapesOf,
  variantOptions,
  view,
  within,
  type ActionView,
  type AtomView,
  type BlockSchema,
  type CheckIssue,
  type InferFailed,
  type InferOutput,
  type Shape,
} from "./model.ts";
import { entriesOf, isRecord, UNREADABLE } from "./attrs.ts";
import {
  alertOf,
  besideText,
  blockChildren,
  blockOf,
  checkedOf,
  childrenOf,
  codeOf,
  countWords,
  inlineOf,
  isElement,
  lineOf,
  plainText,
  slotOf,
  soundNodes,
  tidyInline,
  typeOf,
} from "./nodes.ts";
import { isPromiseLike, isStandardSchema, type StandardSchemaV1 } from "./standard.ts";
import type {
  Block,
  Element,
  Issue,
  IssueCode,
  Node,
  NodeType,
  Nodes,
  Result,
  RichText,
} from "./types.ts";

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
const ADD_PROP = "Add it to the block.";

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

// The file of the block being read, which a check gets beside `raw`.
let reading: string | undefined;

/** What `safeParse` finds, before it is typed. A block's own `~standard` reads any value with it. */
export function readBlock(
  schema: BlockSchema,
  input: unknown,
  partial: boolean,
  trustedChildren = false,
  tag?: string,
): { output: Record<string, unknown>; issues: Issue[]; pending: string[] } {
  const outer = reading;
  // A nested block has no file of its own: it is in its parent's.
  if (isRecord(input) && typeof input.file === "string") reading = input.file;
  try {
    return within(schema, () => readIn(schema, input, partial, trustedChildren, tag));
  } finally {
    reading = outer;
  }
}

function readIn(
  schema: BlockSchema,
  input: unknown,
  partial: boolean,
  trustedChildren: boolean,
  tag: string | undefined,
): { output: Record<string, unknown>; issues: Issue[]; pending: string[] } {
  // A block can come from an adapter outside this package or from a model's half-written output,
  // so its shape is checked once here and the readers below trust it.
  const source = isRecord(input) ? input : undefined;
  const props = entriesOf(source?.props);
  let children: Node[];
  if (schema.type !== "block") {
    children = [];
  } else if (trustedChildren && Array.isArray(source?.children)) {
    // SAFETY: `readNested` passes `node.children` from a tree already validated by `soundNodes`.
    children = source.children as Node[];
  } else {
    children = soundNodes(source?.children);
  }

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
  // An item of `array([A, B])` says which of the blocks it is.
  const output: Record<string, unknown> = tag === undefined ? {} : { block: tag };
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
    emit("prop-missing", propPlace, "the prop is missing.", fix ?? ADD_PROP, undefined, {
      rule,
    });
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
          const [first] = result.issues;
          const reason = first?.message ?? "the validator refused it";
          if (raw === undefined) missing(key);
          else {
            const inner = inside(propPlace(), raw, first?.path ?? []);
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
        if (atom.optional) {
          if (atom.fallback !== undefined) output[key] = atom.fallback;
        } else if (atom.type !== "array") missing(key, atom);
        // A list that is not written is an empty one, and its limits count it as that.
        else if (!atom.pipe || runPipe(atom, [], propPlace, partial ? () => {} : emit)) {
          output[key] = [];
        } else if (partial) addPending(key);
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

  if (props.size > 0 && shape.loose !== true) {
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
  return ENDS_SENTENCE.test(text) ? text : `${text}.`;
}

function readScalar(
  atom: AtomView,
  raw: unknown,
  place: PlaceInput,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
): unknown {
  // A rich text prop: the nodes an adapter parsed, or the string as one text node.
  if (atom.type === "richText" && typeof raw === "string") return raw === "" ? [] : [raw];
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
  if (atom.type === "array" && atom.item) return readItems(view(atom.item), raw, place, emit, code);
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

/** A list in a prop, each item read by the scalar. An item with an issue leaves the prop out. */
function readItems(
  item: AtomView,
  raw: unknown,
  place: PlaceInput,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
): unknown[] | undefined {
  const base = resolvePlace(place);
  if (!Array.isArray(raw)) {
    const key = String(base.path[0]);
    emit(
      code,
      base,
      raw === true ? "it has no value." : `${kindOf(raw) ?? quoted(raw)} is not a list.`,
      `Write a list: :${key}='["a", "b"]' on a fence, or a YAML list under ${key}.`,
      raw === true ? undefined : raw,
    );
    return undefined;
  }
  const kept: unknown[] = [];
  for (let index = 0; index < raw.length; index++) {
    const where = at(base, index, `${base.words} item ${index + 1}`);
    const value = readInner(item, raw[index], where, emit, code);
    if (value !== undefined) kept.push(value);
  }
  return kept.length === raw.length ? kept : undefined;
}

// What a person writes for a number: digits, with a sign or a fraction. `Number()` would also read
// `0x10`, `1e3` and `Infinity`, which a check after it could not tell from what was meant.
const DECIMAL = /^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/;

function readPart(
  atom: AtomView,
  nodes: readonly Node[],
  place: PlaceInput,
  emit: Emit,
  precomputedText?: string,
): unknown {
  let value: unknown;
  let raw: string | undefined;
  if (atom.type === "text") value = precomputedText ?? plainText(nodes).trim();
  else if (atom.type === "richText") value = tidyInline(nodes);
  else if (atom.type === "entry") value = readEntry(atom, nodes, place, emit);
  else if (atom.type === "image" || atom.type === "link") {
    const inner = sole(nodes, atom.type);
    if (inner) value = figure(atom.type, inner);
    else {
      const written = plainText(nodes).trim();
      emit(
        "fragment-invalid",
        place,
        `${quoted(written)} is not one ${atom.type}.`,
        atom.type === "image"
          ? "Write one image and nothing else, as in ![The ridge](/ridge.jpg)."
          : "Write one link and nothing else, as in [the map](/map.pdf).",
        written,
      );
    }
  } else {
    raw = precomputedText ?? plainText(nodes).trim();
    value = readScalar(atom, raw, place, emit, "fragment-invalid");
  }
  return value !== undefined && (!atom.pipe || runPipe(atom, value, place, emit, raw))
    ? value
    : undefined;
}

function readEntry(atom: AtomView, nodes: readonly Node[], place: PlaceInput, emit: Emit): unknown {
  const shape = atom.shape;
  const parts: [string, AtomView][] = [];
  if (shape) {
    for (const key in shape) {
      if (Object.hasOwn(shape, key)) {
        const part = shape[key];
        if (part) parts.push([key, view(part)]);
      }
    }
  }
  const separator = atom.separator ?? ":";
  // Only text at the top level splits, so a colon inside a link or bold text stays in its piece.
  const pieces: Node[][] = [[]];
  for (const node of nodes) {
    let current = node;
    while (pieces.length < parts.length && typeof current === "string") {
      const index = current.indexOf(separator);
      if (index < 0) break;
      pieces[pieces.length - 1]?.push(current.slice(0, index));
      pieces.push([]);
      current = current.slice(index + separator.length);
    }
    pieces[pieces.length - 1]?.push(current);
  }

  let needed = 0;
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!parts[i]?.[1].optional) {
      needed = i + 1;
      break;
    }
  }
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
  let curKey = "";
  let resolvedBase: Place | undefined;
  const partPlace = (): Place => {
    resolvedBase ??= resolvePlace(place);
    return at(resolvedBase, curKey, `${resolvedBase.words}, ${curKey}`);
  };
  for (let index = 0; index < parts.length; index++) {
    const entry = parts[index];
    if (!entry) continue;
    const [key, part] = entry;
    const piece = pieces[index];
    if (!piece) {
      if (part.fallback !== undefined) out[key] = part.fallback;
      continue;
    }
    curKey = key;
    const value = readPart(part, piece, partPlace, emit);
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
  if (action.type !== "check") {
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
      "check",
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
  if (own) {
    for (const action of own) act(owner, action, guarded, ROOT, emit);
  }
  if (blockPipe) {
    for (const action of blockPipe) act(owner, action, guarded, ROOT, emit);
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
    else if (atom && nameOf(atom) !== "") words = `${nameOf(atom)} ${key + 1}`;
    else {
      const counted = atom?.type === "list" || atom?.type === "array";
      const unit = counted ? "item " : atom?.type === "table" ? "row " : "";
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

function checkCustom(
  action: ActionView,
  value: unknown,
  raw: string | undefined,
): Problem[] | undefined {
  // SAFETY: `pipe` types the check, the fix and the path of a `check` for the value of its atom.
  const result = action.check?.(value as never, {
    ...(raw !== undefined && { raw }),
    ...(reading !== undefined && { file: reading }),
  });
  if (result === true || result === undefined) return undefined;
  const found = result === false ? [{}] : Array.isArray(result) ? result : undefined;
  if (!found || found.length === 0) return undefined;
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
  if (value === "" || HAS_SPACE.test(value) || value.startsWith("//")) return false;
  const scheme = URL_SCHEME.exec(value)?.[1];
  if (scheme === undefined) return true;
  const lower = scheme.toLowerCase();
  return lower === "http" || lower === "https" || lower === "mailto";
}

/** The one image or link that some inline content holds and nothing else, blank text aside. */
function sole(nodes: readonly Node[], type: NodeType): Element | undefined {
  const [first, ...others] = nodes.filter(
    (child) => typeof child !== "string" || child.trim() !== "",
  );
  return first !== undefined && isElement(first) && typeOf(first) === type && others.length === 0
    ? first
    : undefined;
}

/** What `image()` and `link()` give for their node, as a fragment and as a part. */
function figure(type: "image" | "link", inner: Element): object {
  const { src, alt, href, title } = inner[1];
  const text = plainText(childrenOf(inner));
  const end = typeof title === "string" ? { title } : {};
  return type === "image"
    ? { src: asText(src), alt: typeof alt === "string" ? alt : text, ...end }
    : { href: asText(href), text, ...end };
}

function tagOf(node: Node): string | undefined {
  return typeof node === "string" ? undefined : (node[0] ?? undefined);
}

/** The level of a heading, from its tag: `h2` is 2. */
function depthOf(node: Node): number | undefined {
  return typeOf(node) === "heading" ? Number(tagOf(node)?.slice(1)) : undefined;
}

/** Whether a node may stay in rich text that takes only the named blocks. */
function fits(node: Node, allowed: readonly string[]): boolean {
  return typeOf(node) !== "block" || allowed.some((name) => name === blockName(node));
}

/** Whether a fragment can claim a node. Not `exact` ignores the options, to report them instead. */
function matches(atom: AtomView, node: Node, exact: boolean): boolean {
  const type = typeOf(node);
  if (atom.type === "heading") {
    return (
      type === "heading" && (!exact || atom.depth === undefined || depthOf(node) === atom.depth)
    );
  }
  if (atom.type === "list") {
    return (
      type === "list" &&
      (!exact || atom.ordered === undefined || (tagOf(node) === "ol") === atom.ordered)
    );
  }
  if (atom.type === "code") {
    return (
      type === "code" &&
      isElement(node) &&
      (!exact || atom.lang === undefined || atom.lang.some((lang) => lang === codeOf(node).lang))
    );
  }
  if (atom.type === "image" || atom.type === "link") {
    return type === "paragraph" && sole(childrenOf(node), atom.type) !== undefined;
  }
  if (atom.type === "block" || atom.type === "array") {
    if (type !== "block") return false;
    const name = blockName(node);
    return atom.schemas ? atom.schemas.some((one) => one.name === name) : name === nameOf(atom);
  }
  return type === atom.type;
}

/** Every node an `array` of a fragment claimed, each read as that fragment with its own limits. */
function readEvery(item: AtomView, nodes: readonly Node[], place: Place, emit: Emit): Read {
  const kept: unknown[] = [];
  let whole = true;
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (!node) continue;
    const inner: Place = {
      path: [...place.path, index],
      words: `${place.words} item ${index + 1}`,
      node,
    };
    const read = readFragment(item, node, inner, emit);
    const sound = read?.whole === true && (!item.pipe || runPipe(item, read.value, inner, emit));
    whole &&= sound;
    // As a fragment alone does, a list or a table keeps the items and rows that read.
    if (read && (sound || !read.whole)) kept.push(read.value);
  }
  return { value: kept, whole };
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
  const itemSchema = part && schemaOf(part);
  if (itemSchema) return readItemBlocks(itemSchema, node, place, emit);
  if (part) {
    const kept: unknown[] = [];
    let total = 0;
    let curIndex = 0;
    let curItem: Node | undefined;
    const itemPlace = (): Place =>
      at(place, curIndex, `${place.words} item ${curIndex + 1}`, curItem);
    for (const child of childrenOf(node)) {
      if (typeOf(child) !== "item") continue;
      curIndex = total;
      curItem = child;
      total++;
      const within = childrenOf(child);
      // An item is read as its one paragraph, so what follows it would be lost without a word.
      if (!(within.length === 1 && typeOf(within[0] ?? "") === "paragraph")) {
        for (const extra of besideText(child)) {
          const inner = itemPlace();
          emit(
            "content-unexpected",
            { ...inner, line: lineOf(extra) ?? inner.line },
            `${describeNode(extra)} is inside the item, which takes one paragraph.`,
            "Move it out of the list.",
            undefined,
            { node: nodePart(extra) },
          );
        }
      }
      const value = readPart(part, inlineOf(child), itemPlace, emit);
      if (value !== undefined) kept.push(value);
    }
    return { value: kept, whole: kept.length === total };
  }
  if (atom.type === "table") return readTable(atom, node, place, emit);
  if (atom.type === "code" && isElement(node)) return { value: codeOf(node), whole: true };
  if (atom.type === "image" || atom.type === "link") {
    const inner = sole(childrenOf(node), atom.type);
    return inner && { value: figure(atom.type, inner), whole: true };
  }
  return { value: childrenOf(node), whole: true };
}

/**
 * Each item of a list read as a block: what it holds is the block's content, and its task box the
 * prop `checked`, for a schema that names it. Its issues are told from the list.
 */
function readItemBlocks(schema: BlockSchema, list: Node, place: Place, emit: Emit): Read {
  const boxed = shapesOf(schema).some((shape) => Object.hasOwn(shape.props ?? {}, "checked"));
  const kept: unknown[] = [];
  let whole = true;
  for (const item of childrenOf(list)) {
    if (typeOf(item) !== "item") continue;
    const checked = checkedOf(item);
    const inner = readBlock(
      schema,
      {
        name: schema.name,
        props: boxed && checked !== undefined ? { checked } : {},
        children: itemBlocks(item, checked !== undefined),
        line: lineOf(item),
      },
      false,
      true,
    );
    const words = `${place.words} item ${kept.length + 1}`;
    for (const found of inner.issues) {
      // An item has no attribute to add: the box is the one way to write the prop.
      const noBox =
        found.code === "prop-missing" && found.path.length === 1 && found.fix === ADD_PROP;
      emit(
        found.code,
        {
          path: [...place.path, kept.length, ...found.path],
          words: found.where === "" ? words : `${words}, ${found.where}`,
          node: item,
          line: found.line,
        },
        noBox ? "the item has no task box." : found.problem,
        noBox ? "Start it with [ ] or [x]." : found.fix,
        found.received,
        found,
      );
    }
    whole &&= inner.issues.length === 0;
    // What is valid in an item stays, as in a nested block: its issues say what is not.
    kept.push(inner.output);
  }
  return { value: kept, whole };
}

/** What an item holds as a block's content: its task box, which is the prop `checked`, is not part of it. */
function itemBlocks(item: Node, boxed: boolean): Node[] {
  if (!boxed) return [...childrenOf(item)];
  const text = inlineOf(item);
  return [...(text.length > 0 ? [["p", {}, ...text] satisfies Element] : []), ...besideText(item)];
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
      `the heading is level ${String(depthOf(node))}.`,
      `Write it with ${"#".repeat(atom.depth ?? 0)}.`,
    ];
  }
  if (atom.type === "list") {
    return atom.ordered
      ? ["the list has bullets.", "Number its items, as in 1. and 2."]
      : ["the list is numbered.", "Start each item with a dash."];
  }
  const lang = isElement(node) ? codeOf(node).lang : undefined;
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
      return `a nested ${nameOf(atom)} block`;
    case "image":
      return "an image";
    default:
      return `a ${atom.type}`;
  }
}

function kindName(atom: AtomView): string {
  if (atom.type === "code") return "code block";
  return atom.type === "block" ? `${nameOf(atom)} block` : atom.type;
}

// The `block` nodes a parent's schema read, so a caller with every fence of a file reads each once.
const nested = new WeakSet<Element>();

/** Whether a schema read this `block` node as a nested block of the block it was given. */
export function readAsNested(node: Node): boolean {
  return isElement(node) && nested.has(node);
}

/**
 * The block an element is, as its adapter read it. An element with no block, one built by hand or
 * by `write`, gives its attributes as written: `$` is left out and `:n="2"` is the number.
 */
function blockInput(node: Element, name: string): Block {
  const block = blockOf(node) ?? writtenBlock(node, name);
  const line = lineOf(node) ?? block.line;
  return { ...block, name, children: [...childrenOf(node)], ...(line !== undefined && { line }) };
}

function writtenBlock(node: Element, name: string): Block {
  const props: [string, unknown][] = [];
  const unbound: [string, string][] = [];
  // An alert's `as` is its name, not a prop.
  const attrs = alertOf(node) === undefined ? Object.entries(node[1]) : [];
  for (const [key, value] of attrs) {
    if (key === "$") continue;
    if (!key.startsWith(":") || typeof value !== "string")
      props.push([key.replace(/^:/, ""), value]);
    else if (isJson(value)) props.push([key.slice(1), JSON.parse(value)]);
    // Not JSON, so a path into data that a hand-built element does not have.
    else unbound.push([key.slice(1), value]);
  }
  return {
    name,
    props: Object.fromEntries(props),
    children: [],
    ...(unbound.length > 0 && { unbound: Object.fromEntries(unbound) }),
  };
}

function isJson(value: string): boolean {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

/** One nested block per node, read by its own schema. Its issues are told from the parent. */
function readNested(
  atom: AtomView,
  nodes: readonly Node[],
  place: Place,
  partial: boolean,
  emit: Emit,
): Read & { pending: boolean } {
  const { schemas } = atom;
  const kept: unknown[] = [];
  let pending = false;
  const many = atom.type === "array";
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    const schema = schemaOf(atom) ?? schemas?.find((one) => one.name === (node && blockName(node)));
    if (!node || !isElement(node) || !schema) continue;
    nested.add(node);
    const inner = readBlock(
      schema,
      blockInput(node, schema.name),
      partial,
      true,
      schemas && schema.name,
    );
    if (inner.issues.length > 0) {
      // Among blocks of several names the number is the item's, and the name says which block it is.
      const name = schemas
        ? `${place.words} item ${index + 1} (${schema.name})`
        : many
          ? `${schema.name} ${index + 1}`
          : schema.name;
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
    }
    pending ||= inner.pending.length > 0;
    // What is valid in a nested block stays, as in any block: its issues say what is not.
    kept.push(inner.output);
  }
  return { value: many ? kept : kept[0], whole: true, pending };
}

function cellsOf(row: Node | undefined): readonly Node[] {
  return row === undefined ? [] : childrenOf(row).filter((child) => typeOf(child) === "cell");
}

/** The rows of a table in order, whether `thead` and `tbody` hold them or the table does. */
function rowsOf(table: Node): Node[] {
  return childrenOf(table).flatMap((child) =>
    typeOf(child) === "row" ? [child] : childrenOf(child).filter((row) => typeOf(row) === "row"),
  );
}

function readTable(atom: AtomView, node: Node, place: Place, emit: Emit): Read | undefined {
  const rows = rowsOf(node);
  const headerCells = cellsOf(rows[0]);
  const written: string[] = [];
  const headers: string[] = [];
  for (const cell of headerCells) {
    const text = plainText(inlineOf(cell)).trim();
    written.push(text);
    headers.push(text.toLowerCase());
  }

  const columns: [string, AtomView, number][] = [];
  const atomColumns = atom.columns;
  let absentCount = 0;
  if (atomColumns) {
    for (const key in atomColumns) {
      if (!Object.hasOwn(atomColumns, key)) continue;
      const part = atomColumns[key];
      if (!part) continue;
      const viewed = view(part);
      const index = headers.indexOf(key.toLowerCase());
      if (index < 0 && !viewed.optional) {
        absentCount++;
        emit(
          "fragment-invalid",
          at(place, key, `${place.words}, column ${key}`),
          `the table has no ${quoted(key)} column.`,
          "Add a column with that header.",
        );
      } else {
        columns.push([key, viewed, index]);
      }
    }
  }
  if (absentCount > 0) return undefined;

  // The columns no key names. A row keeps them by header, so each needs one of its own.
  const free = atom.rest ? view(atom.rest) : undefined;
  const others: [index: number, header: string][] = [];
  if (free) {
    const named = columns.length > 0 ? new Set(columns.map(([, , index]) => index)) : undefined;
    let sound = true;
    for (let index = 0; index < written.length; index++) {
      if (named?.has(index)) continue;
      const header = written[index] ?? "";
      if (header === "") {
        emit(
          "fragment-invalid",
          at(
            at(place, "headers", place.words),
            index,
            `${place.words}, column ${index + 1}`,
            rows[0],
          ),
          "the column has no header.",
          "Name it in the first row.",
        );
        sound = false;
      } else if (written.indexOf(header) !== index) {
        emit(
          "fragment-invalid",
          at(
            at(place, "headers", place.words),
            index,
            `${place.words}, column ${index + 1}`,
            rows[0],
          ),
          `the table has two columns named ${quoted(header)}.`,
          "Give each column its own header.",
          header,
        );
        sound = false;
      } else {
        others.push([index, header]);
      }
    }
    if (!sound) return undefined;
  }

  const kept: Record<string, unknown>[] = [];
  const bodyLength = Math.max(rows.length - 1, 0);
  let curRowIndex = 0;
  let curRow: Node | undefined;
  let curColKey = "";
  const cellPlace = (): Place => {
    const rowWords = `${place.words} row ${curRowIndex + 1}`;
    return {
      path: [...place.path, curRowIndex, curColKey],
      words: `${rowWords}, ${curColKey}`,
      node: place.node,
      line: (curRow ? lineOf(curRow) : undefined) ?? place.line,
    };
  };

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    const rowIndex = r - 1;
    curRowIndex = rowIndex;
    curRow = row;
    const rowCells = cellsOf(row);
    const out: Record<string, unknown> = {};
    let valid = true;
    for (const [key, part, index] of columns) {
      const cell = index >= 0 ? rowCells[index] : undefined;
      if (!cell) {
        if (part.fallback !== undefined) out[key] = part.fallback;
        continue;
      }
      const inline = inlineOf(cell);
      let precomputed: string | undefined;
      // An optional column with nothing in its cell reads as a column left out of the table.
      if (part.optional) {
        precomputed = plainText(inline).trim();
        // An image with no alt text has no text and is still a cell that was written.
        if (precomputed === "" && !(part.type === "image" && sole(inline, "image"))) {
          if (part.fallback !== undefined) out[key] = part.fallback;
          continue;
        }
      }
      curColKey = key;
      const value = readPart(part, inline, cellPlace, emit, precomputed);
      if (value === undefined) valid = false;
      else out[key] = value;
    }
    if (free) {
      const rest: Record<string, unknown> = {};
      for (const [index, header] of others) {
        const cell = rowCells[index];
        if (!cell) continue;
        const inline = inlineOf(cell);
        const trimmed = plainText(inline).trim();
        // An empty cell of a free column is a value left out, as in a chart with a gap.
        if (trimmed === "") continue;
        curColKey = header;
        const value = readPart(free, inline, cellPlace, emit, trimmed);
        if (value === undefined) valid = false;
        else rest[header] = value;
      }
      out.rest = rest;
    }
    if (valid) kept.push(out);
  }
  const whole = kept.length === bodyLength;
  return free ? { value: { headers: written, rows: kept }, whole } : { value: kept, whole };
}

type Fragments = NonNullable<Shape["fragments"]>;

/** The fragments of a shape outside its slots, and those of each slot. Built once per shape. */
interface Layout {
  own: Fragments;
  slots: readonly (readonly [key: string, fragments: Fragments])[];
}

const layouts = new WeakMap<Shape, Layout>();

function layoutOf(shape: Shape, slots: readonly string[]): Layout {
  const known = layouts.get(shape);
  if (known) return known;
  const all = Object.entries(shape.fragments ?? {});
  const layout: Layout = {
    own: Object.fromEntries(all.filter(([key]) => !slots.includes(key))),
    slots: all.filter(([key]) => slots.includes(key)).map(([key, one]) => [key, { [key]: one }]),
  };
  layouts.set(shape, layout);
  return layout;
}

/**
 * The fragments of a shape. One the shape lists in `slots` reads what its `#key` holds, by the
 * same rules as the block's own content, and the others read the nodes outside those slots.
 */
function readFragments(
  shape: Shape,
  children: readonly Node[],
  ...rest: [
    output: Record<string, unknown>,
    partial: boolean,
    getPending: () => string[],
    getContext: () => Context,
    getIssues: () => Issue[],
  ]
): void {
  if (!shape.slots || shape.slots.length === 0) {
    return claim(shape.fragments, shape.sections, undefined, children, true, ...rest);
  }
  const { own, slots } = layoutOf(shape, shape.slots);
  const found = slots.map(([key]) => children.find((child) => slotOf(child) === key));
  const outside = children.filter((child) => !found.includes(child));
  // Only what ends the block may be half-written, so each call is told whether its nodes do.
  const last = children[children.length - 1];
  claim(own, shape.sections, undefined, outside, outside[outside.length - 1] === last, ...rest);
  for (const [index, [key, fragments]] of slots.entries()) {
    const slot = found[index];
    claim(
      fragments,
      undefined,
      key,
      slot === undefined ? [] : childrenOf(slot),
      slot !== undefined && slot === last,
      ...rest,
    );
  }
}

// The key of the fragment each section belongs to, by the node that stands for the section.
type Owners = Map<Node, string>;

const ROOT: Place = { path: [], words: "" };
const quiet: Emit = () => {};

/**
 * The nodes of a block with each section as one `block` node, which holds its heading and every
 * node up to the next heading of that depth or above. A fragment that takes one section gets the
 * first heading its own `heading` reads with no issue, wherever it is, and an `array` every other
 * heading of its depth.
 */
// A section is at the line of its heading.
function sectionNotes(heading: Node): Element[1] {
  const start = lineOf(heading);
  return start === undefined ? {} : { $: { start } };
}

function grouped(
  fragments: Fragments,
  keys: readonly string[],
  children: readonly Node[],
): { nodes: Node[]; owners: Owners } {
  const wanted = keys.flatMap((key) => {
    const atom = Object.hasOwn(fragments, key) ? fragments[key] && view(fragments[key]) : undefined;
    const schema = atom?.schema;
    // `block()` refuses a key that names no block schema, so only a shape built by hand has one.
    if (!schema) return [];
    const heading = Object.values(schema.fragments)
      .map(view)
      .find((one) => one.type === "heading");
    return [{ key, schema, heading, depth: sectionDepth(schema), every: atom?.type === "array" }];
  });
  const filled = new Set<string>();
  // Whether the heading of a section's schema reads this heading with no issue.
  const reads = (heading: AtomView | undefined, node: Node): boolean => {
    const read = heading && readFragment(heading, node, ROOT, quiet);
    return read !== undefined && heading !== undefined && runPipe(heading, read.value, ROOT, quiet);
  };

  const nodes: Node[] = [];
  const owners: Owners = new Map();
  let open: Element | undefined;
  let openDepth = 0;
  for (const child of children) {
    const depth = depthOf(child);
    if (depth !== undefined && (!open || depth <= openDepth)) {
      const same = wanted.filter((one) => one.depth === depth);
      const taker =
        same.find((one) => !one.every && !filled.has(one.key) && reads(one.heading, child)) ??
        same.find((one) => one.every);
      open = taker && [taker.schema.name, sectionNotes(child)];
      if (taker && open) {
        openDepth = depth;
        filled.add(taker.key);
        owners.set(open, taker.key);
        nodes.push(open);
      }
    }
    (open ?? nodes).push(child);
  }
  return { nodes, owners };
}

function claim(
  shapeFragments: Shape["fragments"],
  sections: readonly string[] | undefined,
  slot: string | undefined,
  given: readonly Node[],
  ends: boolean,
  output: Record<string, unknown>,
  partial: boolean,
  getPending: () => string[],
  getContext: () => Context,
  getIssues: () => Issue[],
): void {
  const { fragments, claimers, order, sided, kinds, specific, hasRest, allowed } =
    planOf(shapeFragments);
  // A rest takes inline nodes as they are; the other fragments read them as one paragraph.
  let children = hasRest ? given : blockChildren(given);
  let owners: Owners | undefined;
  if (shapeFragments && sections && sections.length > 0) {
    ({ nodes: children, owners } = grouped(shapeFragments, sections, children));
  }
  /** The nodes of the source a claimed node stands for: itself, or what its section holds. */
  const behind = (node: Node): readonly Node[] => (owners?.has(node) ? childrenOf(node) : [node]);

  // Two rounds, so a fragment whose options fit claims its node before one that would only report it.
  const claimed = new Map<string, Node>();
  const nested = new Map<string, Node[]>();
  const taken = new Uint8Array(children.length);
  let takenCount = 0;
  let needFallbackRound = false;
  // Per fragment, the index of the first and of the last node it claimed.
  const spans = sided ? new Int32Array(fragments.length * 2).fill(-1) : undefined;

  for (let round = 0; round < 2; round++) {
    const exact = round === 0;
    if (!exact && (!needFallbackRound || takenCount === children.length)) break;
    for (const index of order) {
      const entry = fragments[index];
      if (!entry) continue;
      const [name, atom] = entry;
      const every = atom.type === "array";
      if (!exact && (every || atom.optional || claimed.has(name))) continue;
      const by = claimers[index] ?? atom;
      // A fragment of sections takes the sections found for it and nothing else, wherever they are.
      const sectioned = sections?.includes(name) === true;
      let low = 0;
      let high = children.length;
      if (spans && sided?.[index] && !sectioned) {
        for (let other = 0; other < fragments.length; other++) {
          const first = spans[other * 2] ?? -1;
          if (first < 0 || kinds[other] === kinds[index]) continue;
          if (other < index) low = Math.max(low, (spans[other * 2 + 1] ?? -1) + 1);
          else high = Math.min(high, first);
        }
      }
      // Every nested block of the name, so the limits of its `pipe` count them all.
      const all: Node[] | undefined = every ? [] : undefined;
      for (let i = low; i < high; i++) {
        if (taken[i] === 1) continue;
        const child = children[i];
        if (!child) continue;
        const owner = owners?.get(child);
        if (owner === undefined ? sectioned || !matches(by, child, exact) : owner !== name)
          continue;
        // A paragraph that holds only a link is the link's, wherever the two are declared.
        if (exact && by.type === "paragraph" && specific.some((one) => matches(one, child, true)))
          continue;
        taken[i] = 1;
        takenCount++;
        if (spans) {
          if (spans[index * 2] === -1) spans[index * 2] = i;
          spans[index * 2 + 1] = i;
        }
        if (!all) {
          claimed.set(name, child);
          break;
        }
        all.push(child);
      }
      if (all) nested.set(name, all);
      else if (!atom.optional && !claimed.has(name)) needFallbackRound = true;
    }
  }

  const last = ends ? children[children.length - 1] : undefined;
  const left: Node[] = [];
  if (takenCount < children.length) {
    for (let i = 0; i < children.length; i++) {
      if (taken[i] === 0) {
        const child = children[i];
        if (child) left.push(child);
      }
    }
  }
  // Rich text that names its blocks keeps only those: any other block is reported and left out.
  let unknown: Node[] | undefined;
  let kept = left;
  if (allowed && left.length > 0) {
    for (const node of left) {
      if (!fits(node, allowed)) {
        unknown ??= [];
        unknown.push(node);
      }
    }
    if (unknown) {
      const bad = unknown;
      kept = left.filter((node) => !bad.includes(node));
    }
  }

  if (fragments.length > 0) {
    const map = new Map<string, readonly Node[]>();
    for (const [name, atom] of fragments) {
      if (atom.type === "richText") {
        map.set(name, kept);
      } else {
        const one = claimed.get(name);
        map.set(name, (nested.get(name) ?? (one ? [one] : [])).flatMap(behind));
      }
    }
    // A block with slots claims once for its own content and once per slot.
    const before = claims.get(output);
    claims.set(output, before ? new Map([...before, ...map]) : map);
  }

  for (let index = 0; index < fragments.length; index++) {
    const entry = fragments[index];
    if (!entry) continue;
    const [name, atom] = entry;
    const blocks = nested.get(name);
    const node = atom.type === "array" ? blocks?.[blocks.length - 1] : claimed.get(name);
    const place: Place = { path: [name], words: name, node };
    let found: Issue[] | undefined;
    const emit: Emit = (code, where, problem, fix, received, more) => {
      found ??= [];
      found.push(issue(getContext(), code, resolvePlace(where), problem, fix, received, more));
    };

    let read: Read | undefined;
    if (atom.type === "richText") {
      if (unknown) {
        const names: string[] = [];
        for (const [, other] of fragments) {
          for (const one of nestedOf(other)) names.push(one.name);
        }
        if (allowed) names.push(...allowed);
        for (const one of unknown) {
          const written = blockName(one);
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
      }
      read = { value: brand(kept), whole: true };
    } else if (atom.type === "array" && atom.item) {
      read = readEvery(view(atom.item), blocks ?? [], place, emit);
    } else if (atom.type === "array" || (atom.type === "block" && node)) {
      const inner = readNested(
        atom,
        node && atom.type === "block" ? [node] : (blocks ?? []),
        place,
        partial,
        (...parts) => {
          emit(...parts);
          const emitted = found?.[found.length - 1];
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
        const depth =
          sections?.includes(name) === true && atom.schema ? sectionDepth(atom.schema) : undefined;
        getIssues().push(
          issue(
            getContext(),
            "fragment-missing",
            place,
            depth === undefined
              ? `the ${kindName(atom)} is missing.`
              : `the ${atom.schema?.name ?? ""} section is missing.`,
            fix ??
              (depth === undefined
                ? `Add ${what}${where}${slot === undefined ? "" : ` under #${slot}`}.`
                : `Add its level ${depth} heading, written with ${"#".repeat(depth)}.`),
            undefined,
            { rule },
          ),
        );
      }
      continue;
    }

    const inside = atom.type === "block" || atom.type === "array";
    const passed =
      read?.whole === true &&
      (!atom.pipe || runPipe(atom, inside ? guard(read.value) : read.value, place, emit));
    // While a model is still writing, the last node is unfinished: its problems may be gone a token later.
    const held =
      partial &&
      found !== undefined &&
      found.length > 0 &&
      (atom.type === "richText" ? left[left.length - 1] : node) === last;
    if (held) getPending().push(name);
    else if (found && found.length > 0) getIssues().push(...found);
    // A nested block that did not read leaves no value, and a key set to `undefined` is not a valid one.
    if (read && read.value !== undefined && (passed || held || !read.whole)) {
      output[name] = read.value;
    }
  }

  if (hasRest) return;
  for (const node of left) {
    if (partial && node === last) continue;
    getIssues().push(
      issue(
        getContext(),
        "content-unexpected",
        slot === undefined ? { ...ROOT, node } : { path: [slot], words: slot, node },
        slot === undefined
          ? `${describeNode(node)} fits no fragment.`
          : `${describeNode(node)} is more than #${slot} takes.`,
        "Remove it.",
        undefined,
        { node: nodePart(node) },
      ),
    );
  }
}

/** How the fragments of one shape claim. It depends on the shape alone, so it is built once. */
interface Plan {
  fragments: readonly (readonly [string, AtomView])[];
  /** What each fragment claims as: itself, or for an `array` of a fragment that fragment. */
  claimers: readonly AtomView[];
  /** The fragments that claim, by index: first those alone of their kind, whose node the others are held to. */
  order: readonly number[];
  /** The fragments that share their kind with another, and so keep their side. None when no kind is declared twice. */
  sided: readonly boolean[] | undefined;
  kinds: readonly string[];
  /** The `link` and `image` fragments, whose paragraphs a `paragraph` leaves to them. */
  specific: readonly AtomView[];
  hasRest: boolean;
  allowed: readonly string[] | undefined;
}

const NO_FRAGMENTS: Plan = {
  fragments: [],
  claimers: [],
  order: [],
  sided: undefined,
  kinds: [],
  specific: [],
  hasRest: false,
  allowed: undefined,
};

const plans = new WeakMap<object, Plan>();

function planOf(shapeFragments: Shape["fragments"]): Plan {
  if (!shapeFragments) return NO_FRAGMENTS;
  const known = plans.get(shapeFragments);
  if (known) return known;
  const fragments = Object.entries(shapeFragments).map(
    ([name, fragment]) => [name, view(fragment)] as const,
  );
  const atoms = fragments.map(([, atom]) =>
    atom.type === "array" && atom.item ? view(atom.item) : atom,
  );
  const kinds = atoms.map((atom) =>
    atom.type === "richText"
      ? ""
      : atom.schema || atom.ref !== undefined || atom.schemas
        ? `block ${nestedOf(atom)
            .map((one) => one.name)
            .join(" ")}`
        : atom.type,
  );
  const sided = kinds.map((kind) => kind !== "" && kinds.indexOf(kind) !== kinds.lastIndexOf(kind));
  const claiming = kinds.flatMap((kind, index) => (kind === "" ? [] : [index]));
  const rest = atoms.find((atom) => atom.type === "richText");
  // Paragraphs claim after the rest of their group: of all the kinds, theirs marks a side the least.
  const late = (index: number): number =>
    (sided[index] ? 2 : 0) + (atoms[index]?.type === "paragraph" ? 1 : 0);
  const plan: Plan = {
    fragments,
    claimers: atoms,
    order: claiming.toSorted((a, b) => late(a) - late(b)),
    sided: sided.includes(true) ? sided : undefined,
    kinds,
    specific: atoms.filter((atom) => atom.type === "link" || atom.type === "image"),
    hasRest: rest !== undefined,
    allowed: rest?.blocks,
  };
  plans.set(shapeFragments, plan);
  return plan;
}

// The nodes each fragment of an output claimed. Beside the output, which stays the plain data `write` takes.
const claims = new WeakMap<object, ReadonlyMap<string, readonly Node[]>>();

type KeyOf<O> = O extends unknown ? keyof O & string : never;

/**
 * The top-level nodes a fragment of `output` claimed, in document order: one for most fragments,
 * every one of its items for `array`, what is left for `richText`. A prop, or a fragment with no node, is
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
