// `markshape/vue`: the renderer binding. `Nodes` draws inline and block nodes; `Props<T>` types the
// component of a block.
import { defineComponent, h } from "vue";
import type { Component, DefineSetupFnComponent, VNodeChild } from "vue";
import { draw, own } from "./draw.ts";
import type { Drawn } from "./draw.ts";
import type { Nodes as NodeList } from "./types.ts";

export type { Node, Rest } from "./types.ts";
/** A list of nodes, as in `markshape`. The component of the same name renders one. */
export type Nodes = NodeList;

/**
 * The props of the component that renders a block: its output as it is, for `defineProps<T>()`.
 * The key `rest()` filled is also what the binding puts in the default slot.
 */
export type Props<T> = T;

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
