// `markshape/vue`: the renderer binding. `Nodes` draws inline and block nodes; `Props<T>` types the
// component of a block.
import { defineComponent, h } from "vue";
import type { Component, DefineSetupFnComponent, PropType, VNodeChild } from "vue";
import { draw, own } from "./draw.ts";
import type { Drawn } from "./draw.ts";
import { shapesOf, view } from "./model.ts";
import type { AtomView, BlockSchema, InferOutput } from "./model.ts";
import { isStandardSchema, jsonSchemaOf } from "./standard.ts";
import type { Nodes as NodeList, RichText } from "./types.ts";

export type { Node, RichText } from "./types.ts";
/** A list of nodes, as in `markshape`. The component of the same name renders one. */
export type Nodes = NodeList;

/** The props of the component that renders a block: its output, without the key a `richText()` fragment filled, which is the default slot. */
export type Props<T> = {
  [K in keyof T as [NonNullable<T[K]>] extends [RichText] ? never : K]: T[K];
};

// A block with variants has one output per shape, so a key is looked up in each.
type Keys<T> = T extends unknown ? keyof T : never;
type Value<T, K> = T extends unknown ? (K extends keyof T ? T[K] : undefined) : never;

/**
 * What `propsOf` returns, as `defineProps` reads it. A prop with a default is `required` here: the
 * output type does not tell the two apart, and the component always gets a value for both.
 */
export type PropOptions<T> = {
  [
    K in Keys<T> as [NonNullable<Value<T, K>>] extends [RichText] ? never : K
  ]: undefined extends Value<T, K>
    ? { type: PropType<Exclude<Value<T, K>, undefined>>; required: false }
    : { type: PropType<Value<T, K>>; required: true };
};

/** The constructor Vue checks a value against in development. */
function runtimeType(atom: AtomView): PropType<unknown> | null {
  // A bound prop is what its schema reads, and any value without one.
  if (atom.type === "bound") return atom.of ? runtimeType(view(atom.of)) : null;
  if (atom.part && (atom.type === "heading" || atom.type === "paragraph")) {
    return runtimeType(view(atom.part));
  }
  switch (atom.type) {
    case "string":
    case "picklist":
    case "text":
      return String;
    case "number":
      return Number;
    case "boolean":
      return Boolean;
    case "flag":
      // SAFETY: Vue takes a list of constructors, and a flag is `true` or what its schema reads.
      return [Boolean, atom.of ? runtimeType(view(atom.of)) : String] as PropType<unknown>;
    case "table":
      // With free columns a table is `{ headers, rows }`.
      return atom.rest ? Object : Array;
    case "richText":
    case "list":
    case "array":
    case "quote":
      return Array;
    // An entry, a code block, an image and a link.
    default:
      return Object;
  }
}

/** The constructor for what another library's validator outputs, when its JSON Schema names one type. */
function describedType(described: Record<string, unknown> | undefined): PropType<unknown> | null {
  switch (described?.type) {
    case "string":
      return String;
    case "number":
    case "integer":
      return Number;
    case "boolean":
      return Boolean;
    case "array":
      return Array;
    case "object":
      return Object;
    default:
      return null;
  }
}

/**
 * The props of a block for `defineProps(propsOf(TrailCard))`, which is how a single-file component
 * gets them from the schema: its compiler cannot read `defineProps<Trail>()`, since it resolves no
 * inferred type. Every prop and fragment is a prop, with the fallback of an optional one as its
 * default. The key a `richText()` fragment fills is left out, because that content is the default slot.
 */
export function propsOf<S extends BlockSchema>(schema: S): PropOptions<InferOutput<S>> {
  const shapes = shapesOf(schema);
  const options: Record<string, object> = {};
  for (const shape of shapes) {
    const fragments = shape.fragments ?? {};
    for (const [name, prop] of Object.entries({ ...shape.props, ...fragments })) {
      // A validator from another library says what Vue can check only through its JSON Schema.
      if (isStandardSchema(prop))
        options[name] = { type: describedType(jsonSchemaOf(prop, "output")) };
      // Rich text is the slot as a fragment, and a list of nodes as a prop.
      else if (prop.type !== "richText" || !Object.hasOwn(fragments, name)) {
        const { fallback, optional } = view(prop);
        options[name] = {
          type: runtimeType(view(prop)),
          // A key of one variant is not there in another.
          required: !optional && shapes.length === 1,
          // Vue takes a list or an object as a default only from a function.
          ...(fallback !== undefined && {
            default: typeof fallback === "object" ? () => fallback : fallback,
          }),
        };
      }
    }
  }
  // SAFETY: one entry per key of the output but the rich text, which is what `PropOptions` lists.
  return options as PropOptions<InferOutput<S>>;
}

export interface NodesProps {
  of: NodeList;
  /** The component of each block that can sit inside the nodes, by block name. */
  components?: Record<string, Component>;
}

function render(drawn: Drawn[], components: Record<string, Component>): VNodeChild[] {
  return drawn.map((one) => {
    if (typeof one === "string") return one;
    if (!("block" in one)) {
      return h(one.tag, one.attrs, one.children && render(one.children, components));
    }
    const component = own(components, one.block);
    const children = (): VNodeChild[] => render(one.children, components);
    // A block nobody registered a component for still shows its content.
    return component ? h(component, one.props, { default: children }) : children();
  });
}

export const Nodes: DefineSetupFnComponent<NodesProps> = defineComponent(
  (props: NodesProps) => () => render(draw(props.of), props.components ?? {}),
  { name: "Nodes", props: ["of", "components"] },
);
