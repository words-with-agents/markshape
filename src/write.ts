// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import {
  shapesOf,
  byFragment,
  variantOptions,
  view,
  type AtomView,
  type BlockSchema,
  type InferInput,
} from "./model.ts";
import { isRecord } from "./attrs.ts";
import { soundNodes, tidyInline } from "./nodes.ts";
import { isStandardSchema } from "./standard.ts";
import { stringify } from "./stringify.ts";
import type { Adapter, Block, Node } from "./types.ts";

/** Without an adapter it writes a Comark fence. */
export function write<S extends BlockSchema>(
  schema: S,
  data: InferInput<S>,
  options?: { adapter?: Adapter },
): string {
  return printBlock(toBlock(schema, data), options?.adapter);
}

/**
 * The fence is printed here and not by `markshape/comark`, whose module loads Comark's parser.
 * `stringify` writes a `block` node as a fence, which is all that adapter's `write` does too.
 */
export function printBlock(block: Block, adapter: Adapter | undefined): string {
  if (adapter) return adapter.write(block);
  return stringify([blockNode(block)]);
}

/**
 * The block that reads back as `data`. `prompt` parses it to check an example without a parser.
 * An example is not typed, so every value is looked at before it is used: a wrong one writes
 * nothing, and the parse that follows names what is missing.
 */
export function toBlock(schema: BlockSchema, data: unknown): Block {
  const values = fields(data);
  const key = schema.variant?.key;
  const shape = shapesOf(schema).find((one) => {
    if (key === undefined) return true;
    // A variant on a fragment goes by whether the data has it.
    if (schema.variant && byFragment(schema.variant)) {
      return Object.hasOwn(one.fragments ?? {}, key) === (values.get(key) !== undefined);
    }
    return variantOptions(one, key).some((option) => option === values.get(key));
  });
  if (!shape) {
    throw new TypeError(
      `${schema.name} has no variant for the ${String(key)} ${JSON.stringify(values.get(key ?? ""))}.`,
    );
  }

  const props: Record<string, unknown> = {};
  const bound: Record<string, string> = {};
  for (const [name, prop] of Object.entries(shape.props ?? {})) {
    const value = values.get(name);
    // A value equal to the default is left out, so the Markdown says only what the writer chose.
    if (value === undefined || (!isStandardSchema(prop) && value === prop.fallback)) continue;
    // A rich text prop is written as its line of Markdown.
    const rich = !isStandardSchema(prop) && prop.type === "richText" && Array.isArray(value);
    props[name] = rich ? stringify(tidyInline(soundNodes(value))) : value;
    // The data holds the value and no path, so the prop is bound to its own name in the reader's data.
    if (!isStandardSchema(prop) && prop.type === "bound") bound[name] = name;
  }
  const children = Object.entries(shape.fragments ?? {}).flatMap(([name, fragment]) =>
    values.get(name) === undefined ? [] : fragmentNodes(view(fragment), values.get(name)),
  );
  return { name: schema.name, props, children, ...(Object.keys(bound).length > 0 && { bound }) };
}

function blockNode(block: Block): Node {
  return {
    type: "block",
    attrs: { name: block.name, props: block.props, ...(block.bound && { bound: block.bound }) },
    children: block.children,
  };
}

function tableRow(cells: Node[][]): Node {
  return { type: "row", children: cells.map((children) => ({ type: "cell", children })) };
}

/** A table whose columns come from `headers`: each is a named column, or a key of the row's `rest`. */
function freeTable(atom: AtomView, free: AtomView, value: unknown): Node {
  const data = fields(value);
  const columns = new Map(
    Object.entries(atom.columns ?? {}).map(([key, part]) => [
      key.toLowerCase(),
      [key, view(part)] as const,
    ]),
  );
  const headers = items(data.get("headers")).map(String);
  return {
    type: "table",
    children: [
      tableRow(headers.map((header) => [textNode(header)])),
      ...items(data.get("rows")).map((row) =>
        tableRow(
          headers.map((header) => {
            const named = columns.get(header.toLowerCase());
            const cell = named
              ? fields(row).get(named[0])
              : fields(fields(row).get("rest")).get(header);
            return cell === undefined ? [] : partNodes(named ? named[1] : free, cell);
          }),
        ),
      ),
    ],
  };
}

function fields(value: unknown): Map<string, unknown> {
  return new Map(isRecord(value) ? Object.entries(value) : []);
}

function items(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function textNode(value: unknown): Node {
  return { type: "text", value: String(value) };
}

function partNodes(atom: AtomView, value: unknown): Node[] {
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type !== "entry") return [textNode(value)];
  const record = fields(value);
  const nodes: Node[] = [];
  for (const [key, part] of Object.entries(atom.shape ?? {})) {
    if (record.get(key) === undefined) break;
    if (nodes.length > 0) nodes.push(textNode(`${atom.separator ?? ":"} `));
    nodes.push(...partNodes(view(part), record.get(key)));
  }
  return tidyInline(nodes);
}

function fragmentNodes(atom: AtomView, value: unknown): Node[] {
  const part = atom.part && view(atom.part);
  if (atom.type === "richText") return soundNodes(value);
  if (atom.type === "quote") return [{ type: "quote", children: soundNodes(value) }];
  if (atom.type === "heading" && part) {
    return [
      { type: "heading", attrs: { depth: atom.depth ?? 2 }, children: partNodes(part, value) },
    ];
  }
  if (atom.type === "paragraph" && part) {
    return [{ type: "paragraph", children: partNodes(part, value) }];
  }
  if (atom.type === "list" && part) {
    const children = items(value).map((item): Node => ({
      type: "item",
      // An item holds block nodes, as it does when an adapter reads it.
      children: [{ type: "paragraph", children: partNodes(part, item) }],
    }));
    return [{ type: "list", attrs: { ordered: atom.ordered === true }, children }];
  }
  if (atom.type === "array" && atom.schema) {
    const schema = atom.schema;
    return items(value).map((item) => blockNode(toBlock(schema, item)));
  }
  if (atom.type === "block" && atom.schema) return [blockNode(toBlock(atom.schema, value))];
  if (atom.type === "table" && atom.rest) return [freeTable(atom, view(atom.rest), value)];
  if (atom.type === "table") {
    const columns = Object.entries(atom.columns ?? {});
    const row = tableRow;
    return [
      {
        type: "table",
        children: [
          row(columns.map(([key]) => [textNode(key)])),
          ...items(value).map((record) =>
            row(
              columns.map(([key, column]) =>
                partNodes(view(column), fields(record).get(key) ?? ""),
              ),
            ),
          ),
        ],
      },
    ];
  }
  const { value: source, text, ...attrs } = Object.fromEntries(fields(value));
  // A code block's `filename` and `highlights` are read from `meta`, which is what gets written.
  delete attrs.filename;
  delete attrs.highlights;
  if (atom.type === "code") return [{ type: "code", value: String(source), attrs }];
  const inner: Node =
    atom.type === "image"
      ? { type: "image", attrs }
      : { type: "link", attrs, children: [textNode(text)] };
  return [{ type: "paragraph", children: [inner] }];
}
