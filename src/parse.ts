// `safeParse`: reads a block against its schema. It never throws, and it keeps every value that is
// valid, so a page still renders what it can.
import { entriesOf, isRecord, own, UNREADABLE } from "./attrs.ts";
import {
  at,
  blockName,
  describeNode,
  issue,
  kindOf,
  labelOf,
  nearest,
  nodePart,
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
import {
  alertOf,
  besideText,
  blockChildren,
  checkedOf,
  childrenOf,
  codeOf,
  componentOf,
  countWords,
  inlineOf,
  isElement,
  lineOf,
  plainText,
  rowsOf,
  slotOf,
  soundNodes,
  tidyInline,
  typeOf,
} from "./nodes.ts";
import { isPromiseLike, isStandardSchema, type StandardSchemaV1 } from "./standard.ts";
import type { Block, Element, Issue, IssueCode, Node, NodeType, Nodes, Result } from "./types.ts";

type Emit = (
  code: IssueCode,
  place: Place,
  problem: string,
  fix?: string,
  received?: unknown,
  more?: Pick<Issue, "rule" | "node">,
) => void;

interface Read {
  readonly value: unknown;
  readonly whole: boolean;
}

interface State {
  output: Record<string, unknown>;
  partial: boolean;
  pending: string[];
  getContext: () => Context;
  issues: Issue[];
}

type Problem = [
  code: IssueCode,
  problem: string,
  fix?: string,
  received?: unknown,
  path?: readonly (string | number)[],
  rule?: string,
];

const PASS_THROUGH = /^(?:id|class|style|data-.+|aria-.+)$/;
// What a person writes for a number: digits, with a sign or a fraction. `Number()` would also read
// `0x10`, `1e3` and `Infinity`, which a check after it could not tell from what was meant.
const DECIMAL = /^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/;
const ADD_PROP = "Add it to the block.";
const ROOT: Place = { path: [], words: "" };
const quiet: Emit = () => {};
const UNREAD = new Error("A block check read a key that has an issue.");
const refused = new WeakMap<object, ReadonlySet<unknown>>();
const nestedRefused = new WeakSet<object>();
const deep = new WeakSet<Issue>();
const nestedNodes = new WeakSet<Element>();
const claims = new WeakMap<object, ReadonlyMap<string, readonly Node[]>>();
let reading: string | undefined;

const textOf = (raw: unknown): string | undefined => (typeof raw === "string" ? raw : undefined);
const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);
const depthOf = (node: Node): number | undefined =>
  typeOf(node) === "heading" && typeof node !== "string" ? Number(node[0]?.slice(1)) : undefined;
const boolOf = (raw: unknown): boolean | undefined =>
  raw === true || raw === "true" ? true : raw === false || raw === "false" ? false : undefined;
const kindName = (atom: AtomView): string =>
  atom.type === "code" ? "code block" : atom.type === "block" ? `${nameOf(atom)} block` : atom.type;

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
  // SAFETY: `output` holds the valid fragments and props parsed before failure, matching `InferFailed`.
  return { success: false, output: output as InferFailed<S>, issues, pending };
}

export function readBlock(
  schema: BlockSchema,
  input: unknown,
  partial: boolean,
  trustedChildren = false,
  tag?: string,
): { output: Record<string, unknown>; issues: Issue[]; pending: string[] } {
  const outer = reading;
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
  const source = isRecord(input) ? input : undefined;
  const props = entriesOf(source?.props);
  let children: Node[] = [];
  if (schema.type === "block") {
    // SAFETY: `trustedChildren` is set only by `readNested` for nodes already validated by `soundNodes`.
    children =
      trustedChildren && Array.isArray(source?.children)
        ? (source.children as Node[])
        : soundNodes(source?.children);
  }

  let ctx: Context | undefined;
  const getContext = (): Context =>
    (ctx ??= {
      name: schema.name,
      label: labelOf(
        schema.type === "block" ? children : soundNodes(source?.children),
        props.get("title"),
      ),
      file: typeof source?.file === "string" ? source.file : undefined,
      line: typeof source?.line === "number" ? source.line : undefined,
    });

  const state: State = {
    output: tag === undefined ? {} : { block: tag },
    partial,
    pending: [],
    getContext,
    issues: [],
  };
  const emit: Emit = (code, place, problem, fix, received, more) => {
    state.issues.push(issue(getContext(), code, place, problem, fix, received, more));
  };
  const shape = pickShape(schema, props, children, partial, state.pending, emit);
  if (shape) {
    readProps(
      shape,
      {
        props,
        unbound: entriesOf(source?.unbound),
        unsafe: entriesOf(source?.unsafe),
        bound: entriesOf(source?.bound),
        written: Array.isArray(source?.written) ? source.written.map(String) : undefined,
      },
      state,
      emit,
    );
    if (schema.type === "block") readFragments(shape, children, state);
    if (state.issues.length > 0) {
      let ownRefused: Set<unknown> | undefined;
      for (const found of state.issues) {
        if (deep.has(found)) nestedRefused.add(state.output);
        else (ownRefused ??= new Set()).add(found.path[0]);
      }
      if (ownRefused) refused.set(state.output, ownRefused);
    }
    if (state.pending.length === 0) runChecks(schema, shape, state.output, emit);
  }
  return { output: state.output, issues: state.issues, pending: state.pending };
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
    const fits = (s: Shape) => {
      const f = s.fragments?.[key];
      return f !== undefined && children.some((c) => matches(view(f), c, true));
    };
    return shapes.find(fits) ?? shapes.find((s) => !s.fragments?.[key]) ?? shapes[0];
  }
  const value = props.get(key);
  const found = shapes.find((s) => variantOptions(s, key).some((option) => option === value));
  if (found) return found;
  if (partial && value === undefined) {
    pending.push(key);
    return undefined;
  }
  emit(
    "variant-unknown",
    { path: [key], words: key },
    value === undefined ? "the prop is missing." : `${quoted(value)} matches no variant.`,
    `Write ${oneOf(shapes.flatMap((s) => variantOptions(s, key)))}.`,
    value,
  );
  return undefined;
}

