import { createElement, type ReactNode } from "react";
import type { Component, Snippet } from "svelte";
import * as v from "valibot";
import { expectTypeOf, test } from "vite-plus/test";
import { defineComponent, h } from "vue";
import { z } from "zod";
import * as m from "../src/index.ts";
import { Nodes as ReactNodes, type Props as ReactProps } from "../src/react.ts";
import type { NodesProps as SvelteNodesProps, Props as SvelteProps } from "../src/svelte.ts";
import type { Nodes } from "../src/types.ts";
import { Nodes as VueNodes, propsOf, type Props as VueProps } from "../src/vue.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

type Trail = m.InferOutput<typeof TrailCard>;
type Kept = Omit<Trail, "body">;

test("Vue, React, and Svelte Props move richText fragments to slots/children and keep richText props", () => {
  expectTypeOf<VueProps<Trail>>().toEqualTypeOf<Kept>();
  expectTypeOf<Omit<ReactProps<Trail>, "children">>().toEqualTypeOf<Kept>();
  expectTypeOf<ReactProps<Trail>["children"]>().toEqualTypeOf<ReactNode>();
  expectTypeOf<Omit<SvelteProps<Trail>, "children">>().toEqualTypeOf<Kept>();
  expectTypeOf<SvelteProps<Trail>["children"]>().toEqualTypeOf<Snippet | undefined>();

  const Hut = m.block("hut", {
    props: { beds: m.optional(z.number()), name: v.string(), title: m.richText() },
  });
  type Hut = m.InferOutput<typeof Hut>;
  expectTypeOf<VueProps<Hut>>().toEqualTypeOf<{ beds?: number; name: string; title: Nodes }>();
  expectTypeOf<ReactProps<Hut>["title"]>().toEqualTypeOf<Nodes>();
  expectTypeOf<SvelteProps<Hut>["title"]>().toEqualTypeOf<Nodes>();
  expectTypeOf(propsOf(Hut).title.required).toEqualTypeOf<true>();
});

test("propsOf, nested blocks, and components prop type-check across all three renderers", () => {
  defineComponent({
    props: propsOf(TrailCard),
    setup(props) {
      expectTypeOf(props.href).toEqualTypeOf<string | undefined>();
      expectTypeOf(props.variant).toEqualTypeOf<"plain" | "outline">();
      expectTypeOf(props.title).toEqualTypeOf<string>();
      expectTypeOf(props).not.toHaveProperty("body");
      // @ts-expect-error TrailCard has no `stars`
      return () => h("article", props.stars);
    },
  });

  const ReactCard = ({ title, children }: ReactProps<Trail>): ReactNode =>
    createElement("article", null, title, children);
  createElement(ReactNodes, { of: [], components: { "trail-card": ReactCard } });
  const VueCard = defineComponent((props: Trail) => () => h("article", props.title), {
    props: ["title"],
  });
  h(VueNodes, { of: [], components: { "trail-card": VueCard } });
  expectTypeOf<Component<SvelteProps<Trail>>>().toExtend<
    NonNullable<SvelteNodesProps["components"]>[string]
  >();

  const Tab = m.block("tab", { props: { label: m.string() }, fragments: { body: m.richText() } });
  const Tabs = m.block("tabs", { fragments: { tabs: m.array(Tab), body: m.richText() } });
  expectTypeOf<ReactProps<m.InferOutput<typeof Tabs>>["tabs"][number]["body"]>().toExtend<Nodes>();
});
