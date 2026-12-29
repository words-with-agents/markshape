// `markshape/vue`: the renderer binding. `Nodes` draws inline and block nodes; `Props<T>` types the
// component of a block.
import { createTextVNode, defineComponent, Fragment, h, isProxy, withMemo } from "vue";
import type { Component, DefineSetupFnComponent, PropType, VNode } from "vue";
import { own } from "./attrs.ts";
import { draw, type ComponentProps, type Drawn } from "./draw.ts";
import { shapesOf, view, type AtomView, type BlockSchema, type InferOutput } from "./model.ts";
import { isStandardSchema, jsonSchemaOf } from "./standard.ts";
import type { Nodes as NodeList, RichText } from "./types.ts";

export type { Node, RichText } from "./types.ts";
/** A list of nodes, as in `markshape`. The component of the same name renders one. */
export type Nodes = NodeList;

/** The props of the component that renders a block: its output, without the key a `richText()` fragment filled, which is the default slot. */
export type Props<T> = ComponentProps<T>;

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

interface RuntimeProp {
  type: PropType<unknown> | null;
  required?: boolean;
  default?: unknown;
}

function mergeType(
  left: PropType<unknown> | null,
  right: PropType<unknown> | null,
): PropType<unknown> | null {
  if (left === null || right === null) return null;
  const unique = [
    ...new Set([
      ...(Array.isArray(left) ? left : [left]),
      ...(Array.isArray(right) ? right : [right]),
    ]),
  ];
  // Vue casts empty and name-matching strings to true when Boolean comes first.
  // A standalone flag deliberately keeps Boolean first.
  if (right === String && unique.includes(Boolean) && unique[0] !== String) {
    unique.splice(unique.indexOf(String), 1);
    unique.unshift(String);
  }
  // SAFETY: Vue accepts a single constructor or a list of constructors as `PropType<unknown>`.
  return (unique.length === 1 ? unique[0] : unique) as PropType<unknown>;
}

/** The constructor Vue checks a value against in development. */
function runtimeType(atom: AtomView): PropType<unknown> | null {
  // A bound prop is what its schema reads, and any value without one.
  if (atom.type === "bound") return atom.of ? runtimeType(view(atom.of)) : null;
  if (atom.part && (atom.type === "heading" || atom.type === "paragraph"))
    return runtimeType(view(atom.part));
  if (atom.type === "flag") {
    const type = atom.of ? runtimeType(view(atom.of)) : String;
    return type === String ? [Boolean, String] : mergeType(Boolean, type);
  }
  // With free columns a table is `{ headers, rows }`.
  if (atom.type === "table") return atom.rest ? Object : Array;
  // An entry, a code block, an image and a link fall back to Object.
  return own(ATOM_TYPES, atom.type) ?? Object;
}

/**
 * The props of a block for `defineProps(propsOf(TrailCard))`, which is how a single-file component
 * gets them from the schema: its compiler cannot read `defineProps<Trail>()`, since it resolves no
 * inferred type. Every prop and fragment is a prop, with the fallback of an optional one as its
 * default. The key a `richText()` fragment fills is left out, because that content is the default slot.
 */
export function propsOf<S extends BlockSchema>(schema: S): PropOptions<InferOutput<S>> {
  const shapes = shapesOf(schema);
  const options: Record<string, RuntimeProp> = {};
  for (const shape of shapes) {
    const fragments = shape.fragments ?? {};
    for (const [name, prop] of Object.entries({ ...shape.props, ...fragments })) {
      let next: RuntimeProp | undefined;
      // A validator from another library says what Vue can check only through its JSON Schema.
      if (isStandardSchema(prop)) {
        const type = jsonSchemaOf(prop, "output")?.type;
        next = {
          type: typeof type === "string" ? (own(JSON_TYPES, type) ?? null) : null,
        };
        // Rich text is the slot as a fragment, and a list of nodes as a prop.
      } else if (prop.type !== "richText" || !Object.hasOwn(fragments, name)) {
        const atom = view(prop);
        const { fallback, optional } = atom;
        next = {
          type: runtimeType(atom),
          // A key of one variant is not there in another.
          required: !optional && shapes.length === 1,
          ...(fallback !== undefined && { default: fallback }),
        };
      }
      if (!next) continue;
      const previous = own(options, name);
      options[name] = previous
        ? {
            ...(next.required === undefined ? {} : { required: next.required }),
            type: mergeType(previous.type, next.type),
            ...(next.default !== undefined &&
              Object.is(previous.default, next.default) && { default: next.default }),
          }
        : next;
    }
  }
  // Compare raw fallbacks before wrapping object defaults in Vue factories.
  for (const option of Object.values(options)) {
    const fallback = option.default;
    if (typeof fallback === "object") option.default = () => fallback;
  }
  // SAFETY: one entry per key of the output but the rich text, which is what `PropOptions` lists.
  return options as PropOptions<InferOutput<S>>;
}

export interface NodesProps {
  of: NodeList;
  /** The component of each block that can sit inside the nodes, by block name. */
  components?: Record<string, Component>;
}

function render(drawn: Drawn, components: Record<string, Component | undefined>): VNode {
  if (typeof drawn === "string") return createTextVNode(drawn);
  const { children: inside } = drawn;
  const children = (): VNode[] => (inside ?? []).map((one) => render(one, components));
  if (!("block" in drawn)) return h(drawn.tag, drawn.attrs, inside && children());
  const component = own(components, drawn.block);
  // A block nobody registered a component for still shows its content.
  return component ? h(component, drawn.props, { default: children }) : h(Fragment, children());
}

export const Nodes: DefineSetupFnComponent<NodesProps> = defineComponent(
  (props: NodesProps) => {
    const last: VNode[] = [];
    return () => {
      const components = props.components ?? {};
      const drawings = draw(props.of, isProxy);
      last.length = Math.min(last.length, drawings.length);
      return drawings.map((drawing, i) => {
        const before = last[i];
        // `components` is often a new object on every render, so only the ones used here are compared.
        const used = drawing.blocks.map(({ name }) => own(components, name));
        const vnode = withMemo(
          [drawing, ...used],
          () => {
            // Slots can run after this registry has been replaced and edited.
            const snapshot = Object.fromEntries(
              drawing.blocks.map(({ name }, j) => [name, used[j]]),
            );
            return render(drawing.drawn, snapshot);
          },
          last,
          i,
        );
        // Vue pairs old and new by place up to the first that differs in type or key. After it, a
        // vnode that is still mounted could be paired with another one, so the rest is made again.
        if (before && (before.type !== vnode.type || before.key !== vnode.key)) last.length = i + 1;
        return vnode;
      });
    };
  },
  { name: "Nodes", props: ["of", "components"] },
);
