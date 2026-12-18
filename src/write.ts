// `write`: Markdown from data. It builds the block a parser would have read, then an adapter prints it.
import {
  shapesOf,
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
  return stringify([
    { type: "block", attrs: { name: block.name, props: block.props }, children: block.children },
  ]);
}

/**
 * The block that reads back as `data`. `library` parses it to check an example without a parser.
 * An example is not typed, so every value is looked at before it is used: a wrong one writes
 * nothing, and the parse that follows names what is missing.
 */
export function toBlock(schema: BlockSchema, data: unknown): Block {
  const values = fields(data);
  const key = schema.variant?.key;
  const shape = shapesOf(schema).find(
    (one) =>
      key === undefined || variantOptions(one, key).some((option) => option === values.get(key)),
  );
  if (!shape) {
    throw new TypeError(
      `${schema.name} has no variant for the ${String(key)} ${JSON.stringify(values.get(key ?? ""))}.`,
    );
  }

  const props: Record<string, unknown> = {};
  for (const [name, prop] of Object.entries(shape.props ?? {})) {
    const value = values.get(name);
    // A value equal to the default is left out, so the Markdown says only what the writer chose.
    if (value === undefined || (!isStandardSchema(prop) && value === prop.fallback)) continue;
    props[name] = value;
  }
  const children = Object.entries(shape.fragments ?? {}).flatMap(([name, fragment]) =>
    values.get(name) === undefined ? [] : fragmentNodes(view(fragment), values.get(name)),
  );
  return { name: schema.name, props, children };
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
  if (atom.type === "inline") return soundNodes(value);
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
  if (atom.type === "rest") return soundNodes(value);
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
  if (atom.type === "table") {
    const columns = Object.entries(atom.columns ?? {});
    const row = (cells: Node[][]): Node => ({
      type: "row",
      children: cells.map((children) => ({ type: "cell", children })),
    });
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
  // A code block's `filename` and `highlights` are read from `meta`, which is what gets written.
  const { value: source, text, filename, highlights, ...attrs } = Object.fromEntries(fields(value));
  if (atom.type === "code") return [{ type: "code", value: String(source), attrs }];
  const inner: Node =
    atom.type === "image"
      ? { type: "image", attrs }
      : { type: "link", attrs, children: [textNode(text)] };
  return [{ type: "paragraph", children: [inner] }];
}
