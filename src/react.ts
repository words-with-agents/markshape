// `markshape/react`: the renderer binding. `Nodes` draws inline and block nodes; `Props<T>` types the
// component of a block.
import { createElement, Fragment } from "react";
import type { ComponentType, ReactNode } from "react";
import { draw, own } from "./draw.ts";
import type { ComponentProps, Drawing, Drawn } from "./draw.ts";
import type { Nodes as NodeList } from "./types.ts";

export type { Node, RichText } from "./types.ts";
/** A list of nodes, as in `markshape`. The component of the same name renders one. */
export type Nodes = NodeList;

/** The props of the component that renders a block: its output, with the key a `richText()` fragment filled as `children`. */
export type Props<T> = ComponentProps<T> & { children?: ReactNode };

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
    // SAFETY: `components` uses `never` to accept any props; the block schema validates them.
    const component = own(components, one.block) as
      | ComponentType<Record<string, unknown>>
      | undefined;
    // A block nobody registered a component for still shows its content. It is a fragment and not
    // the array, which React takes for a list and wants a `key` on each element of.
    return createElement(
      component ?? Fragment,
      component ? one.props : null,
      ...render(one.children, components),
    );
  });
}

// The element made of each drawing. React skips an element it gets again, and still updates a
// component inside it whose state or context changed. It is no hook, so `Nodes` stays usable in a
// server component.
const made = new WeakMap<Drawing, { used: (ComponentType<never> | undefined)[]; out: ReactNode }>();

function make(drawing: Drawing, components: Record<string, ComponentType<never>>): ReactNode {
  // `components` is often a new object on every render, so only the ones used here are compared.
  const used = drawing.blocks.map(({ name }) => own(components, name));
  const last = made.get(drawing);
  if (last && used.every((component, i) => component === last.used[i])) return last.out;
  const [out] = render([drawing.drawn], components);
  made.set(drawing, { used, out });
  return out;
}

export function Nodes({ of, components = {} }: NodesProps): ReactNode {
  return createElement(Fragment, null, ...draw(of).map((drawing) => make(drawing, components)));
}
