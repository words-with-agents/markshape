// `prompt`: the instructions an agent reads before it writes a block, including placeholder examples.
import { isRecord, own } from "./attrs.ts";
import {
  byFragment,
  itemSchemaOf,
  metaOf,
  nameOf,
  nestedIn,
  nestedOf,
  pipeLimit,
  schemaOf,
  sectionDepth,
  shapesOf,
  variantOptions,
  view,
  within,
  writtenOrder,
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

// A schema is frozen, so examples that parsed once parse on every later call.
const sound = new WeakSet<BlockSchema>();
const capitalize = (word: string): string => word.slice(0, 1).toUpperCase() + word.slice(1);
const literal = (value: unknown): string => `\`${JSON.stringify(value)}\``;
const titled = (owner: Parameters<typeof metaOf>[0]): string => {
  const { title } = metaOf(owner);
  return title === undefined ? "" : ` (${title})`;
};
const named = (schema: BlockSchema, mark: string): string =>
  `\`${mark}${schema.name}\`${titled(schema)}`;

/**
 * Markdown instructions, one section per block. `only` keeps the named blocks. Throws when an
 * example does not parse, so a wrong example never reaches an agent.
 */
export function prompt(
  blocks: readonly BlockSchema[],
  options?: { only?: readonly string[]; adapter?: Adapter },
): string {
  const resolveNames = (schema: BlockSchema): void => {
    for (const nested of nestedIn(schema)) within(schema, () => resolveNames(nested));
  };
  for (const schema of blocks) {
    if (sound.has(schema)) continue;
    resolveNames(schema);
    for (const shape of shapesOf(schema)) {
      if (shape.example === undefined) continue;
      const result = safeParse(schema, toBlock(schema, shape.example));
      if (!result.success) {
        throw new TypeError(
          `The example of ${schema.name} does not parse. ${result.issues[0]?.message ?? ""}`,
        );
      }
    }
    sound.add(schema);
  }
  return blocks
    .filter((schema) => !options?.only || options.only.includes(schema.name))
    .map((schema) => within(schema, () => blockPrompt(schema, options?.adapter)))
    .join("\n\n");
}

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
    // What goes inside a nested block is said under its parent, where the agent writes it.
    for (const [, atom, where] of writtenOrder(shape)) {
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
        const box = inner.props?.checked;
        const opt = box !== undefined && !isStandardSchema(box) && box.optional === true;
        lines.push(
          `Inside each \`${item.name}\` item:`,
          ...(box
            ? [`A${opt ? "n optional" : ""} task box, \`[x]\` or \`[ ]\` (\`checked\`).`]
            : []),
          ...shapeLines({ ...inner, props: {} }, false),
        );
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

function noteLines(fields: Shape["props"] | Shape["fragments"]): string[] {
  return Object.entries(fields ?? {}).flatMap(([name, field]) => {
    if (isStandardSchema(field)) return [];
    const atom = view(field);
    const { description, examples = [] } = metaOf(atom);
    const title = titled(atom);
    const said = [
      ...(description !== undefined ? [description] : []),
      ...(examples.length > 0 ? [`For example ${examples.map(literal).join(" or ")}.`] : []),
    ];
    return title === "" && said.length === 0
      ? []
      : [`\`${name}\`${title}${said.length ? `: ${said.join(" ")}` : ""}`];
  });
}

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
    ...(shape.description !== undefined ? [shape.description] : []),
    ...(props.length > 0 ? [`Props: ${props.join(", ")}.`] : []),
    // The order is part of the instructions: it decides which of two paragraphs is which.
    ...(fragments.length > 0
      ? [`Fragments${fragments.length > 1 ? ", in this order" : ""}: ${fragments.join(", ")}.`]
      : []),
    ...noteLines(shape.props),
    ...noteLines(shape.fragments),
  ];
}

function range(atom: AtomView): string {
  const min = pipeLimit(atom, "minLength");
  const max = pipeLimit(atom, "maxLength");
  if (min !== undefined && max !== undefined)
    return min === max ? `exactly ${min}` : `${min} to ${max}`;
  return min !== undefined ? `at least ${min}` : max !== undefined ? `up to ${max}` : "";
}

function size(atom: AtomView): string {
  const words = pipeLimit(atom, "maxWords");
  const chars = atom.type === "richText" ? "" : range(atom);
  const all = [
    ...(words !== undefined ? [`up to ${words} words`] : []),
    ...(chars ? [`${chars} characters`] : []),
  ];
  return all.length === 0 ? "" : ` of ${all.join(" and ")}`;
}

