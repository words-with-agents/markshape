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
    if (!("block" in one)) {
      const { class: className, ...attrs } = one.attrs;
      return createElement(
        one.tag,
        { ...attrs, className },
        ...(one.children ? render(one.children, components) : []),
      );
    }
    // SAFETY: `components` uses `never` to accept any props; the block schema validates them.
    const component = own(components, one.block) as
      | ComponentType<Record<string, unknown>>
      | undefined;
    return createElement(
      component ?? Fragment,
      component ? one.props : null,
      ...render(one.children, components),
    );
  });
}

export function Nodes({ of, components = {} }: NodesProps): ReactNode {
  return createElement(Fragment, null, ...render(draw(of), components));
}
