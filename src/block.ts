// `block`, `variant` and `frontmatter`: the schema of a whole component.
import { richText } from "./atoms.ts";
import { own } from "./attrs.ts";
import {
  byFragment,
  sectionDepth,
  variantOptions,
  view,
  type Action,
  type BlockFailed,
  type BlockOutput,
  type BlockSchema,
  type Prop,
  type RecordOutput,
  type Shape,
  type Variant,
} from "./model.ts";
import { readBlock } from "./parse.ts";
import type { StandardResult } from "./standard.ts";

const EMPTY_RECORD: Readonly<Record<string, never>> = /* @__PURE__ */ Object.freeze({});

/**
 * A block whose shape depends on one prop, which each shape gives as a picklist, or on one
 * fragment: the first shape whose fragment of that name finds its node is read, else the first
 * shape without it.
 */
export function variant<const K extends string, const Shapes extends readonly Shape[]>(
  key: K,
  shapes: Shapes,
): Variant<K, Shapes> {
  if (!byFragment({ kind: "variant", key, shapes })) {
    for (const shape of shapes) {
      if (variantOptions(shape, key).length === 0) {
        throw new TypeError(
          `Every shape of a variant on "${key}" needs props.${key} to be a picklist.`,
        );
      }
    }
  }
  return Object.freeze({ kind: "variant", key, shapes });
}

export function block<const N extends string, S extends Shape | Variant>(
  name: N,
  shape: S,
): BlockSchema<N, BlockOutput<S>, BlockFailed<S>> {
  // SAFETY: `readBlock` builds the output from this shape, and `BlockOutput<S>` is the type of that.
  return define(name, "block", shape) as BlockSchema<N, BlockOutput<S>, BlockFailed<S>>;
}

/**
 * For a file where only the front matter matters: it checks the props and ignores the Markdown.
 * With `loose`, a key the props do not name raises no issue.
 */
export function frontmatter<P extends Record<string, Prop>>(
  props: P,
  options?: { loose?: true },
): BlockSchema<"frontmatter", RecordOutput<P>> {
  // SAFETY: `readBlock` builds the output from these props, and `RecordOutput` is the type of that.
  return define("frontmatter", "frontmatter", {
    props,
    fragments: {},
    loose: options?.loose,
  }) as BlockSchema<"frontmatter", RecordOutput<P>>;
}

function define<N extends string>(
  name: N,
  type: BlockSchema["type"],
  shape: Shape | Variant,
): BlockSchema<N> {
  const variants = "shapes" in shape ? shape : undefined;
  const plain: Shape = variants ? {} : (shape as Shape);
  for (const one of variants ? variants.shapes : [plain]) {
    const { props, fragments } = one;
    if (props && fragments === undefined && Object.hasOwn(props, "body")) {
      throw new TypeError(
        `${name} has a prop named "body", which is where the content of a block with no fragments goes. Rename the prop, or write fragments: {} for a block that takes no content.`,
      );
    }
    for (const key of one.slots ?? []) {
      if (!fragments || !Object.hasOwn(fragments, key) || one.sections?.includes(key)) {
        throw new TypeError(
          `${name} lists "${key}" in slots, which takes the names of fragments that are not sections. Add the fragment, or remove the name.`,
        );
      }
    }
    for (const key of one.sections ?? []) {
      const fragment = own(fragments, key);
      const read = fragment && view(fragment).schema;
      if (!read) {
        throw new TypeError(
          `${name} lists "${key}" in sections, which takes the names of fragments that are a block schema or an \`array\` of one. Add that fragment, or remove the name.`,
        );
      }
      // Without a depth every heading would open a section, and a sub-heading would end one.
      if (sectionDepth(read) === undefined) {
        throw new TypeError(
          `${read.name} is a section of ${name}, so its first heading needs a depth, as in heading(text(), { depth: 2 }): that heading opens each section.`,
        );
      }
    }
    // The output is one flat object, so a name on both sides would hide one of the two values.
    if (props && fragments) {
      for (const key of Object.keys(props)) {
        if (Object.hasOwn(fragments, key)) {
          throw new TypeError(
            `${name} uses "${key}" for a prop and a fragment. Rename one: both land in the same object.`,
          );
        }
      }
    }
  }

  return seal({
    kind: "block",
    type,
    name,
    ...(plain.title !== undefined && { title: plain.title }),
    ...(plain.description !== undefined && { description: plain.description }),
    props: plain.props ? Object.freeze({ ...plain.props }) : EMPTY_RECORD,
    fragments: variants ? EMPTY_RECORD : Object.freeze({ ...withBody(plain).fragments }),
    ...(plain.slots !== undefined && { slots: Object.freeze([...plain.slots]) }),
    ...(plain.sections !== undefined && { sections: Object.freeze([...plain.sections]) }),
    ...(plain.example !== undefined && { example: plain.example }),
    ...(plain.loose === true && { loose: true as const }),
    ...(variants && {
      variant: Object.freeze({ ...variants, shapes: variants.shapes.map(withBody) }),
    }),
  });
}

/** A shape that names no fragments takes any Markdown, as `body`. `fragments: {}` takes none. */
function withBody(shape: Shape): Shape {
  return shape.fragments === undefined
    ? Object.freeze({ ...shape, fragments: Object.freeze({ body: richText() }) })
    : shape;
}

/** The same block with these checks on its whole output. `pipe` calls it. */
export function withChecks(schema: BlockSchema, pipe: readonly Action<never>[]): BlockSchema {
  return seal({ ...schema, pipe });
}

// `validate` reads with the frozen schema it belongs to, so a copy gets its own.
function seal<N extends string>(fields: Omit<BlockSchema<N>, "~standard">): BlockSchema<N> {
  const schema: BlockSchema<N> = Object.freeze({
    ...fields,
    "~standard": Object.freeze({
      version: 1,
      vendor: "markshape",
      validate: (value: unknown): StandardResult<unknown> => {
        const { output, issues } = readBlock(schema, value, false);
        return issues.length === 0
          ? { value: output }
          : { issues: issues.map(({ message, path }) => ({ message, path })) };
      },
    }),
  });
  return schema;
}