interface Written {
  readonly props: ReadonlyMap<string, unknown>;
  readonly unbound: ReadonlyMap<string, unknown>;
  readonly unsafe: ReadonlyMap<string, unknown>;
  readonly bound: ReadonlyMap<string, unknown>;
  readonly written: readonly string[] | undefined;
}

function ownMissing(atom: AtomView): { fix?: string; rule?: string } {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  const step = actions.find((a) => a.type === "missing");
  return {
    ...(typeof step?.fix === "string" && { fix: step.fix }),
    ...(step?.id !== undefined && { rule: step.id }),
  };
}

function readProps(
  shape: Shape,
  { props, unbound, unsafe, bound, written }: Written,
  { output, partial, pending }: State,
  report: Emit,
): void {
  const known = shape.props;
  const found: [key: string, parts: Parameters<Emit>][] = [];
  const emitFor =
    (key: string): Emit =>
    (...parts) => {
      found.push([key, parts]);
    };
  const missing = (key: string, place: Place, emit: Emit, atom?: AtomView): void => {
    if (partial) {
      pending.push(key);
      return;
    }
    const { fix, rule } = atom ? ownMissing(atom) : {};
    emit("prop-missing", place, "the prop is missing.", fix ?? ADD_PROP, undefined, { rule });
  };

  for (const [key, path] of unbound) {
    emitFor(key)(
      "prop-unbound",
      { path: [key], words: key },
      `\`:${key}\` points at ${String(path)}, which is not in the data.`,
      `Fix the path, or write ${key}="…" with the value.`,
      path,
    );
  }
  for (const [key, value] of unsafe) {
    const fixed = written?.includes(key) === true && !written.includes(`:${key}`);
    emitFor(key)(
      "prop-unsafe",
      { path: [key], words: key },
      `\`${fixed ? "" : ":"}${key}\` ${fixed ? "is" : "gives"} ${quoted(value)}, which Comark leaves out as unsafe.`,
      `${fixed ? "Write" : "Bind"} an http or https URL, or a path.`,
      value,
    );
  }

  for (const [key, prop] of Object.entries(known ?? {})) {
    const raw = props.get(key);
    if (unbound.has(key) || (unsafe.has(key) && raw === undefined)) continue;
    const place: Place = { path: [key], words: key };
    const emit = emitFor(key);
    if (raw === UNREADABLE) {
      emit("prop-invalid", place, "its value cannot be read.", "Write the value in the block.");
      continue;
    }
    if (isStandardSchema(prop)) {
      readStandard(prop, key, raw, place, output, emit, missing);
      continue;
    }
    const atom = view(prop);
    if (raw === undefined || raw === null) {
      if (atom.optional) {
        if (atom.fallback !== undefined) output[key] = atom.fallback;
      } else if (atom.type !== "array") missing(key, place, emit, atom);
      else if (!atom.pipe || runPipe(atom, [], place, partial ? quiet : emit)) output[key] = [];
      else if (partial) pending.push(key);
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
    if (value !== undefined && (!atom.pipe || runPipe(atom, value, place, emit, textOf(raw))))
      output[key] = value;
  }

  if (shape.loose !== true) {
    const names = known ? Object.keys(known) : [];
    for (const key of props.keys()) {
      if ((known && Object.hasOwn(known, key)) || PASS_THROUGH.test(key)) continue;
      const near = nearest(key, names);
      emitFor(key)(
        "prop-unknown",
        { path: [key], words: key },
        names.length === 0 ? "the block takes no props." : "the block has no such prop.",
        names.length === 0
          ? "Remove it."
          : near !== undefined
            ? `Did you mean \`${near}\`?`
            : `Remove it, or use one of ${names.join(", ")}.`,
      );
    }
  }

  if (found.length <= 1) {
    if (found[0]) report(...found[0][1]);
    return;
  }
  const order = written?.map((n) => n.replace(/^:/, "")) ?? [
    ...props.keys(),
    ...unbound.keys(),
    ...unsafe.keys(),
  ];
  const rank = (k: string) => {
    const i = order.indexOf(k);
    return i < 0 ? order.length : i;
  };
  for (const [, parts] of found.sort(([a], [b]) => rank(a) - rank(b))) report(...parts);
}

function readStandard(
  prop: StandardSchemaV1,
  key: string,
  raw: unknown,
  place: Place,
  output: Record<string, unknown>,
  emit: Emit,
  missing: (key: string, place: Place, emit: Emit) => void,
): void {
  let result: ReturnType<StandardSchemaV1["~standard"]["validate"]> | undefined;
  try {
    result = prop["~standard"].validate(raw);
  } catch {
    emit("prop-invalid", place, "its validator threw.", "Write a value the validator can read.");
    return;
  }
  if (isPromiseLike(result)) {
    emit(
      "prop-invalid",
      place,
      "its validator is async, and a block is read in one go.",
      "Use a validator that is not async.",
    );
    return;
  }
  if (!result.issues) {
    if (result.value !== undefined) output[key] = result.value;
    return;
  }
  const [first] = result.issues;
  const reason = first?.message ?? "the validator refused it";
  if (raw === undefined) return missing(key, place, emit);
  let targetPlace = place;
  let value: unknown = raw;
  for (const segment of first?.path ?? []) {
    const seg = typeof segment === "object" ? segment.key : segment;
    if (Array.isArray(value) && typeof seg === "number") {
      targetPlace = at(targetPlace, seg, `${targetPlace.words} item ${seg + 1}`);
      value = value[seg];
    } else {
      targetPlace = at(targetPlace, String(seg), `${targetPlace.words}, ${String(seg)}`);
      value = entriesOf(value).get(String(seg));
    }
  }
  emit(
    "prop-invalid",
    targetPlace,
    value === undefined
      ? sentence(reason)
      : `${kindOf(value) ?? quoted(value)} is not valid: ${sentence(reason)}`,
    undefined,
    value,
  );
}

function readScalar(
  atom: AtomView,
  raw: unknown,
  place: Place,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
): unknown {
  if (atom.type === "richText") {
    if (typeof raw === "string") return raw === "" ? [] : [raw];
    if (Array.isArray(raw) && soundNodes(raw).length === raw.length) return soundNodes(raw);
  }
  if (atom.type === "string" || atom.type === "richText") {
    if (typeof raw === "string") return raw;
    const kind = kindOf(raw);
    if (raw === true) emit(code, place, "it has no value.", "Write one after it.");
    else if (kind) emit(code, place, `it is ${kind}, not text.`, "Write one line of text.", raw);
    else emit(code, place, `${quoted(raw)} is not text.`, "Put it in quotes.", raw);
    return undefined;
  }
  if (atom.type === "flag" && atom.of)
    return boolOf(raw) ?? readInner(view(atom.of), raw, place, emit, code);
  if (atom.type === "array" && atom.item) return readItems(view(atom.item), raw, place, emit, code);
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
    const b = boolOf(raw);
    if (b !== undefined) return b;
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
) {
  const value = readScalar(inner, raw, place, emit, code);
  return value !== undefined && (!inner.pipe || runPipe(inner, value, place, emit, textOf(raw)))
    ? value
    : undefined;
}

function readItems(
  item: AtomView,
  raw: unknown,
  place: Place,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
) {
  if (!Array.isArray(raw)) {
    const key = String(place.path[0]);
    emit(
      code,
      place,
      raw === true ? "it has no value." : `${kindOf(raw) ?? quoted(raw)} is not a list.`,
      `Write a list: :${key}='["a", "b"]' on a fence, or a YAML list under ${key}.`,
      raw === true ? undefined : raw,
    );
    return undefined;
  }
  const kept: unknown[] = [];
  for (let i = 0; i < raw.length; i++) {
    const value = readInner(item, raw[i], at(place, i, `${place.words} item ${i + 1}`), emit, code);
    if (value !== undefined) kept.push(value);
  }
  return kept.length === raw.length ? kept : undefined;
}

function readPart(
  atom: AtomView,
  nodes: readonly Node[],
  place: Place,
  emit: Emit,
  preText?: string,
): unknown {
  let value: unknown;
  let raw: string | undefined;
  if (atom.type === "text") value = preText ?? plainText(nodes).trim();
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
    raw = preText ?? plainText(nodes).trim();
    value = readScalar(atom, raw, place, emit, "fragment-invalid");
  }
  return value !== undefined && (!atom.pipe || runPipe(atom, value, place, emit, raw))
    ? value
    : undefined;
}

