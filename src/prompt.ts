// `prompt`: the instructions an agent reads before it writes a block.
import {
  byFragment,
  metaOf,
  itemSchemaOf,
  nameOf,
  nestedIn,
  nestedOf,
  shapesOf,
  variantOptions,
  view,
  within,
  sectionDepth,
  writtenOrder,
  type ActionView,
  type AtomView,
  type BlockSchema,
  type Prop,
  type Shape,
} from "./model.ts";
import { safeParse } from "./parse.ts";
import { placeholderOf } from "./placeholder.ts";
import { isRequired, isStandardSchema, jsonSchemaOf } from "./standard.ts";
import type { Adapter } from "./types.ts";
import { printBlock, toBlock } from "./write.ts";

/**
 * Markdown instructions, one section per block. `only` keeps the named blocks. Throws when an
 * example does not parse, so a wrong example never reaches an agent.
 */
export function prompt(
  blocks: readonly BlockSchema[],
  options?: { only?: readonly string[]; adapter?: Adapter },
): string {
  for (const schema of blocks) {
    if (sound.has(schema)) continue;
    resolveNames(schema);
    for (const shape of shapesOf(schema)) {
      if (shape.example === undefined) continue;
      const result = safeParse(schema, toBlock(schema, shape.example));
      if (result.success) continue;
      throw new TypeError(
        `The example of ${schema.name} does not parse. ${result.issues[0]?.message ?? ""}`,
      );
    }
    sound.add(schema);
  }
  return blocks
    .filter((schema) => !options?.only || options.only.includes(schema.name))
    .map((schema) => within(schema, () => blockPrompt(schema, options?.adapter)))
    .join("\n\n");
}

/** Throws for a name that no enclosing block has, at any depth. */
function resolveNames(schema: BlockSchema): void {
  for (const nested of nestedIn(schema)) within(schema, () => resolveNames(nested));
}

// A schema is frozen, so examples that parsed once parse on every later call.
const sound = new WeakSet<BlockSchema>();

function blockPrompt(schema: BlockSchema, adapter: Adapter | undefined): string {
  // Only a Comark fence is written with colons; a file or a section goes by its plain name.
  const mark = adapter === undefined || adapter.name === "comark" ? "::" : "";
  const lines = [`### ${named(schema, mark)}`];
  for (const shape of shapesOf(schema)) {
    if (schema.variant) {
      const { key } = schema.variant;
      const fragment = shape.fragments?.[key];
      lines.push(
        byFragment(schema.variant)
          ? fragment
            ? `With a ${describeFragment(view(fragment))} (\`${key}\`):`
            : `Without \`${key}\`:`
          : `When \`${key}\` is ${variantOptions(shape, key).map(literal).join(" or ")}${titled(shape)}:`,
      );
    }
    lines.push(...shapeLines(shape, mark !== ""));
    for (const [, atom, where] of writtenOrder(shape)) {
      // What goes inside a nested block is said under its parent, where the agent writes it.
      for (const nested of nestedOf(atom)) {
        for (const inner of shapesOf(nested)) {
          lines.push(
            where === "section"
              ? `Inside each \`${nested.name}\` section${titled(nested)}:`
              : `Inside it, each ${named(nested, mark)}:`,
            ...shapeLines(inner, mark !== "" && where !== "section"),
          );
        }
      }
    }
    for (const fragment of Object.values(shape.fragments ?? {})) {
      const item = itemSchemaOf(view(fragment));
      if (!item) continue;
      for (const inner of shapesOf(item)) {
        lines.push(`Inside each \`${item.name}\` item:`, ...itemLines(inner));
      }
    }
    const printed = printBlock(toBlock(schema, placeholderOf(schema, shape)), adapter);
    // A file with no body ends in blank lines, which only a placeholder has.
    const example = shape.example === undefined ? printed.trimEnd() : printed;
    const ticks = example.includes("```") ? "````" : "```";
    lines.push(`${ticks}md`, example, ticks);
  }
  return lines.join("\n");
}

/** The title of a block or a shape, as an editor shows it: ` (Tabs)`. */
function titled(owner: Parameters<typeof metaOf>[0]): string {
  const { title } = metaOf(owner);
  return title === undefined ? "" : ` (${title})`;
}

function named(schema: BlockSchema, mark: string): string {
  return `\`${mark}${schema.name}\`${titled(schema)}`;
}

/** What a `meta` says of a prop or a fragment, on a line of its own; none when it says nothing. */
function noteLines(fields: Shape["props"] | Shape["fragments"]): string[] {
  return Object.entries(fields ?? {}).flatMap(([name, field]) => {
    if (isStandardSchema(field)) return [];
    const { description, examples = [] } = metaOf(view(field));
    const title = titled(view(field));
    const said = [
      ...(description === undefined ? [] : [description]),
      ...(examples.length === 0 ? [] : [`For example ${examples.map(literal).join(" or ")}.`]),
    ];
    if (title === "" && said.length === 0) return [];
    return [`\`${name}\`${title}${said.length === 0 ? "" : `: ${said.join(" ")}`}`];
  });
}

/** The one prop of an item is not an attribute, so it is said as what the writer types. */
function itemLines(shape: Shape): string[] {
  const box = shape.props?.checked;
  const optional = box !== undefined && !isStandardSchema(box) && box.optional === true;
  return [
    ...(box
      ? [`A${optional ? "n optional" : ""} task box, \`[x]\` or \`[ ]\` (\`checked\`).`]
      : []),
    ...shapeLines({ ...shape, props: {} }, false),
  ];
}

