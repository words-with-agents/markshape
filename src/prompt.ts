// `library`: the blocks an agent may write, and the instructions it reads before it writes one.
import {
  byFragment,
  shapesOf,
  variantOptions,
  view,
  type ActionView,
  type AtomView,
  type BlockSchema,
  type Prop,
  type Shape,
} from "./model.ts";
import { safeParse } from "./parse.ts";
import { isRequired, isStandardSchema, jsonSchemaOf } from "./standard.ts";
import type { Adapter } from "./types.ts";
import { printBlock, toBlock } from "./write.ts";

export interface Library {
  readonly blocks: readonly BlockSchema[];
  get(name: string): BlockSchema | undefined;
  /** Markdown instructions, one section per block. `only` keeps the named blocks. */
  prompt(options?: { only?: readonly string[]; adapter?: Adapter }): string;
}

/** Throws when an example does not parse, so a wrong example never reaches an agent. */
export function library(blocks: readonly BlockSchema[]): Library {
  const all = Object.freeze([...blocks]);
  for (const schema of all) {
    for (const shape of shapesOf(schema)) {
      if (shape.example === undefined) continue;
      const result = safeParse(schema, toBlock(schema, shape.example));
      if (result.success) continue;
      throw new TypeError(
        `The example of ${schema.name} does not parse. ${result.issues[0]?.message ?? ""}`,
      );
    }
  }
  return Object.freeze({
    blocks: all,
    get: (name: string) => all.find((schema) => schema.name === name),
    prompt: (options?: { only?: readonly string[]; adapter?: Adapter }) =>
      all
        .filter((schema) => !options?.only || options.only.includes(schema.name))
        .map((schema) => blockPrompt(schema, options?.adapter))
        .join("\n\n"),
  });
}

function blockPrompt(schema: BlockSchema, adapter: Adapter | undefined): string {
  // Only a Comark fence is written with colons; a file or a section goes by its plain name.
  const mark = adapter === undefined || adapter.name === "comark" ? "::" : "";
  const lines = [`### \`${mark}${schema.name}\``];
  for (const shape of shapesOf(schema)) {
    if (schema.variant) {
      const { key } = schema.variant;
      const fragment = shape.fragments?.[key];
      lines.push(
        byFragment(schema.variant)
          ? fragment
            ? `With a ${describeFragment(view(fragment))} (\`${key}\`):`
            : `Without \`${key}\`:`
          : `When \`${key}\` is ${variantOptions(shape, key).map(literal).join(" or ")}:`,
      );
    }
    lines.push(...shapeLines(shape));
    for (const fragment of Object.values(shape.fragments ?? {})) {
      // What goes inside a nested block is said under its parent, where the agent writes it.
      const nested = view(fragment).schema;
      if (!nested) continue;
      for (const inner of shapesOf(nested)) {
        lines.push(`Inside it, each \`${mark}${nested.name}\`:`, ...shapeLines(inner));
      }
    }
    if (shape.example === undefined) continue;
    const example = printBlock(toBlock(schema, shape.example), adapter);
    const ticks = example.includes("```") ? "````" : "```";
    lines.push(`${ticks}md`, example, ticks);
  }
  return lines.join("\n");
}

function shapeLines(shape: Shape): string[] {
  const props = Object.entries(shape.props ?? {}).map(
    ([name, prop]) => `\`${name}\` (${describeProp(name, prop)})`,
  );
  const fragments = Object.entries(shape.fragments ?? {}).map(
    ([name, fragment]) => `${describeFragment(view(fragment))} (\`${name}\`)`,
  );
  return [
    ...(shape.description === undefined ? [] : [shape.description]),
    ...(props.length === 0 ? [] : [`Props: ${props.join(", ")}.`]),
    ...(fragments.length === 0 ? [] : [`Fragments: ${fragments.join(", ")}.`]),
  ];
}

function literal(value: unknown): string {
  return `\`${JSON.stringify(value)}\``;
}

function limit(atom: AtomView, type: string): number | undefined {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  return actions.find((action) => action.type === type)?.value;
}

/** `1 to 4`, `at least 1`, `up to 4` or `exactly 2`; empty without a limit. */
function range(atom: AtomView): string {
  const min = limit(atom, "minLength");
  const max = limit(atom, "maxLength");
  if (min !== undefined && max !== undefined)
    return min === max ? `exactly ${min}` : `${min} to ${max}`;
  if (min !== undefined) return `at least ${min}`;
  return max === undefined ? "" : `up to ${max}`;
}

/** The limits on a piece of text, such as ` of up to 40 words`. */
function size(atom: AtomView): string {
  const words = limit(atom, "maxWords");
  const characters = atom.type === "inline" ? "" : range(atom);
  const all = [
    ...(words === undefined ? [] : [`up to ${words} words`]),
    ...(characters === "" ? [] : [`${characters} characters`]),
  ];
  return all.length === 0 ? "" : ` of ${all.join(" and ")}`;
}

