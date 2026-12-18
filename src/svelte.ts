// `markshape/svelte`: the renderer binding. `Nodes` draws inline and block nodes; `Props<T>` types the
// component of a block.
import type { Component, Snippet } from "svelte";
import Source from "./svelte/Nodes.svelte";
import type { Nodes as NodeList, RichText } from "./types.ts";

export type { Node, RichText } from "./types.ts";
/** A list of nodes, as in `markshape`. The component of the same name renders one. */
export type Nodes = NodeList;

/** The props of the component that renders a block: its output, with the key a `richText()` fragment filled as the `children` snippet. */
export type Props<T> = {
  [K in keyof T as [NonNullable<T[K]>] extends [RichText] ? never : K]: T[K];
} & { children?: Snippet };

export interface NodesProps {
  of: NodeList;
  /** The component of each block that can sit inside the nodes, by block name. `never` lets a component with any props in. */
  components?: Record<string, Component<never>>;
}

export const Nodes: Component<NodesProps> = Source;
