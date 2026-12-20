// `markshape/vue`: the renderer binding. `Nodes` draws inline and block nodes; `Props<T>` types the
// component of a block.
import { defineComponent, h } from "vue";
import type { Component, DefineSetupFnComponent, PropType, VNodeChild } from "vue";
import { own } from "./attrs.ts";
import { draw, type Drawn } from "./draw.ts";
import { shapesOf, view, type AtomView, type BlockSchema, type InferOutput } from "./model.ts";
import { isStandardSchema, jsonSchemaOf } from "./standard.ts";
import type { Nodes as NodeList, RichText } from "./types.ts";

export type { Node, RichText } from "./types.ts";
export type Nodes = NodeList;

export type Props<T> = {
  [K in keyof T as [NonNullable<T[K]>] extends [RichText] ? never : K]: T[K];
};

type Keys<T> = T extends unknown ? keyof T : never;
type Value<T, K> = T extends unknown ? (K extends keyof T ? T[K] : undefined) : never;

export type PropOptions<T> = {
  [
    K in Keys<T> as [NonNullable<Value<T, K>>] extends [RichText] ? never : K
  ]: undefined extends Value<T, K>
    ? { type: PropType<Exclude<Value<T, K>, undefined>>; required: false }
    : { type: PropType<Value<T, K>>; required: true };
};

const ATOM_TYPES = {
  string: String,
  picklist: String,
  text: String,
  number: Number,
  boolean: Boolean,
  richText: Array,
  list: Array,
  array: Array,
  quote: Array,
} satisfies Record<string, PropType<unknown>>;

const JSON_TYPES = {
  string: String,
  number: Number,
  integer: Number,
  boolean: Boolean,
  array: Array,
  object: Object,
} satisfies Record<string, PropType<unknown>>;

function runtimeType(atom: AtomView): PropType<unknown> | null {
  if (atom.type === "bound") return atom.of ? runtimeType(view(atom.of)) : null;
  if (atom.part && (atom.type === "heading" || atom.type === "paragraph"))
    return runtimeType(view(atom.part));
  // SAFETY: Vue takes a list of constructors, and a flag is `true` or what its schema reads.
  if (atom.type === "flag")
    return [Boolean, atom.of ? runtimeType(view(atom.of)) : String] as PropType<unknown>;
  if (atom.type === "table") return atom.rest ? Object : Array;
  return own(ATOM_TYPES, atom.type) ?? Object;
}

export function propsOf<S extends BlockSchema>(schema: S): PropOptions<InferOutput<S>> {
  const shapes = shapesOf(schema);
  const options: Record<string, object> = {};
  for (const shape of shapes) {
    const fragments = shape.fragments ?? {};
    for (const [name, prop] of Object.entries({ ...shape.props, ...fragments })) {
      if (isStandardSchema(prop)) {
        const type = jsonSchemaOf(prop, "output")?.type;
        options[name] = {
          type: typeof type === "string" ? (own(JSON_TYPES, type) ?? null) : null,
        };
      } else if (prop.type !== "richText" || !Object.hasOwn(fragments, name)) {
        const atom = view(prop);
        const { fallback, optional } = atom;
        options[name] = {
          type: runtimeType(atom),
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
  components?: Record<string, Component>;
}

function render(drawn: Drawn[], components: Record<string, Component>): VNodeChild[] {
  return drawn.map((one) => {
    if (typeof one === "string") return one;
    if (!("block" in one))
      return h(one.tag, one.attrs, one.children && render(one.children, components));
    const component = own(components, one.block);
    const children = (): VNodeChild[] => render(one.children, components);
    return component ? h(component, one.props, { default: children }) : children();
  });
}

export const Nodes: DefineSetupFnComponent<NodesProps> = defineComponent(
  (props: NodesProps) => () => render(draw(props.of), props.components ?? {}),
  { name: "Nodes", props: ["of", "components"] },
);