/** `fence` says the block is written as a Comark fence, whose attributes are text unless marked. */
function shapeLines(shape: Shape, fence: boolean): string[] {
  const props = Object.entries(shape.props ?? {}).map(
    ([name, prop]) => `\`${name}\` (${describeProp(name, prop, fence)})`,
  );
  const fragments = writtenOrder(shape).map(([name, atom, where]) => {
    const what =
      where === "section"
        ? describeSection(atom)
        : `${describeFragment(atom)}${where === "slot" ? ` under \`#${name}\`` : ""}`;
    return `${what} (\`${name}\`)`;
  });
  return [
    ...(shape.description === undefined ? [] : [shape.description]),
    ...(props.length === 0 ? [] : [`Props: ${props.join(", ")}.`]),
    // The order is part of the instructions: it decides which of two paragraphs is which.
    ...(fragments.length === 0
      ? []
      : [`Fragments${fragments.length > 1 ? ", in this order" : ""}: ${fragments.join(", ")}.`]),
    ...noteLines(shape.props),
    ...noteLines(shape.fragments),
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
  const characters = atom.type === "richText" ? "" : range(atom);
  const all = [
    ...(words === undefined ? [] : [`up to ${words} words`]),
    ...(characters === "" ? [] : [`${characters} characters`]),
  ];
  return all.length === 0 ? "" : ` of ${all.join(" and ")}`;
}

function describeProp(name: string, prop: Prop, fence: boolean): string {
  if (isStandardSchema(prop)) {
    const described = jsonSchemaOf(prop, "input");
    const shape = described ? ` with the JSON Schema \`${JSON.stringify(described)}\`` : "";
    return `${isRequired(prop) ? "" : "optional "}value${shape}`;
  }
  const atom = view(prop);
  // The limits of a bound prop are those of the schema that reads what the binding gives.
  const read = atom.type === "bound" && atom.of ? view(atom.of) : atom;
  const actions: readonly ActionView[] = read.pipe ?? [];
  const regex = actions.find((action) => action.type === "regex")?.regex;
  const kind =
    atom.type === "bound"
      ? [`bound as \`:${name}="…"\``, ...(atom.of ? [describeScalar(read)] : [])].join(", ")
      : describeScalar(atom);
  return [
    `${atom.optional && atom.fallback === undefined ? "optional " : ""}${kind}`,
    ...(regex ? [`matching \`${String(regex)}\``] : []),
    // A plain attribute is text, so the instructions name the two ways a fence holds a list.
    ...(fence && read.type === "array"
      ? [`written as \`:${name}='[…]'\` or under \`${name}:\` in the YAML props`]
      : []),
    ...(atom.fallback === undefined ? [] : [`default ${literal(atom.fallback)}`]),
  ].join(", ");
}

function describeScalar(atom: AtomView): string {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  if (atom.type === "flag") return `bare, or ${atom.of ? describeScalar(view(atom.of)) : "text"}`;
  if (atom.type === "richText") return "one line of Markdown";
  if (atom.type === "array" && atom.item) {
    const count = range(atom);
    return `list${count === "" ? "" : ` of ${count}`}, each ${describeScalar(view(atom.item))}`;
  }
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
  if (part.schema || part.ref !== undefined) return `, each a \`${nameOf(part)}\``;
  if (part.type === "entry") {
    const keys = Object.keys(part.shape ?? {});
    const words = keys.map((key, index) => (index === 0 ? capitalize(key) : key));
    return ` as \`${words.join(`${part.separator ?? ":"} `)}\``;
  }
  if (part.type === "picklist") return ` as ${(part.options ?? []).map(literal).join(" | ")}`;
  if (part.type === "number") return " as a number";
  if (part.type === "boolean") return " as `true` or `false`";
  if (part.type === "link") return " as one link, `[text](/path)`";
  if (part.type === "image") return " as one image, `![alt](/path.jpg)`";
  return size(part);
}

function capitalize(word: string): string {
  return word.slice(0, 1).toUpperCase() + word.slice(1);
}

/** A fragment of sections: how many, and the heading that opens each. */
function describeSection(atom: AtomView): string {
  const name = atom.schema?.name ?? "";
  const depth = atom.schema && sectionDepth(atom.schema);
  const count = range(atom);
  const many =
    atom.type === "array"
      ? `${count === "" ? "any number of" : count} \`${name}\` sections, each opened`
      : `${atom.optional ? "optional " : ""}\`${name}\` section, opened`;
  return `${many} by its level ${String(depth)} heading`;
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
    case "block":
      return `${optional}nested \`${nameOf(atom)}\` block`;
    case "array":
      if (atom.item) {
        return `${describeFragment(view(atom.item))}, ${count === "" ? "any number" : count} of them`;
      }
      if (atom.schemas) {
        const names = atom.schemas.map((one) => `\`${one.name}\``);
        return `${count === "" ? "any number of" : count} nested ${names.slice(0, -1).join(", ")} or ${names.at(-1) ?? ""} blocks, in any order`;
      }
      return `${count === "" ? "any number of" : count} nested \`${nameOf(atom)}\` blocks`;
    case "code":
      return `${optional}${atom.lang ? `${atom.lang.map((lang) => `\`${lang}\``).join(" or ")} ` : ""}code block`;
    case "richText": {
      // Nothing has to be left over for the rich text, unless a limit asks for it.
      const body = (limit(atom, "minLength") ?? 0) > 0 ? "body" : "optional body";
      if (!atom.blocks) return body;
      const names = atom.blocks.map((name) => `\`${name}\``).join(" or ");
      return `${body} with ${names === "" ? "no nested block" : `only ${names} blocks nested`}`;
    }
    default:
      return `${optional}${atom.type}`;
  }
}