function describeProp(name: string, prop: Prop, fence: boolean): string {
  if (isStandardSchema(prop)) {
    const described = jsonSchemaOf(prop, "input");
    return `${isRequired(prop) ? "" : "optional "}value${described ? ` with the JSON Schema \`${JSON.stringify(described)}\`` : ""}`;
  }
  const atom = view(prop);
  // The limits of a bound prop are those of the schema that reads what the binding gives.
  const read = atom.type === "bound" && atom.of ? view(atom.of) : atom;
  const readActions: readonly ActionView[] = read.pipe ?? [];
  const regex = readActions.find((a) => a.type === "regex")?.regex;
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
    ...(atom.fallback !== undefined ? [`default ${literal(atom.fallback)}`] : []),
  ].join(", ");
}

function describeScalar(atom: AtomView): string {
  const actions: readonly ActionView[] = atom.pipe ?? [];
  if (atom.type === "flag") return `bare, or ${atom.of ? describeScalar(view(atom.of)) : "text"}`;
  if (atom.type === "richText") return "one line of Markdown";
  if (atom.type === "array" && atom.item) {
    const count = range(atom);
    return `list${count && ` of ${count}`}, each ${describeScalar(view(atom.item))}`;
  }
  if (atom.type === "picklist") return (atom.options ?? []).map(literal).join(" | ");
  if (atom.type === "boolean") return "`true` or `false`";
  if (atom.type === "number") {
    const min = pipeLimit(atom, "minValue");
    const max = pipeLimit(atom, "maxValue");
    const name = actions.some((a) => a.type === "integer") ? "whole number" : "number";
    if (min !== undefined && max !== undefined) return `${name} from ${min} to ${max}`;
    if (min !== undefined) return `${name} of at least ${min}`;
    return max === undefined ? name : `${name} of up to ${max}`;
  }
  return `${actions.some((a) => a.type === "url") ? "URL" : "text"}${size(atom)}`;
}

const PART_TEXT = {
  number: " as a number",
  boolean: " as `true` or `false`",
  link: " as one link, `[text](/path)`",
  image: " as one image, `![alt](/path.jpg)`",
} satisfies Record<string, string>;

function describePart(part: AtomView): string {
  if (part.schema || part.ref !== undefined) return `, each a \`${nameOf(part)}\``;
  if (part.type === "entry") {
    const words = Object.keys(part.shape ?? {}).map((k, i) => (i === 0 ? capitalize(k) : k));
    return ` as \`${words.join(`${part.separator ?? ":"} `)}\``;
  }
  if (part.type === "picklist") return ` as ${(part.options ?? []).map(literal).join(" | ")}`;
  return own(PART_TEXT, part.type) ?? size(part);
}

function describeSection(atom: AtomView): string {
  const name = atom.schema?.name ?? "";
  const count = range(atom);
  const many =
    atom.type === "array"
      ? `${count || "any number of"} \`${name}\` sections, each opened`
      : `${atom.optional ? "optional " : ""}\`${name}\` section, opened`;
  return `${many} by its level ${String(atom.schema && sectionDepth(atom.schema))} heading`;
}

function describeFragment(atom: AtomView): string {
  const opt = atom.optional ? "optional " : "";
  const count = range(atom);
  const part = atom.part ? describePart(view(atom.part)) : "";
  switch (atom.type) {
    case "heading":
      return `${opt}${atom.depth === undefined ? "" : `level ${atom.depth} `}heading${part}${size(atom)}`;
    case "paragraph":
      return `${opt}paragraph${part}${size(atom)}`;
    case "list":
      return `${opt}${count && `${count} `}${atom.ordered ? "numbered" : "bullet"} items${part}`;
    case "table": {
      const columns = Object.keys(atom.columns ?? {}).map((k) => `\`${k}\``);
      const rows = /^(exactly|at least|up to) 1$/.test(count) ? "row" : "rows";
      const namedCols = columns.length === 0 ? "" : ` with the columns ${columns.join(", ")}`;
      const free = atom.rest
        ? `${namedCols === "" ? " with" : " and"} any ${namedCols === "" ? "" : "other "}columns${describePart(view(atom.rest))}`
        : "";
      return `${opt}table${namedCols}${free}${count && ` and ${count} ${rows}`}`;
    }
    case "block":
      return `${opt}nested \`${nameOf(atom)}\` block`;
    case "array":
      if (atom.item)
        return `${describeFragment(view(atom.item))}, ${count || "any number"} of them`;
      if (atom.schemas) {
        const names = atom.schemas.map((o) => `\`${o.name}\``);
        return `${count || "any number of"} nested ${names.slice(0, -1).join(", ")} or ${names.at(-1) ?? ""} blocks, in any order`;
      }
      return `${count || "any number of"} nested \`${nameOf(atom)}\` blocks`;
    case "code":
      return `${opt}${atom.lang ? `${atom.lang.map((l) => `\`${l}\``).join(" or ")} ` : ""}code block`;
    case "richText": {
      // Nothing has to be left over for the rich text, unless a limit asks for it.
      const body = (pipeLimit(atom, "minLength") ?? 0) > 0 ? "body" : "optional body";
      if (!atom.blocks) return body;
      const names = atom.blocks.map((n) => `\`${n}\``).join(" or ");
      return `${body} with ${names === "" ? "no nested block" : `only ${names} blocks nested`}`;
    }
    default:
      return `${opt}${atom.type}`;
  }
}