function readEntry(atom: AtomView, nodes: readonly Node[], place: Place, emit: Emit): unknown {
  const parts = Object.entries(atom.shape ?? {}).map(([k, p]) => [k, view(p)] as const);
  const sep = atom.separator ?? ":";
  const pieces: Node[][] = [[]];
  for (const node of nodes) {
    let cur = node;
    while (pieces.length < parts.length && typeof cur === "string") {
      const i = cur.indexOf(sep);
      if (i < 0) break;
      pieces.at(-1)?.push(cur.slice(0, i));
      pieces.push([]);
      cur = cur.slice(i + sep.length);
    }
    pieces.at(-1)?.push(cur);
  }
  const needed = parts.findLastIndex(([, p]) => !p.optional) + 1;
  if (pieces.length < needed) {
    const text = plainText(nodes).trim();
    const name = separatorName(sep);
    const found = pieces.length - 1;
    const [first, ...others] = text.split(/\s+/);
    const fix =
      parts.length === 2 && found === 0 && first && others.length > 0
        ? `${first}${sep} ${others.join(" ")}`
        : parts.map(([k]) => k).join(`${sep} `);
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
  for (const [i, [key, part]] of parts.entries()) {
    const piece = pieces[i];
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

function act(
  owner: AtomView | BlockSchema,
  action: ActionView,
  value: unknown,
  place: Place,
  emit: Emit,
  raw?: string,
): boolean {
  if (action.type !== "check") {
    const p = limitOf(action, value);
    if (!p) return true;
    emit(p[0], place, p[1], p[2], p[3], { rule: p[5] ?? action.id });
    return false;
  }
  let problems: Problem[] | undefined;
  try {
    problems = checkCustom(action, value, raw);
  } catch (error) {
    if (error === UNREAD) return true;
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
  if (!problems?.length) return true;
  for (const [code, problem, fix, received, path, rule] of problems) {
    const where: Place = path
      ? { ...place, path: [...place.path, ...path], words: below(owner, place.words, path) }
      : place;
    emit(code, where, problem, fix, received, { rule: rule ?? action.id });
  }
  return false;
}

function guard(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const failed = refused.get(value);
  const nested =
    nestedRefused.has(value) ||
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

function runChecks(
  schema: BlockSchema,
  shape: Shape,
  output: Record<string, unknown>,
  emit: Emit,
): void {
  const steps: readonly ActionView[] = [
    ...(shape === schema ? [] : (shape.pipe ?? [])),
    ...(schema.pipe ?? []),
  ];
  if (steps.length === 0) return;
  const owner: BlockSchema =
    shape === schema ? schema : { ...schema, fragments: shape.fragments ?? {} };
  const guarded = guard(output);
  for (const action of steps) act(owner, action, guarded, ROOT, emit);
}

function below(
  owner: AtomView | BlockSchema,
  start: string,
  path: readonly (string | number)[],
): string {
  const [first] = path;
  let atom: AtomView | undefined = !("fragments" in owner)
    ? owner
    : typeof first === "string" && own(owner.fragments, first)
      ? view(owner.fragments[first]!)
      : undefined;
  let words = start;
  for (const key of path) {
    if (typeof key === "string") words = words ? `${words}, ${key}` : key;
    else if (atom && nameOf(atom)) words = `${nameOf(atom)} ${key + 1}`;
    else {
      const unit =
        atom?.type === "list" || atom?.type === "array"
          ? "item "
          : atom?.type === "table"
            ? "row "
            : "";
      words = `${words} ${unit}${key + 1}`.trim();
    }
    if (typeof key === "number") atom = undefined;
  }
  return words;
}

const fixOf = (action: ActionView, value: unknown): string => {
  if (typeof action.fix !== "function") return action.fix ?? "";
  // SAFETY: `action` came from the schema that just produced `value`.
  return action.fix(value as never);
};

function checkCustom(
  action: ActionView,
  value: unknown,
  raw: string | undefined,
): Problem[] | undefined {
  // SAFETY: `action` came from the schema that just produced `value`.
  const result = action.check?.(value as never, {
    ...(raw !== undefined && { raw }),
    ...(reading !== undefined && { file: reading }),
  });
  const found = result === false ? [{}] : Array.isArray(result) ? result : undefined;
  if (!found?.length) return undefined;
  // SAFETY: `action` came from the schema that just produced `value`.
  const path = typeof action.path === "function" ? action.path(value as never) : action.path;
  return found.map((one: CheckIssue): Problem => [
    "check",
    "",
    one.fix ?? fixOf(action, value),
    one.received ?? (typeof value === "object" ? undefined : value),
    one.path ?? path,
    one.id,
  ]);
}

function limitOf(action: ActionView, value: unknown): Problem | undefined {
  const limit = action.value ?? 0;
  switch (action.type) {
    case "minLength":
    case "maxLength": {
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
    case "maxWords": {
      const words = countWords(typeof value === "string" ? value : plainText(soundNodes(value)));
      return words > limit
        ? [
            "too-many-words",
            `it has ${plural(words, "word")} and the limit is ${limit}.`,
            `Cut ${words - limit}.`,
          ]
        : undefined;
    }
    case "regex":
      return action.regex && String(value).search(action.regex) < 0
        ? ["regex", `${quoted(value)} does not match.`, fixOf(action, value), value]
        : undefined;
    case "url": {
      const s = String(value);
      const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s)?.[1]?.toLowerCase();
      const ok =
        s !== "" &&
        !/\s/.test(s) &&
        !s.startsWith("//") &&
        (!scheme || ["http", "https", "mailto"].includes(scheme));
      return ok
        ? undefined
        : [
            "url",
            `${quoted(value)} is not a link a page can use.`,
            "Write an http, https or mailto URL, or a path.",
            value,
          ];
    }
    case "integer":
      return typeof value === "number" && !Number.isInteger(value)
        ? ["not-integer", `${value} is not a whole number.`, "Write it without a fraction.", value]
        : undefined;
    case "minValue":
      return typeof value === "number" && value < limit
        ? ["too-small", `${value} is below ${limit}.`, `Write ${limit} or more.`, value]
        : undefined;
    case "maxValue":
      return typeof value === "number" && value > limit
        ? ["too-large", `${value} is above ${limit}.`, `Write ${limit} or less.`, value]
        : undefined;
    default:
      return undefined;
  }
}

function sole(nodes: readonly Node[], type: NodeType): Element | undefined {
  const [first, ...others] = nodes.filter((c) => typeof c !== "string" || c.trim() !== "");
  return first !== undefined && isElement(first) && typeOf(first) === type && others.length === 0
    ? first
    : undefined;
}

function figure(type: "image" | "link", inner: Element): object {
  const { src, alt, href, title } = inner[1];
  const text = plainText(childrenOf(inner));
  const end = typeof title === "string" ? { title } : {};
  return type === "image"
    ? { src: typeof src === "string" ? src : "", alt: typeof alt === "string" ? alt : text, ...end }
    : { href: typeof href === "string" ? href : "", text, ...end };
}

function matches(atom: AtomView, node: Node, exact: boolean): boolean {
  const type = typeOf(node);
  if (atom.type === "heading")
    return (
      type === "heading" && (!exact || atom.depth === undefined || depthOf(node) === atom.depth)
    );
  if (atom.type === "list")
    return (
      type === "list" &&
      (!exact || atom.ordered === undefined || (node[0] === "ol") === atom.ordered)
    );
  if (atom.type === "code") {
    return (
      type === "code" &&
      isElement(node) &&
      (!exact || atom.lang === undefined || atom.lang.some((l) => l === codeOf(node).lang))
    );
  }
  if (atom.type === "image" || atom.type === "link")
    return type === "paragraph" && sole(childrenOf(node), atom.type) !== undefined;
  if (atom.type === "block" || atom.type === "array") {
    if (type !== "block") return false;
    const name = blockName(node);
    return atom.schemas ? atom.schemas.some((one) => one.name === name) : name === nameOf(atom);
  }
  return type === atom.type;
}

function readEvery(item: AtomView, nodes: readonly Node[], place: Place, emit: Emit): Read {
  const kept: unknown[] = [];
  let whole = true;
  for (const [index, node] of nodes.entries()) {
    const inner: Place = {
      path: [...place.path, index],
      words: `${place.words} item ${index + 1}`,
      node,
    };
    const read = readFragment(item, node, inner, emit);
    const sound = read?.whole === true && (!item.pipe || runPipe(item, read.value, inner, emit));
    whole &&= sound;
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
    for (const child of childrenOf(node)) {
      if (typeOf(child) !== "item") continue;
      const itemPlace = at(place, total, `${place.words} item ${total + 1}`, child);
      total++;
      for (const extra of besideText(child)) {
        emit(
          "content-unexpected",
          { ...itemPlace, line: lineOf(extra) ?? itemPlace.line },
          `${describeNode(extra)} is inside the item, which takes one paragraph.`,
          "Move it out of the list.",
          undefined,
          { node: nodePart(extra) },
        );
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

function forwardIssues(
  issues: readonly Issue[],
  pathPrefix: readonly (string | number)[],
  wordsPrefix: string,
  node: Node,
  emit: Emit,
  asTaskItem = false,
): void {
  for (const found of issues) {
    const noBox =
      asTaskItem &&
      found.code === "prop-missing" &&
      found.path.length === 1 &&
      found.fix === ADD_PROP;
    emit(
      found.code,
      {
        path: [...pathPrefix, ...found.path],
        words: found.where ? `${wordsPrefix}, ${found.where}` : wordsPrefix,
        node,
        line: found.line,
      },
      noBox ? "the item has no task box." : found.problem,
      noBox ? "Start it with [ ] or [x]." : found.fix,
      found.received,
      found,
    );
  }
}

function readItemBlocks(schema: BlockSchema, list: Node, place: Place, emit: Emit): Read {
  const boxed = shapesOf(schema).some((s) => Object.hasOwn(s.props ?? {}, "checked"));
  const kept: unknown[] = [];
  let whole = true;
  for (const item of childrenOf(list)) {
    if (typeOf(item) !== "item") continue;
    const checked = checkedOf(item);
    const text = checked !== undefined ? inlineOf(item) : undefined;
    const children: Node[] =
      text === undefined
        ? [...childrenOf(item)]
        : [...(text.length > 0 ? [["p", {}, ...text] satisfies Element] : []), ...besideText(item)];
    const inner = readBlock(
      schema,
      {
        name: schema.name,
        props: boxed && checked !== undefined ? { checked } : {},
        children,
        line: lineOf(item),
      },
      false,
      true,
    );
    forwardIssues(
      inner.issues,
      [...place.path, kept.length],
      `${place.words} item ${kept.length + 1}`,
      item,
      emit,
      true,
    );
    whole &&= inner.issues.length === 0;
    kept.push(inner.output);
  }
  return { value: kept, whole };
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

function wanted(atom: AtomView): string {
  switch (atom.type) {
    case "heading":
      return atom.depth === undefined ? "a heading" : `a level ${atom.depth} heading`;
    case "list":
      return atom.ordered === undefined
        ? "a list"
        : `a ${atom.ordered ? "numbered" : "bullet"} list`;
    case "table": {
      const cols = Object.keys(atom.columns ?? {});
      return cols.length === 0 ? "a table" : `a table with the columns ${cols.join(", ")}`;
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

export const readAsNested = (node: Node): boolean => isElement(node) && nestedNodes.has(node);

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
  for (const [index, node] of nodes.entries()) {
    const schema = schemaOf(atom) ?? schemas?.find((one) => one.name === blockName(node));
    if (!isElement(node) || !schema) continue;
    nestedNodes.add(node);
    const block = componentOf(node);
    const line = lineOf(node) ?? block.line;
    const children = childrenOf(node).filter(
      (c) =>
        alertOf(node) === undefined || !(typeOf(c) === "paragraph" && childrenOf(c).length === 0),
    );
    const inner = readBlock(
      schema,
      { ...block, name: schema.name, children, ...(line !== undefined && { line }) },
      partial,
      true,
      schemas && schema.name,
    );
    if (inner.issues.length > 0) {
      const name = schemas
        ? `${place.words} item ${index + 1} (${schema.name})`
        : many
          ? `${schema.name} ${index + 1}`
          : schema.name;
      forwardIssues(inner.issues, [...place.path, ...(many ? [index] : [])], name, node, emit);
    }
    pending ||= inner.pending.length > 0;
    kept.push(inner.output);
  }
  return { value: many ? kept : kept[0], whole: true, pending };
}

function readTable(atom: AtomView, node: Node, place: Place, emit: Emit): Read | undefined {
  const cells = (row: Node | undefined) =>
    row ? childrenOf(row).filter((c) => typeOf(c) === "cell") : [];
  const rows = rowsOf(node);
  const written = cells(rows[0]).map((c) => plainText(inlineOf(c)).trim());
  const headers = written.map((t) => t.toLowerCase());

  const columns: [string, AtomView, number][] = [];
  let sound = true;
  for (const [key, part] of Object.entries(atom.columns ?? {})) {
    const viewed = view(part);
    const index = headers.indexOf(key.toLowerCase());
    if (index < 0 && !viewed.optional) {
      sound = false;
      emit(
        "fragment-invalid",
        at(place, key, `${place.words}, column ${key}`),
        `the table has no ${quoted(key)} column.`,
        "Add a column with that header.",
      );
    } else columns.push([key, viewed, index]);
  }
  if (!sound) return undefined;

  const free = atom.rest ? view(atom.rest) : undefined;
  const others: [number, string][] = [];
  if (free) {
    const named = new Set(columns.map(([, , i]) => i));
    for (const [i, header] of written.entries()) {
      if (named.has(i)) continue;
      const colPlace = at(
        at(place, "headers", place.words),
        i,
        `${place.words}, column ${i + 1}`,
        rows[0],
      );
      if (header === "") {
        emit(
          "fragment-invalid",
          colPlace,
          "the column has no header.",
          "Name it in the first row.",
        );
        sound = false;
      } else if (written.indexOf(header) !== i) {
        emit(
          "fragment-invalid",
          colPlace,
          `the table has two columns named ${quoted(header)}.`,
          "Give each column its own header.",
          header,
        );
        sound = false;
      } else others.push([i, header]);
    }
    if (!sound) return undefined;
  }

  const kept: Record<string, unknown>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    const rowCells = cells(row);
    const rowLine = lineOf(row) ?? place.line;
    const out: Record<string, unknown> = {};
    let valid = true;
    const readCell = (
      part: AtomView,
      i: number,
      key: string,
      skipEmpty: boolean,
      target: Record<string, unknown>,
    ) => {
      const cell = i >= 0 ? rowCells[i] : undefined;
      if (!cell) {
        if (part.fallback !== undefined) target[key] = part.fallback;
        return;
      }
      const inline = inlineOf(cell);
      const trimmed = skipEmpty ? plainText(inline).trim() : undefined;
      if (trimmed === "" && !(part.type === "image" && sole(inline, "image"))) {
        if (part.fallback !== undefined) target[key] = part.fallback;
        return;
      }
      const cellPlace: Place = {
        path: [...place.path, r - 1, key],
        words: `${place.words} row ${r}, ${key}`,
        node: place.node,
        line: rowLine,
      };
      const value = readPart(part, inline, cellPlace, emit, trimmed);
      if (value === undefined) valid = false;
      else target[key] = value;
    };
    for (const [key, part, i] of columns) readCell(part, i, key, part.optional === true, out);
    if (free) {
      const rest: Record<string, unknown> = {};
      for (const [i, header] of others) readCell(free, i, header, true, rest);
      out.rest = rest;
    }
    if (valid) kept.push(out);
  }
  const whole = kept.length === Math.max(rows.length - 1, 0);
  return free ? { value: { headers: written, rows: kept }, whole } : { value: kept, whole };
}

function readFragments(shape: Shape, children: readonly Node[], state: State): void {
  const slots = shape.slots;
  if (!slots?.length)
    return claim(shape.fragments, shape.sections, undefined, children, true, state);
  const all = Object.entries(shape.fragments ?? {});
  const ownFragments = Object.fromEntries(all.filter(([k]) => !slots.includes(k)));
  const slotEntries = all.filter(([k]) => slots.includes(k));
  const found = slotEntries.map(([k]) => children.find((c) => slotOf(c) === k));
  const outside = children.filter((c) => !found.includes(c));
  const last = children.at(-1);
  claim(ownFragments, shape.sections, undefined, outside, outside.at(-1) === last, state);
  for (const [i, [key, one]] of slotEntries.entries()) {
    const slot = found[i];
    claim(
      { [key]: one },
      undefined,
      key,
      slot ? childrenOf(slot) : [],
      slot !== undefined && slot === last,
      state,
    );
  }
}

function grouped(
  fragments: NonNullable<Shape["fragments"]>,
  keys: readonly string[],
  children: readonly Node[],
): { nodes: Node[]; owners: Map<Node, string> } {
  const wantedSections = keys.flatMap((key) => {
    const f = own(fragments, key);
    const atom = f && view(f);
    const schema = atom?.schema;
    if (!schema) return [];
    const heading = Object.values(schema.fragments)
      .map(view)
      .find((one) => one.type === "heading");
    return [{ key, schema, heading, depth: sectionDepth(schema), every: atom.type === "array" }];
  });
  const filled = new Set<string>();
  const reads = (heading: AtomView | undefined, node: Node) => {
    const read = heading && readFragment(heading, node, ROOT, quiet);
    return read !== undefined && heading !== undefined && runPipe(heading, read.value, ROOT, quiet);
  };
  const nodes: Node[] = [];
  const owners = new Map<Node, string>();
  let open: Element | undefined;
  let openDepth = 0;
  for (const child of children) {
    const depth = depthOf(child);
    if (depth !== undefined && (!open || depth <= openDepth)) {
      const same = wantedSections.filter((o) => o.depth === depth);
      const taker =
        same.find((o) => !o.every && !filled.has(o.key) && reads(o.heading, child)) ??
        same.find((o) => o.every);
      const start = lineOf(child);
      open = taker && [taker.schema.name, start === undefined ? {} : { $: { start } }];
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
  { output, partial, pending, getContext, issues }: State,
): void {
  const fragments = Object.entries(shapeFragments ?? {}).map(([n, f]) => [n, view(f)] as const);
  const claimers = fragments.map(([, a]) => (a.type === "array" && a.item ? view(a.item) : a));
  const kinds = claimers.map((a) =>
    a.type === "richText"
      ? ""
      : a.schema || a.ref !== undefined || a.schemas
        ? `block ${nestedOf(a)
            .map((o) => o.name)
            .join(" ")}`
        : a.type,
  );
  const sided = kinds.map((k) => k !== "" && kinds.indexOf(k) !== kinds.lastIndexOf(k));
  const hasSided = sided.includes(true);
  const late = (i: number) => (sided[i] ? 2 : 0) + (claimers[i]?.type === "paragraph" ? 1 : 0);
  const order = kinds.flatMap((k, i) => (k ? [i] : [])).toSorted((a, b) => late(a) - late(b));
  const specific = claimers.filter((a) => a.type === "link" || a.type === "image");
  const restAtom = claimers.find((a) => a.type === "richText");
  const hasRest = restAtom !== undefined;
  const allowed = restAtom?.blocks;

  let children = hasRest ? given : blockChildren(given);
  let owners: Map<Node, string> | undefined;
  if (shapeFragments && sections?.length)
    ({ nodes: children, owners } = grouped(shapeFragments, sections, children));
  const behind = (n: Node): readonly Node[] => (owners?.has(n) ? childrenOf(n) : [n]);

  const claimed = new Map<string, Node>();
  const nested = new Map<string, Node[]>();
  const taken = new Set<number>();
  const spans = new Map<number, [number, number]>();
  let needFallback = false;

  for (const exact of [true, false]) {
    if (!exact && (!needFallback || taken.size === children.length)) break;
    for (const index of order) {
      const [name, atom] = fragments[index]!;
      const every = atom.type === "array";
      if (!exact && (every || atom.optional || claimed.has(name))) continue;
      const by = claimers[index]!;
      const sectioned = sections?.includes(name) === true;
      let low = 0;
      let high = children.length;
      if (hasSided && sided[index] && !sectioned) {
        for (const [other, [first, last]] of spans) {
          if (kinds[other] === kinds[index]) continue;
          if (other < index) low = Math.max(low, last + 1);
          else high = Math.min(high, first);
        }
      }
      const all: Node[] | undefined = every ? [] : undefined;
      for (let i = low; i < high; i++) {
        if (taken.has(i)) continue;
        const child = children[i]!;
        const owner = owners?.get(child);
        if (owner === undefined ? sectioned || !matches(by, child, exact) : owner !== name)
          continue;
        if (exact && by.type === "paragraph" && specific.some((one) => matches(one, child, true)))
          continue;
        taken.add(i);
        if (hasSided) spans.set(index, [spans.get(index)?.[0] ?? i, i]);
        if (!all) {
          claimed.set(name, child);
          break;
        }
        all.push(child);
      }
      if (all) nested.set(name, all);
      else if (!atom.optional && !claimed.has(name)) needFallback = true;
    }
  }

  const last = ends ? children.at(-1) : undefined;
  const left = children.filter((_, i) => !taken.has(i));
  const unknown = allowed
    ? left.filter((n) => typeOf(n) === "block" && !allowed.includes(blockName(n) ?? ""))
    : [];
  const kept = unknown.length > 0 ? left.filter((n) => !unknown.includes(n)) : left;

  if (fragments.length > 0) {
    const map = new Map(
      fragments.map(([name, atom]) => [
        name,
        atom.type === "richText"
          ? kept
          : (nested.get(name) ?? (claimed.has(name) ? [claimed.get(name)!] : [])).flatMap(behind),
      ]),
    );
    const before = claims.get(output);
    claims.set(output, before ? new Map([...before, ...map]) : map);
  }

  for (const [index, [name, atom]] of fragments.entries()) {
    const blocks = nested.get(name);
    const node = atom.type === "array" ? blocks?.at(-1) : claimed.get(name);
    const place: Place = { path: [name], words: name, node };
    const found: Issue[] = [];
    const emit: Emit = (code, where, problem, fix, received, more) => {
      found.push(issue(getContext(), code, where, problem, fix, received, more));
    };

    let read: Read | undefined;
    if (atom.type === "richText") {
      if (unknown.length > 0) {
        const names = [
          ...fragments.flatMap(([, o]) => nestedOf(o).map((s) => s.name)),
          ...(allowed ?? []),
        ];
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
                : `Remove it, or use ${names.length === 1 ? `the ${names[0]} block` : `one of the blocks ${names.join(", ")}`}.`,
            written,
            { node: nodePart(one) },
          );
        }
      }
      // SAFETY: `~richText` marks a validated node list as `RichText` at runtime.
      const richValue = Object.defineProperty(kept, "~richText", { value: true }) as Node[] & {
        "~richText": true;
      };
      read = { value: richValue, whole: true };
    } else if (atom.type === "array" && atom.item) {
      read = readEvery(view(atom.item), blocks ?? [], place, emit);
    } else if (atom.type === "array" || (atom.type === "block" && node)) {
      const inner = readNested(
        atom,
        node && atom.type === "block" ? [node] : (blocks ?? []),
        place,
        partial,
        (...p) => {
          emit(...p);
          const emitted = found.at(-1);
          if (emitted) deep.add(emitted);
        },
      );
      if (inner.pending && !pending.includes(name)) pending.push(name);
      read = inner;
    } else if (node) {
      read = readFragment(atom, node, place, emit);
    } else {
      if (atom.optional) {
        if (atom.fallback !== undefined) output[name] = atom.fallback;
      } else if (partial) pending.push(name);
      else {
        const there = ([other]: readonly [string, AtomView]) => claimed.has(other);
        const before = fragments.slice(0, index).findLast(there);
        const beside = before ?? fragments.slice(index + 1).find(there);
        const where = beside ? ` ${before ? "after" : "before"} the ${kindName(beside[1])}` : "";
        const what =
          beside && kindName(beside[1]) === kindName(atom)
            ? wanted(atom).replace(/^an? /, "another ")
            : wanted(atom);
        const { fix, rule } = ownMissing(atom);
        const depth =
          sections?.includes(name) && atom.schema ? sectionDepth(atom.schema) : undefined;
        issues.push(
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
    const held =
      partial && found.length > 0 && (atom.type === "richText" ? left.at(-1) : node) === last;
    if (held) pending.push(name);
    else issues.push(...found);
    if (read && read.value !== undefined && (passed || held || !read.whole))
      output[name] = read.value;
  }

  if (hasRest) return;
  for (const node of left) {
    if (partial && node === last) continue;
    issues.push(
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

type KeyOf<O> = O extends unknown ? keyof O & string : never;

export function nodesOf<O extends object>(output: O, key: KeyOf<O>): Nodes {
  return claims.get(output)?.get(key) ?? [];
}