function describeProp(name: string, prop: Prop): string {
  if (isStandardSchema(prop)) {
    const described = jsonSchemaOf(prop, "input");
    const shape = described ? ` with the JSON Schema \`${JSON.stringify(described)}\`` : "";
    return `${isRequired(prop) ? "" : "optional "}value${shape}`;
  }
  const atom = view(prop);
  // The limits of a bound prop are those of the schema that reads what the binding gives.
  const read = atom.type === "bound" && atom.of ? view(atom.of) : atom;
  const actions: readonly ActionView[] = read.pipe ?? [];
  const regex = actions.find((action) => action.type === "pattern")?.regex;
  const kind =
    atom.type === "bound"
      ? [`bound as \`:${name}="…"\``, ...(atom.of ? [describeScalar(read)] : [])].join(", ")
      : describeScalar(atom);
  return [
    `${atom.optional && atom.fallback === undefined ? "optional " : ""}${kind}`,
    ...(regex ? [`matching \`${String(regex)}\``] : []),
    ...(atom.fallback === undefined ? [] : [`default ${literal(atom.fallback)}`]),
  ].join(", ");
}

function describeScalar(atom: AtomView): string {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  if (atom.type === "flag") return `bare, or ${atom.of ? describeScalar(view(atom.of)) : "text"}`;
  if (atom.type === "picklist") return (atom.options ?? []).map(literal).join(" | ");
  if (atom.type === "boolean") return "`true` or `false`";
  if (atom.type === "number") {
    const min = limit(atom, "minValue");
    const max = limit(atom, "maxValue");
    const name = actions.some((action) => action.type === "integer") ? "whole number" : "number";
    if (min !== undefined && max !== undefined) return `${name} from ${min} to ${max}`;
    if (min !== undefined) return `${name} of at least ${min}`;
    return max === undefined ? name : `${name} of up to ${max}`;
  }
  return `${actions.some((action) => action.type === "url") ? "URL" : "text"}${size(atom)}`;
}

/** How a part is written, such as `` as `Label: value` ``; empty for plain text. */
function describePart(part: AtomView): string {
  if (part.type === "entry") {
    const keys = Object.keys(part.shape ?? {});
    const words = keys.map((key, index) => (index === 0 ? capitalize(key) : key));
    return ` as \`${words.join(`${part.separator ?? ":"} `)}\``;
  }
  if (part.type === "picklist") return ` as ${(part.options ?? []).map(literal).join(" | ")}`;
  if (part.type === "number") return " as a number";
  if (part.type === "boolean") return " as `true` or `false`";
  return size(part);
}

function capitalize(word: string): string {
  return word.slice(0, 1).toUpperCase() + word.slice(1);
}

function describeFragment(atom: AtomView): string {
  const optional = atom.optional ? "optional " : "";
  const count = range(atom);
  const part = atom.part ? describePart(view(atom.part)) : "";
  switch (atom.type) {
    case "heading":
      return `${optional}${atom.depth === undefined ? "" : `level ${atom.depth} `}heading${part}${size(atom)}`;
    case "paragraph":
      return `${optional}paragraph${part}${size(atom)}`;
    case "list": {
      const items = `${atom.ordered ? "numbered" : "bullet"} items${part}`;
      return `${optional}${count === "" ? "" : `${count} `}${items}`;
    }
    case "table": {
      const columns = Object.keys(atom.columns ?? {}).map((key) => `\`${key}\``);
      const rows = /^(exactly|at least|up to) 1$/.test(count) ? "row" : "rows";
      const named = columns.length === 0 ? "" : ` with the columns ${columns.join(", ")}`;
      const free = atom.rest
        ? `${named === "" ? " with" : " and"} any ${named === "" ? "" : "other "}columns${describePart(view(atom.rest))}`
        : "";
      return `${optional}table${named}${free}${count === "" ? "" : ` and ${count} ${rows}`}`;
    }
    case "child":
      return `${optional}nested \`${atom.schema?.name ?? ""}\` block`;
    case "children":
      return `${count === "" ? "any number of" : count} nested \`${atom.schema?.name ?? ""}\` blocks`;
    case "code":
      return `${optional}${atom.lang ? `${atom.lang.map((lang) => `\`${lang}\``).join(" or ")} ` : ""}code block`;
    case "rest": {
      // Nothing has to be left over for the rest, unless a limit asks for it.
      const body = (limit(atom, "minLength") ?? 0) > 0 ? "body" : "optional body";
      if (!atom.blocks) return body;
      const names = atom.blocks.map((name) => `\`${name}\``).join(" or ");
      return `${body} with ${names === "" ? "no nested block" : `only ${names} blocks nested`}`;
    }
    default:
      return `${optional}${atom.type}`;
  }
}