/** The data `write` takes for `shape` of `schema`: its `example`, else a placeholder built from its atoms. */
function placeholderOf(schema: BlockSchema, shape: Shape): unknown {
  if (shape.example !== undefined) return shape.example;
  const data: Record<string, unknown> = {};
  within(schema, () => {
    const key = schema.variant?.key;
    for (const [name, prop] of Object.entries(shape.props ?? {})) {
      if (isStandardSchema(prop)) continue;
      const atom = view(prop);
      if (name === key || (!atom.optional && atom.fallback === undefined))
        data[name] = sampleValue(atom, "text");
    }
    for (const [name, atom] of writtenOrder(shape)) {
      // A rich text with no minimum is read from nothing, so it is left out like an optional one.
      const needed =
        atom.type === "richText" ? pipeLimit(atom, "minLength") !== undefined : !atom.optional;
      if (name === key || needed) {
        const value = atom.type === "richText" ? [["p", {}, "Text"]] : sampleValue(atom, "Text");
        if (value !== undefined) data[name] = value;
      }
    }
  });
  return data;
}

const SAMPLE_LITERAL = {
  number: 1,
  boolean: true,
  flag: true,
  image: { src: "/image.png", alt: "Image" },
  link: { href: "/", text: "Link" },
} satisfies Record<string, unknown>;

function sampleValue(atom: AtomView, word: string): unknown {
  const literalSample = own(SAMPLE_LITERAL, atom.type);
  if (literalSample !== undefined) return literalSample;
  const { placeholder, examples } = metaOf(atom);
  const part = atom.part && view(atom.part);
  const sampleBlock = (s: BlockSchema | undefined): Record<string, unknown> => {
    const first = s && shapesOf(s)[0];
    const d = s && first ? placeholderOf(s, first) : undefined;
    return isRecord(d) ? d : {};
  };
  switch (atom.type) {
    case "picklist":
      return atom.options?.[0];
    case "bound":
      return atom.of ? sampleValue(view(atom.of), word) : word;
    case "richText":
      return [word];
    case "quote":
      return [["p", {}, word]];
    case "entry":
      return Object.fromEntries(
        Object.entries(atom.shape ?? {}).map(([k, one]) => [
          k,
          sampleValue(view(one), capitalize(k)),
        ]),
      );
    case "heading":
      return part ? sampleValue(part, "Title") : "Title";
    case "paragraph":
      return part ? sampleValue(part, word) : [word];
    case "list": {
      // An item that is a block holding itself would never end, so it is left empty.
      if (part?.ref !== undefined) return [];
      const item = part && schemaOf(part);
      return [item ? sampleBlock(item) : part ? sampleValue(part, word) : [word]];
    }
    case "table": {
      const cols = Object.entries(atom.columns ?? {}).map(([k, one]) => [k, view(one)] as const);
      const row = Object.fromEntries(cols.map(([k, one]) => [k, sampleValue(one, capitalize(k))]));
      if (!atom.rest) return [row];
      // A table with no named column needs one the writer names, or it prints no header.
      return cols.length > 0
        ? { headers: cols.map(([k]) => k), rows: [row] }
        : {
            headers: ["Column"],
            rows: [{ rest: { Column: sampleValue(view(atom.rest), "Text") } }],
          };
    }
    case "code":
      return { value: "code", ...(atom.lang && { lang: atom.lang[0] }) };
    case "block":
      return atom.ref === undefined ? sampleBlock(atom.schema) : undefined;
    case "array": {
      if (atom.item) return [sampleValue(view(atom.item), word)];
      if (atom.ref !== undefined) return [];
      const [first] = atom.schemas ?? [atom.schema];
      return first ? [{ ...(atom.schemas && { block: first.name }), ...sampleBlock(first) }] : [];
    }
    default:
      return placeholder ?? examples?.[0] ?? word;
  }
}
