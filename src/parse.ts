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
  lineAt,
  type Context,
  type Place,
} from "./issues.ts";
import {
  byFragment,
  nameOf,
  nestedOf,
  schemaOf,
  sectionHeading,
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
import { entriesOf, isRecord, own, UNREADABLE } from "./attrs.ts";
import {
  alertOf,
  besideText,
  blockChildren,
  componentOf,
  checkedOf,
  childrenOf,
  codeOf,
  countWords,
  inlineOf,
  isElement,
  languageOf,
  lineOf,
  plainText,
  rowsOf,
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
const ENDS_SENTENCE = /[.!?]$/;
const HAS_SPACE = /\s/;
const URL_SCHEME = /^([a-z][a-z0-9+.-]*):/i;
function fieldPlace(key: string, node?: Node): Place {
  return { path: [key], words: key, node };
}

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
): { output: Record<string, unknown>; issues: Issue[]; pending: string[] } {
  const { output, issues, pending, context } = read(schema, input, partial, false);
  if (!context) return { output, issues: [], pending };
  return {
    output,
    issues: issues.map(([code, place, ...details]) =>
      issue(context, code, locationOf(place), ...details),
    ),
    pending,
  };
}

// A block only knows its own part of the path. Join the parts once, after the outer block
// has ordered the findings and set aside any that belong to unfinished content.
function locationOf(place: Place): Place {
  if (!place.inner) return place;
  const path = [...place.path];
  const words = [place.words];
  for (let child: Place | undefined = place.inner; child; child = child.inner) {
    for (const key of child.path) path.push(key);
    if (child.words) words.push(child.words);
  }
  return { path, words: words.join(", "), line: place.line, node: place.node };
}

type Finding = Parameters<Emit>;

function read(
  schema: BlockSchema,
  input: unknown,
  partial: boolean,
  isNested: boolean,
  tag?: string,
) {
  const outer = reading;
  const source = isRecord(input) ? input : undefined;
  // A nested block has no file of its own: it is in its parent's.
  const file = typeof source?.file === "string" ? source.file : undefined;
  reading = file ?? outer;
  try {
    return within(schema, () => {
      // A block can come from an adapter outside this package or from a model's half-written output,
      // so its shape is checked once here and the readers below trust it.
      const props = entriesOf(source?.props);
      // SAFETY: nested blocks already came through soundNodes. Front matter only needs nodes for its label.
      const children =
        schema.type !== "block"
          ? []
          : isNested && Array.isArray(source?.children)
            ? (source.children as Node[])
            : soundNodes(source?.children);
      const issues: Finding[] = [];
      const pending: string[] = [];
      // An item of `array([A, B])` says which of the blocks it is.
      const output: Record<string, unknown> = tag === undefined ? {} : { block: tag };
      const emit: Emit = (...finding) => {
        issues.push(finding);
      };
      const state = { output, partial, pending, issues, emit };
      const shape = pickShape(schema, props, children, state);
      if (shape) {
        readProps(shape, props, source, state);
        if (schema.type === "block") readFragments(shape, children, state);
        // While a model is still writing, the key a check reads may be a token away.
        // Taken before the first check, so every check runs whatever the others found. What is wrong
        // inside a nested block is refused there, key by key, and not here.
        if (issues.length > 0) {
          const keys = issues.filter((one) => !deep.has(one)).map(([, place]) => place.path[0]);
          refused.set(output, new Set(keys));
        }
        if (pending.length === 0) runChecks(schema, shape, output, emit);
      }
      const context: Context | undefined =
        isNested || !issues.length
          ? undefined
          : {
              name: schema.name,
              label: labelOf(
                schema.type === "block" ? children : soundNodes(source?.children),
                props.get("title"),
              ),
              file,
              line: typeof source?.line === "number" ? source.line : undefined,
            };
      return { output, issues, pending, context };
    });
  } finally {
    reading = outer;
  }
}

function pickShape(
  schema: BlockSchema,
  props: ReadonlyMap<string, unknown>,
  children: Nodes,
  { partial, pending, emit }: ReadState,
): Shape | undefined {
  if (!schema.variant) return schema;
  const { key, shapes } = schema.variant;
  if (byFragment(schema.variant)) {
    // The first shape whose fragment finds its node, else the first one without that fragment.
    return (
      shapes.find((shape) => {
        const fragment = shape.fragments?.[key];
        return (
          fragment !== undefined && children.some((child) => matches(view(fragment), child, true))
        );
      }) ??
      shapes.find((shape) => !shape.fragments?.[key]) ??
      shapes[0]
    );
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
    fieldPlace(key),
    value === undefined ? "the prop is missing." : `${quoted(value)} matches no variant.`,
    `Write ${all}.`,
    value,
  );
  return undefined;
}

/** The `missing` of a pipe: the sentence and the rule of the issue when the value is missing. */
function ownMissing(atom: AtomView): { fix?: string; rule?: string } {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  const own = actions.find((action) => action.type === "missing");
  return { fix: typeof own?.fix === "string" ? own.fix : undefined, rule: own?.id };
}

function readProps(
  shape: Shape,
  props: ReadonlyMap<string, unknown>,
  source: Record<string, unknown> | undefined,
  { output, partial, pending, emit, issues }: ReadState,
): void {
  const known = shape.props ?? {};
  const invalid = (key: string, problem: string, fix: string) =>
    emit("prop-invalid", fieldPlace(key), problem, fix);
  const unbound = entriesOf(source?.unbound);
  const unsafe = entriesOf(source?.unsafe);
  const bound = entriesOf(source?.bound);
  const written = Array.isArray(source?.written) ? source.written.map(String) : undefined;
  const missing = (key: string, atom?: AtomView): void => {
    if (partial) {
      pending.push(key);
      return;
    }
    const { fix, rule } = atom ? ownMissing(atom) : {};
    emit("prop-missing", fieldPlace(key), "the prop is missing.", fix ?? ADD_PROP, undefined, {
      rule,
    });
  };

  for (const [key, path] of unbound) {
    // A binding that names nothing would render as its own path, or as nothing at all.
    emit(
      "prop-unbound",
      fieldPlace(key),
      `\`:${key}\` points at ${String(path)}, which is not in the data.`,
      `Fix the path, or write ${key}="…" with the value.`,
      path,
    );
  }

  for (const [key, value] of unsafe) {
    // Without the adapter's note of how it was written, the value came from a binding.
    const fixed = written?.includes(key) === true && !written.includes(`:${key}`);
    // The adapter left the value out, as a page would, so the prop reads what else was written.
    emit(
      "prop-unsafe",
      fieldPlace(key),
      `\`${fixed ? "" : ":"}${key}\` ${fixed ? "is" : "gives"} ${quoted(value)}, which Comark leaves out as unsafe.`,
      `${fixed ? "Write" : "Bind"} an http or https URL, or a path.`,
      value,
    );
  }

  for (const [key, prop] of Object.entries(known)) {
    const raw = props.get(key);
    // Refused and written nowhere else: that issue says it, and the prop is not also missing.
    if (unbound.has(key) || (unsafe.has(key) && raw === undefined)) continue;
    if (raw === UNREADABLE) {
      invalid(key, "its value cannot be read.", "Write the value in the block.");
      continue;
    }
    if (isStandardSchema(prop)) {
      let result: ReturnType<StandardSchemaV1["~standard"]["validate"]> | undefined;
      try {
        result = prop["~standard"].validate(raw);
      } catch {
        // Another library's validator met an unreadable value such as a revoked proxy.
      }
      if (result === undefined) {
        invalid(key, "its validator threw.", "Write a value the validator can read.");
      } else if (isPromiseLike(result)) {
        invalid(
          key,
          "its validator is async, and a block is read in one go.",
          "Use a validator that is not async.",
        );
      } else if (result.issues) {
        const [first] = result.issues;
        const reason = first?.message ?? "the validator refused it";
        if (raw === undefined) missing(key);
        else {
          const inner = inside(fieldPlace(key), raw, first?.path ?? []);
          const end = ENDS_SENTENCE.test(reason) ? reason : `${reason}.`;
          emit(
            "prop-invalid",
            inner.place,
            inner.value === undefined
              ? end
              : `${kindOf(inner.value) ?? quoted(inner.value)} is not valid: ${end}`,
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
      else if (runPipe(atom, [], fieldPlace(key), partial ? quiet : emit)) {
        output[key] = [];
      } else if (partial) pending.push(key);
      continue;
    }
    if (atom.type === "bound" && !bound.has(key)) {
      emit(
        "prop-literal",
        fieldPlace(key),
        `${quoted(raw)} is written as a value, and the prop takes a binding.`,
        `Write :${key}="…" with a path into the data, such as frontmatter.${key}.`,
        raw,
      );
      continue;
    }
    const value = readScalar(atom, raw, fieldPlace(key), emit, "prop-invalid");
    if (value !== undefined) output[key] = value;
  }

  if (shape.loose !== true) {
    const names = Object.keys(known);
    for (const key of props.keys()) {
      if (Object.hasOwn(known, key) || PASS_THROUGH.test(key)) continue;
      const near = nearest(key, names);
      emit(
        "prop-unknown",
        fieldPlace(key),
        names.length === 0 ? "the block takes no props." : "the block has no such prop.",
        names.length === 0
          ? "Remove it."
          : near === undefined
            ? `Remove it, or use one of ${names.join(", ")}.`
            : `Did you mean \`${near}\`?`,
      );
    }
  }

  if (issues.length < 2) return;
  // A prop that is not written, which can only be missing, comes after the written ones.
  const order = written?.map((name) => name.replace(/^:/, "")) ?? [
    ...props.keys(),
    ...unbound.keys(),
    ...unsafe.keys(),
  ];
  const ranks = new Map<string, number>();
  for (const [index, name] of order.entries()) {
    // A prop can be there twice, as `to` beside `:to`: it is where it was first written.
    if (!ranks.has(name)) ranks.set(name, index);
  }
  const rank = ([, { path }]: Finding): number => ranks.get(String(path[0])) ?? order.length;
  // `sort` is stable, so the issues of one prop, and the missing props, keep the order they were found in.
  issues.sort((a, b) => rank(a) - rank(b));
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

function readScalar(
  atom: AtomView,
  raw: unknown,
  place: Place,
  emit: Emit,
  code: "prop-invalid" | "fragment-invalid",
): unknown {
  const value = parse();
  return value !== undefined &&
    runPipe(atom, value, place, emit, typeof raw === "string" ? raw : undefined)
    ? value
    : undefined;

  function parse(): unknown {
    // A rich text prop: the nodes an adapter parsed, or the string as one text node.
    if (atom.type === "string" || atom.type === "richText") {
      if (typeof raw === "string") {
        if (atom.type === "string") return raw;
        return raw === "" ? [] : [raw];
      }
      if (atom.type === "richText" && Array.isArray(raw)) {
        const nodes = soundNodes(raw);
        if (nodes.length === raw.length) return nodes;
      }
      if (raw === true) emit(code, place, "it has no value.", "Write one after it.");
      else if (kindOf(raw))
        emit(code, place, `it is ${kindOf(raw)}, not text.`, "Write one line of text.", raw);
      else emit(code, place, `${quoted(raw)} is not text.`, "Put it in quotes.", raw);
      return undefined;
    }
    if (atom.type === "flag" || atom.type === "boolean") {
      if (raw === true || raw === "true") return true;
      // Written off, as in `log="false"`, the flag is off.
      if (raw === false || raw === "false") return false;
      if (atom.of) return readScalar(view(atom.of), raw, place, emit, code);
      emit(code, place, `${quoted(raw)} is neither true nor false.`, "Write true or false.", raw);
      return undefined;
    }
    if (atom.type === "array" && atom.item) return readItems(view(atom.item));
    // Whether it was written as a binding is the block's to say; the value it gave is read here.
    if (atom.type === "bound")
      return atom.of ? readScalar(view(atom.of), raw, place, emit, code) : raw;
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
    const options = atom.options ?? [];
    if (typeof raw === "string" && options.includes(raw)) return raw;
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

  // An item with an issue leaves the whole prop out.
  function readItems(item: AtomView): unknown[] | undefined {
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
    for (let index = 0; index < raw.length; index++) {
      const where = at(place, index, `${place.words} item ${index + 1}`);
      const value = readScalar(item, raw[index], where, emit, code);
      if (value !== undefined) kept.push(value);
    }
    return kept.length === raw.length ? kept : undefined;
  }
}

// What a person writes for a number: digits, with a sign or a fraction. `Number()` would also read
// `0x10`, `1e3` and `Infinity`, which a check after it could not tell from what was meant.
const DECIMAL = /^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/;

function readPart(
  atom: AtomView,
  nodes: Nodes,
  place: Place,
  emit: Emit,
  precomputedText?: string,
): unknown {
  let value: unknown;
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
    const raw = precomputedText ?? plainText(nodes).trim();
    return readScalar(atom, raw, place, emit, "fragment-invalid");
  }
  return value !== undefined && runPipe(atom, value, place, emit) ? value : undefined;
}

function readEntry(atom: AtomView, nodes: Nodes, place: Place, emit: Emit): unknown {
  const parts = Object.entries(atom.shape ?? {});
  const separator = atom.separator ?? ":";
  // Only text at the top level splits, so a colon inside a link or bold text stays in its piece.
  const pieces: Node[][] = [[]];
  for (const node of nodes) {
    let current = node;
    while (pieces.length < parts.length && typeof current === "string") {
      const index = current.indexOf(separator);
      if (index < 0) break;
      pieces.at(-1)!.push(current.slice(0, index));
      pieces.push([]);
      current = current.slice(index + separator.length);
    }
    pieces.at(-1)!.push(current);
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
  for (const action of atom.pipe ?? []) {
    if (!act(atom, action, value, place, emit, raw)) passed = false;
  }
  return passed;
}

function act(
  owner: AtomView | Shape,
  action: ActionView,
  value: unknown,
  place: Place,
  emit: Emit,
  raw?: string,
): boolean {
  if (action.type !== "check") {
    const problem = limitOf(action, value);
    if (!problem) return true;
    const [code, reason, fix, received] = problem;
    emit(code, place, reason, fix, received, { rule: action.id });
    return false;
  }
  try {
    // SAFETY: `pipe` binds the check to the schema that produced this value.
    const result = action.check?.(value as never, {
      ...(raw !== undefined && { raw }),
      ...(reading !== undefined && { file: reading }),
    });
    const found: readonly CheckIssue[] =
      result === false ? [{}] : Array.isArray(result) ? result : [];
    if (!found.length) return true;
    // SAFETY: `pipe` types the path callback for the same value as the check.
    const fallback = typeof action.path === "function" ? action.path(value as never) : action.path;
    const problems = found.map((one) => ({
      path: one.path ?? fallback,
      fix: one.fix ?? fixOf(action, value),
      // What a check on a prop or on text was given is what was refused. A list or a whole output
      // is no value anyone wrote, so its check names one itself.
      received: one.received ?? (typeof value === "object" ? undefined : value),
      rule: one.id ?? action.id,
    }));
    for (const { path, fix, received, rule } of problems) {
      const where = path
        ? { ...place, path: [...place.path, ...path], words: below(owner, place.words, path) }
        : place;
      emit("check", where, "", fix, received, { rule });
    }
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
  }
  return false;
}

// What the output of a block throws when a check reads a key that did not parse.
const UNREAD = new Error("A block check read a key that has an issue.");
// The keys of each output that have an issue, and the issues that came from inside a nested block.
const refused = new WeakMap<object, ReadonlySet<unknown>>();
const deep = new WeakSet<Finding>();

// `seen` keeps what was given for each value, so a check that reads `rows` once per row does not look
// through every row each time. Each run of the checks has its own.
function guard(value: unknown, seen = new Map<object, unknown>()): unknown {
  if (typeof value !== "object" || value === null) return value;
  const known = seen.get(value);
  if (known !== undefined) return known;
  const failed = refused.get(value);
  const sound = !failed && !(Array.isArray(value) && value.some((item) => refused.has(item)));
  const guarded = sound
    ? value
    : new Proxy(value, {
        get(target, key, receiver): unknown {
          if (typeof key === "string" && failed?.has(key)) throw UNREAD;
          return guard(Reflect.get(target, key, receiver), seen);
        },
      });
  seen.set(value, guarded);
  return guarded;
}

function runChecks(
  schema: BlockSchema,
  shape: Shape,
  output: Record<string, unknown>,
  emit: Emit,
): void {
  // The checks of the shape a variant read, then the block's. A path is told by that shape's fragments.
  const actions = [...(shape === schema ? [] : (shape.pipe ?? [])), ...(schema.pipe ?? [])];
  if (!actions.length) return;
  const guarded = guard(output);
  for (const action of actions) act(shape, action, guarded, ROOT, emit);
}

/**
 * A path under a place in the words the readers use for it: `stats item 2`, `data row 3, before`,
 * `route 2, label`. On a block the first key names the fragment that says what a number counts.
 */
function below(owner: AtomView | Shape, start: string, path: readonly (string | number)[]): string {
  const [first] = path;
  let atom: AtomView | undefined;
  if ("kind" in owner && owner.kind !== "block") atom = owner;
  else if ("fragments" in owner && typeof first === "string") {
    const named = own(owner.fragments, first);
    atom = named && view(named);
  }
  let words = start;
  for (const key of path) {
    if (typeof key === "string") {
      words = words ? `${words}, ${key}` : key;
    } else {
      const unit =
        atom?.type === "list" || atom?.type === "array"
          ? "item "
          : atom?.type === "table"
            ? "row "
            : "";
      words =
        atom && nameOf(atom) ? `${nameOf(atom)} ${key + 1}` : `${words} ${unit}${key + 1}`.trim();
      // Only the first number counts items, rows or nested blocks; what is under it has no name here.
      atom = undefined;
    }
  }
  return words;
}

function fixOf(action: ActionView, value: unknown): string {
  // SAFETY: `regex` and `check` type a fix function for the value of their atom.
  return typeof action.fix === "function" ? action.fix(value as never) : (action.fix ?? "");
}

type Problem = [code: IssueCode, problem: string, fix: string, received?: unknown];

function limitOf(action: ActionView, value: unknown): Problem | undefined {
  const limit = action.value ?? 0;
  switch (action.type) {
    case "minLength":
    case "maxLength": {
      // `pipe` types these two for a string or a list, and nothing else has a length to check.
      if (typeof value !== "string" && !Array.isArray(value)) return undefined;
      const size = value.length;
      const minimum = action.type === "minLength";
      if (minimum ? size >= limit : size <= limit) return undefined;
      const has = `it has ${plural(size, typeof value === "string" ? "character" : "item")}`;
      return minimum
        ? ["too-short", `${has} and needs at least ${limit}.`, `Add ${limit - size} more.`]
        : ["too-long", `${has} and the limit is ${limit}.`, `Remove ${size - limit}.`];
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
      // `search` ignores `lastIndex`, so regexes with `g` behave consistently.
      return action.regex && String(value).search(action.regex) < 0
        ? ["regex", `${quoted(value)} does not match.`, fixOf(action, value), value]
        : undefined;
    case "url":
      return isSafeUrl(String(value))
        ? undefined
        : [
            "url",
            `${quoted(value)} is not a link a page can use.`,
            "Write an http, https or mailto URL, or a path.",
            value,
          ];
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

function isSafeUrl(value: string): boolean {
  // A browser drops tabs and line breaks inside a scheme, so `java\tscript:` is refused with them.
  if (value === "" || HAS_SPACE.test(value) || value.startsWith("//")) return false;
  const scheme = URL_SCHEME.exec(value)?.[1]?.toLowerCase();
  return scheme === undefined || scheme === "http" || scheme === "https" || scheme === "mailto";
}

/** The one image or link that some inline content holds and nothing else, blank text aside. */
function sole(nodes: Nodes, type: NodeType): Element | undefined {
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
  if (atom.type === "image" || atom.type === "link") {
    return type === "paragraph" && sole(childrenOf(node), atom.type) !== undefined;
  }
  if (atom.type === "block" || atom.type === "array") {
    if (type !== "block") return false;
    const name = blockName(node);
    return atom.schemas ? atom.schemas.some((one) => one.name === name) : name === nameOf(atom);
  }
  return type === atom.type && (!exact || !wrongOption(atom, node));
}

/** Every node an `array` of a fragment claimed, each read as that fragment with its own limits. */
function readEvery(item: AtomView, nodes: Nodes, place: Place, emit: Emit, list = false): Read {
  const kept: unknown[] = [];
  let whole = true;
  for (const [index, node] of nodes.entries()) {
    const words = `${place.words} item ${index + 1}`;
    const inner: Place = list
      ? at(place, index, words, node)
      : { path: [...place.path, index], words, node };
    if (list) {
      // An item is read as its one paragraph, so what follows it would be lost without a word.
      for (const extra of besideText(node)) {
        emit(
          "content-unexpected",
          { ...inner, line: lineOf(extra) ?? inner.line },
          `${describeNode(extra)} is inside the item, which takes one paragraph.`,
          "Move it out of the list.",
          undefined,
          { node: nodePart(extra) },
        );
      }
      const value = readPart(item, inlineOf(node), inner, emit);
      if (value === undefined) whole = false;
      else kept.push(value);
      continue;
    }
    const read = readFragment(item, node, inner, emit);
    const sound = read?.whole === true && runPipe(item, read.value, inner, emit);
    whole &&= sound;
    // As a fragment alone does, a list or a table keeps the items and rows that read.
    if (read && (sound || !read.whole)) kept.push(read.value);
  }
  return { value: kept, whole };
}

function readFragment(atom: AtomView, node: Node, place: Place, emit: Emit): Read | undefined {
  const error = wrongOption(atom, node);
  if (error) {
    emit("fragment-invalid", place, ...error);
    return undefined;
  }
  if (atom.part) {
    const part = view(atom.part);
    if (atom.type !== "list") {
      const value = readPart(part, inlineOf(node), place, emit);
      return value === undefined ? undefined : { value, whole: true };
    }
    const items = childrenOf(node).filter((child) => typeOf(child) === "item");
    const schema = schemaOf(part);
    return schema
      ? readNested(atom, items, place, false, emit, schema)
      : readEvery(part, items, place, emit, true);
  }
  if (atom.type === "table") return readTable(atom, node, place, emit);
  if (atom.type === "code" && isElement(node)) return { value: codeOf(node), whole: true };
  if (atom.type === "image" || atom.type === "link") {
    const inner = sole(childrenOf(node), atom.type);
    return inner && { value: figure(atom.type, inner), whole: true };
  }
  return { value: childrenOf(node), whole: true };
}

/** A task box is the prop `checked`, so leave it out of the item's content. */
function itemInput(item: Node, boxed: boolean) {
  const checked = checkedOf(item);
  const text = inlineOf(item);
  return {
    props: boxed && checked !== undefined ? { checked } : {},
    children:
      checked === undefined
        ? childrenOf(item)
        : [...(text.length ? [["p", {}, ...text]] : []), ...besideText(item)],
    line: lineOf(item),
  };
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

type OptionError = [problem: string, fix: string, received?: unknown];
const fragmentOptions = {
  heading({ depth }, node) {
    if (depth !== undefined && depthOf(node) !== depth)
      return [
        `the heading is level ${String(depthOf(node))}.`,
        `Write it with ${"#".repeat(depth)}.`,
      ];
  },
  list({ ordered }, node) {
    if (ordered !== undefined && (tagOf(node) === "ol") !== ordered)
      return ordered
        ? ["the list has bullets.", "Number its items, as in 1. and 2."]
        : ["the list is numbered.", "Start each item with a dash."];
  },
  code({ lang }, node) {
    if (!lang || !isElement(node)) return;
    const written = languageOf(node);
    if (written === undefined || !lang.includes(written))
      return [
        `the code block ${typeof written === "string" ? `is ${quoted(written)}` : "names no language"}.`,
        `Open it with \`\`\`${lang[0] ?? ""}.`,
        written,
      ];
  },
} satisfies Record<string, (atom: AtomView, node: Node) => OptionError | undefined>;

function wrongOption(atom: AtomView, node: Node): OptionError | undefined {
  return own(fragmentOptions, atom.type)?.(atom, node);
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
  const block = componentOf(node);
  const line = lineOf(node) ?? block.line;
  // Comark puts an empty paragraph before the list or code an alert opens with: it is no content.
  const children = childrenOf(node).filter(
    (child) => alertOf(node) === undefined || !isEmptyParagraph(child),
  );
  return { ...block, name, children, ...(line !== undefined && { line }) };
}

function isEmptyParagraph(node: Node): boolean {
  return typeOf(node) === "paragraph" && childrenOf(node).length === 0;
}

/** One nested block per node, read by its own schema. Its issues are told from the parent. */
function readNested(
  atom: AtomView,
  nodes: Nodes,
  place: Place,
  partial: boolean,
  emit: Emit,
  item?: BlockSchema,
): Read & { pending: boolean } {
  const { schemas } = atom;
  const kept: unknown[] = [];
  let pending = false;
  let whole = true;
  const many = !!item || atom.type === "array";
  const boxed = item && shapesOf(item).some((shape) => Object.hasOwn(shape.props ?? {}, "checked"));
  for (const [index, node] of nodes.entries()) {
    if (!isElement(node)) continue;
    const schema = item ?? schemaOf(atom) ?? schemas?.find((one) => one.name === blockName(node));
    if (!schema) continue;
    if (!item) nested.add(node);
    const input = item ? itemInput(node, !!boxed) : blockInput(node, schema.name);
    const inner = read(schema, input, partial, true, schemas && schema.name);
    // Among blocks of several names the number is the item's, and the name says which block it is.
    const name =
      item || schemas
        ? `${place.words} item ${index + 1}${schemas ? ` (${schema.name})` : ""}`
        : many
          ? `${schema.name} ${index + 1}`
          : schema.name;
    for (const [code, found, problem, fix, received, more] of inner.issues) {
      // An item has no attribute to add: the box is the one way to write the prop.
      const noBox =
        item &&
        code === "prop-missing" &&
        !found.inner &&
        found.path.length === 1 &&
        fix === ADD_PROP;
      emit(
        code,
        {
          path: many ? [...place.path, index] : place.path,
          words: name,
          node,
          inner: found,
          line: found.line ?? lineAt(found.node) ?? input.line,
        },
        noBox ? "the item has no task box." : problem,
        noBox ? "Start it with [ ] or [x]." : fix,
        received,
        more,
      );
    }
    if (item && inner.issues.length) whole = false;
    pending ||= inner.pending.length > 0;
    // What is valid in a nested block stays, as in any block: its issues say what is not.
    kept.push(inner.output);
  }
  return { value: many ? kept : kept[0], whole, pending };
}

function cellsOf(row: Node | undefined): Nodes {
  return row === undefined ? [] : childrenOf(row).filter((child) => typeOf(child) === "cell");
}

function readTable(atom: AtomView, node: Node, place: Place, emit: Emit): Read | undefined {
  const rows = rowsOf(node, "parse");
  const written = cellsOf(rows[0]).map((cell) => plainText(inlineOf(cell)).trim());
  const headers = written.map((header) => header.toLowerCase());
  const columns: { key: string; part: AtomView; index: number; free?: boolean }[] = [];
  let sound = true;
  for (const [key, column] of Object.entries(atom.columns ?? {})) {
    const part = view(column);
    const index = headers.indexOf(key.toLowerCase());
    if (index < 0 && !part.optional) {
      sound = false;
      emit(
        "fragment-invalid",
        at(place, key, `${place.words}, column ${key}`),
        `the table has no ${quoted(key)} column.`,
        "Add a column with that header.",
      );
    } else {
      columns.push({ key, part, index });
    }
  }
  if (!sound) return undefined;

  // A row keeps the free columns by header, so each needs one of its own.
  if (atom.rest) {
    const part = view(atom.rest);
    const named = new Set(columns.map(({ index }) => index));
    for (const [index, key] of written.entries()) {
      if (named.has(index)) continue;
      if (key && written.indexOf(key) === index) {
        columns.push({ key, part, index, free: true });
        continue;
      }
      sound = false;
      emit(
        "fragment-invalid",
        at(
          at(place, "headers", place.words),
          index,
          `${place.words}, column ${index + 1}`,
          rows[0],
        ),
        key ? `the table has two columns named ${quoted(key)}.` : "the column has no header.",
        key ? "Give each column its own header." : "Name it in the first row.",
        key || undefined,
      );
    }
    if (!sound) return undefined;
  }

  const kept: Record<string, unknown>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    const cells = cellsOf(row);
    const out: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    let valid = true;
    for (const { key, part, index, free } of columns) {
      const cell = cells[index];
      const inline = cell && inlineOf(cell);
      const text = inline && (free || part.optional) ? plainText(inline).trim() : undefined;
      // An empty free cell is a gap. An optional image without alt text still counts as written.
      if (!inline || (text === "" && (free || part.type !== "image" || !sole(inline, "image")))) {
        if (!free && part.fallback !== undefined) out[key] = part.fallback;
        continue;
      }
      const cellPlace: Place = {
        path: [...place.path, r - 1, key],
        words: `${place.words} row ${r}, ${key}`,
        node: place.node,
        line: lineOf(row) ?? place.line,
      };
      const value = readPart(part, inline, cellPlace, emit, text);
      if (value === undefined) valid = false;
      else (free ? rest : out)[key] = value;
    }
    if (atom.rest) out.rest = rest;
    if (valid) kept.push(out);
  }
  const whole = kept.length === Math.max(rows.length - 1, 0);
  return { value: atom.rest ? { headers: written, rows: kept } : kept, whole };
}

interface ReadState {
  output: Record<string, unknown>;
  partial: boolean;
  pending: string[];
  issues: Finding[];
  emit: Emit;
}

type Fragments = NonNullable<Shape["fragments"]>;

/** The fragments of a shape outside its slots, and those of each slot. Built once per shape. */
function layout(shape: Shape) {
  const all = Object.entries(shape.fragments ?? {});
  const slots = new Map<string, Plan>();
  const own = all.filter(([key, fragment]) => {
    if (!shape.slots?.includes(key)) return true;
    slots.set(key, plan({ [key]: fragment }, undefined, key));
    return false;
  });
  return { own: plan(Object.fromEntries(own), shape.sections), slots };
}

const layouts = new WeakMap<Shape, ReturnType<typeof layout>>();

/**
 * The fragments of a shape. One the shape lists in `slots` reads what its `#key` holds, by the
 * same rules as the block's own content, and the others read the nodes outside those slots.
 */
function readFragments(shape: Shape, children: Nodes, state: ReadState): void {
  let plans = layouts.get(shape);
  if (!plans) layouts.set(shape, (plans = layout(shape)));
  const { own, slots } = plans;
  if (!slots.size) return claim(own, children, true, state);
  const found = new Map<string, Node>();
  const outside = children.filter((child) => {
    const key = slotOf(child);
    if (!key || !slots.has(key) || found.has(key)) return true;
    found.set(key, child);
    return false;
  });
  // Only what ends the block may be half-written, so each call is told whether its nodes do.
  const last = children.at(-1);
  claim(own, outside, outside.at(-1) === last, state);
  for (const [key, plan] of slots) {
    const slot = found.get(key);
    claim(plan, slot ? childrenOf(slot) : [], slot !== undefined && slot === last, state);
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

function grouped(wanted: Plan["sections"], children: Nodes) {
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
  { sections, slot, fragments, order, specific, rest }: Plan,
  given: Nodes,
  ends: boolean,
  { output, partial, pending, issues, emit }: ReadState,
): void {
  const allowed = rest?.blocks;
  // A rest takes inline nodes as they are; the other fragments read them as one paragraph.
  let children = rest ? given : blockChildren(given);
  let owners: Owners | undefined;
  if (sections.length) ({ nodes: children, owners } = grouped(sections, children));
  /** The nodes of the source a claimed node stands for: itself, or what its section holds. */
  const behind = (node: Node): Nodes => (owners?.has(node) ? childrenOf(node) : [node]);

  // Two rounds, so a fragment whose options fit claims its node before one that would only report it.
  // Per fragment, the index of the first and of the last node it claimed.
  type Span = { first: number; last: number; nodes: Node[] };
  const claimed = new Map<Field, Span>();
  const taken = new Set<number>();

  for (const exact of [true, false]) {
    if (!exact && taken.size === children.length) break;
    for (const field of order) {
      const { name, atom, by, index, kind, sided, every, sectioned } = field;
      if (!exact && (every || atom.optional || claimed.has(field))) continue;
      // A fragment of sections takes the sections found for it and nothing else, wherever they are.
      let low = 0;
      let high = children.length;
      if (sided && !sectioned) {
        for (const [other, span] of claimed) {
          if (other.kind === kind) continue;
          if (other.index < index) low = Math.max(low, span.last + 1);
          else high = Math.min(high, span.first);
        }
      }
      // Every nested block of the name, so the limits of its `pipe` count them all.
      let span: Span | undefined;
      for (let i = low; i < high; i++) {
        if (taken.has(i)) continue;
        const child = children[i];
        if (!child) continue;
        const owner = owners?.get(child);
        if (owner === undefined ? sectioned || !matches(by, child, exact) : owner !== name)
          continue;
        // A paragraph that holds only a link is the link's, wherever the two are declared.
        if (exact && by.type === "paragraph" && specific.some((one) => matches(one, child, true)))
          continue;
        taken.add(i);
        span ??= { first: i, last: i, nodes: [] };
        span.last = i;
        span.nodes.push(child);
        if (!every) break;
      }
      if (span) claimed.set(field, span);
    }
  }

  const last = ends ? children.at(-1) : undefined;
  const left = children.filter((node, i) => node !== "" && !taken.has(i));
  // Rich text that names its blocks keeps only those: any other block is reported and left out.
  const unknown: Node[] = [];
  const kept = allowed
    ? left.filter((node) => {
        if (fits(node, allowed)) return true;
        unknown.push(node);
        return false;
      })
    : left;

  // A block with slots claims once for its own content and once per slot.
  const map = claims.get(output) ?? new Map<string, Nodes>();
  claims.set(output, map);
  for (const field of fragments) {
    const { index, name, atom, sectioned } = field;
    const blocks = claimed.get(field)?.nodes ?? [];
    map.set(name, atom.type === "richText" ? kept : owners ? blocks.flatMap(behind) : blocks);
    const node = blocks.at(-1);
    const place = fieldPlace(name, node);
    const start = issues.length;
    let read: Read | undefined;
    if (atom.type === "richText") {
      if (unknown.length) {
        const names = fragments.flatMap(({ atom }) => nestedOf(atom).map((one) => one.name));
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
      read = readEvery(view(atom.item), blocks, place, emit);
    } else if (atom.type === "array" || (atom.type === "block" && node)) {
      const inner = readNested(atom, blocks, place, partial, emit);
      for (const nestedIssue of issues.slice(start)) deep.add(nestedIssue);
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
        const there = (one: Field) => !one.every && claimed.has(one);
        const before = fragments.slice(0, index).findLast(there);
        const after = fragments.slice(index + 1).find(there);
        const beside = before ?? after;
        const where = beside ? ` ${before ? "after" : "before"} the ${kindName(beside.atom)}` : "";
        // Beside one of its own kind, as the second code block of a diff, it is one more of them.
        const what =
          beside && kindName(beside.atom) === kindName(atom)
            ? wanted(atom).replace(/^an? /, "another ")
            : wanted(atom);
        const { fix, rule } = ownMissing(atom);
        const depth = sectioned && atom.schema ? sectionHeading(atom.schema)?.depth : undefined;
        emit(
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
      partial && issues.length > start && (atom.type === "richText" ? left.at(-1) : node) === last;
    if (held) {
      issues.length = start;
      pending.push(name);
    }
    // A nested block that did not read leaves no value, and a key set to `undefined` is not a valid one.
    if (read && read.value !== undefined && (passed || held || !read.whole)) {
      output[name] = read.value;
    }
  }

  if (rest) return;
  for (const node of left) {
    if (partial && node === last) continue;
    emit(
      "content-unexpected",
      slot === undefined ? { ...ROOT, node } : fieldPlace(slot, node),
      slot === undefined
        ? `${describeNode(node)} fits no fragment.`
        : `${describeNode(node)} is more than #${slot} takes.`,
      "Remove it.",
      undefined,
      { node: nodePart(node) },
    );
  }
}

/** How the fragments of one shape claim. It depends on the shape alone, so it is built once. */
type Plan = ReturnType<typeof plan>;
type Field = Plan["fragments"][number];

function plan(shape: Fragments, sections?: readonly string[], slot?: string) {
  const fragments = Object.entries(shape).map(([name, fragment], index) => {
    const atom = view(fragment);
    const by = atom.type === "array" && atom.item ? view(atom.item) : atom;
    const kind =
      by.schema || by.ref !== undefined || by.schemas
        ? `block ${nestedOf(by)
            .map((one) => one.name)
            .join(" ")}`
        : by.type;
    const sectioned = sections?.includes(name) === true;
    const every = atom.type === "array";
    return { name, index, atom, by, kind, sided: false, sectioned, every };
  });
  // Claim unique kinds first. Repeated kinds have to keep their side of those nodes.
  const order = fragments.filter(({ by }) => by.type !== "richText");
  for (const field of order) {
    field.sided = order.some((other) => other !== field && field.kind === other.kind);
  }
  // Paragraphs claim after the rest of their group: of all the kinds, theirs marks a side the least.
  const priority = ({ sided, by }: (typeof order)[number]) =>
    (sided ? 2 : 0) + (by.type === "paragraph" ? 1 : 0);
  order.sort((a, b) => priority(a) - priority(b));
  const atoms = fragments.map(({ by }) => by);
  const specific = atoms.filter((atom) => atom.type === "link" || atom.type === "image");
  const rest = atoms.find((atom) => atom.type === "richText");
  const wanted = (sections ?? []).flatMap((key) => {
    const field = fragments.find((one) => one.name === key);
    const schema = field?.atom.schema;
    // `block()` refuses a key that names no block schema, so only a shape built by hand has one.
    if (!field || !schema) return [];
    const heading = sectionHeading(schema);
    return [{ key, schema, heading, depth: heading?.depth, every: field.every }];
  });
  return { sections: wanted, slot, fragments, order, specific, rest };
}

// The nodes each fragment of an output claimed. Beside the output, which stays the plain data `write` takes.
const claims = new WeakMap<object, Map<string, Nodes>>();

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
