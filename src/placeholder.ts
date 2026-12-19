// `placeholderOf`: the data of a sample block, built from the atoms of a shape. `prompt` writes it
// when a shape has no `example`. It gives each atom a value of its own type and nothing more, so a
// `check`, a `regex` or a `minLength` may not be met: only an `example` is parsed before it is printed.
import { isRecord } from "./attrs.ts";
import {
  metaOf,
  schemaOf,
  shapesOf,
  view,
  within,
  writtenOrder,
  type AtomView,
  type BlockSchema,
  type Shape,
} from "./model.ts";
import { isStandardSchema } from "./standard.ts";

const capitalize = (word: string): string => word.slice(0, 1).toUpperCase() + word.slice(1);
const words = (value: string): unknown[] => [{ type: "text", value }];
const paragraphs = (value: string): unknown[] => [{ type: "paragraph", children: words(value) }];

/** The data `write` takes for `shape` of `schema`: its `example`, else what its atoms give. */
export function placeholderOf(schema: BlockSchema, shape: Shape): unknown {
  if (shape.example !== undefined) return shape.example;
  const data: Record<string, unknown> = {};
  within(schema, () => {
    const key = schema.variant?.key;
    for (const [name, prop] of Object.entries(shape.props ?? {})) {
      if (isStandardSchema(prop)) continue;
      const atom = view(prop);
      if (name === key || (atom.optional !== true && atom.fallback === undefined)) {
        data[name] = valueOf(atom, "text");
      }
    }
    for (const [name, atom] of writtenOrder(shape)) {
      // A rich text with no minimum is read from nothing, so it is left out like an optional one.
      const asked = (atom.pipe ?? []).some((one) => one.type === "minLength");
      const needed = atom.type === "richText" ? asked : atom.optional !== true;
      if (name === key || needed) {
        const value = atom.type === "richText" ? paragraphs("Text") : valueOf(atom, "Text");
        if (value !== undefined) data[name] = value;
      }
    }
  });
  return data;
}

/** A value for a prop, a part or a fragment, by its type. `word` is the text it is given. */
function valueOf(atom: AtomView, word: string): unknown {
  const { placeholder, examples } = metaOf(atom);
  const given = placeholder ?? examples?.[0];
  const part = atom.part && view(atom.part);
  switch (atom.type) {
    case "picklist":
      return atom.options?.[0];
    case "number":
      return 1;
    case "boolean":
    case "flag":
      return true;
    case "bound":
      return atom.of ? valueOf(view(atom.of), word) : word;
    case "richText":
      return words(word);
    case "quote":
      return paragraphs(word);
    case "image":
      return { src: "/image.png", alt: "Image" };
    case "link":
      return { href: "/", text: "Link" };
    case "entry":
      return Object.fromEntries(
        Object.entries(atom.shape ?? {}).map(([key, one]) => [
          key,
          valueOf(view(one), capitalize(key)),
        ]),
      );
    case "heading":
      return part ? valueOf(part, "Title") : "Title";
    case "paragraph":
      return part ? valueOf(part, word) : words(word);
    case "list": {
      // An item that is a block holding itself would never end, so it is left empty.
      if (part?.ref !== undefined) return [];
      const item = part && schemaOf(part);
      return [item ? blockOf(item) : part ? valueOf(part, word) : words(word)];
    }
    case "table": {
      const columns = Object.entries(atom.columns ?? {}).map(
        ([key, one]) => [key, view(one)] as const,
      );
      const row = Object.fromEntries(
        columns.map(([key, one]) => [key, valueOf(one, capitalize(key))]),
      );
      if (!atom.rest) return [row];
      // A table with no named column needs one the writer names, or it prints no header.
      if (columns.length > 0) return { headers: columns.map(([key]) => key), rows: [row] };
      return {
        headers: ["Column"],
        rows: [{ rest: { Column: valueOf(view(atom.rest), "Text") } }],
      };
    }
    case "code":
      return { value: "code", ...(atom.lang && { lang: atom.lang[0] }) };
    case "block":
      return atom.ref === undefined ? blockOf(atom.schema) : undefined;
    case "array": {
      if (atom.item) return [valueOf(view(atom.item), word)];
      if (atom.ref !== undefined) return [];
      const [first] = atom.schemas ?? [atom.schema];
      return first ? [{ ...(atom.schemas && { block: first.name }), ...blockOf(first) }] : [];
    }
    default:
      return given ?? word;
  }
}

function blockOf(schema: BlockSchema | undefined): Record<string, unknown> {
  const shape = schema && shapesOf(schema)[0];
  const data = schema && shape ? placeholderOf(schema, shape) : undefined;
  return isRecord(data) ? data : {};
}
