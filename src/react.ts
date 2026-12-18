// `markshape/react`: the renderer binding. `Nodes` draws inline and block nodes; `Props<T>` types the
// component of a block.
import { createElement, Fragment } from "react";
import type { ComponentType, ReactNode } from "react";
import { draw, own } from "./draw.ts";
import type { Drawn } from "./draw.ts";
import type { Nodes as NodeList, RichText } from "./types.ts";

export type { Node, RichText } from "./types.ts";
/** A list of nodes, as in `markshape`. The component of the same name renders one. */
export type Nodes = NodeList;

/** The props of the component that renders a block: its output, with the key a `richText()` fragment filled as `children`. */
export type Props<T> = {
  [K in keyof T as [NonNullable<T[K]>] extends [RichText] ? never : K]: T[K];
} & { children?: ReactNode };

export interface NodesProps {
  of: NodeList;
  /** The component of each block that can sit inside the nodes, by block name. `never` lets a component with any props in. */
  components?: Record<string, ComponentType<never>>;
}

function render(drawn: Drawn[], components: Record<string, ComponentType<never>>): ReactNode[] {
  return drawn.map((one) => {
    if (typeof one === "string") return one;
    // Children go in as arguments, not as an array, so React asks for no `key` on a list that never reorders.
    if (!("block" in one)) {
      const { class: className, ...attrs } = one.attrs;
      return createElement(
        one.tag,
        { ...attrs, className },
        ...(one.children ? render(one.children, components) : []),
      );
    }
    const children = render(one.children, components);
    // SAFETY: `never` is how `components` takes a component with any props. What a block passes it
    // is checked by the block's schema, not by this type.
    const component = own(components, one.block) as
      | ComponentType<Record<string, unknown>>
      | undefined;
    // A block nobody registered a component for still shows its content. It is a fragment and not
    // the array, which React takes for a list and wants a `key` on each element of.
    return createElement(component ?? Fragment, component ? one.props : null, ...children);
  });
}

export function Nodes({ of, components = {} }: NodesProps): ReactNode {
  return createElement(Fragment, null, ...render(draw(of), components));
}
