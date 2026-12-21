// The `Props<T>` half of scenario 5, and the component signatures the launch post's snippets rely on.
import { createElement, type ReactNode } from "react";
import type { Component, Snippet } from "svelte";
import * as v from "valibot";
import { expectTypeOf, test } from "vite-plus/test";
import { defineComponent, h } from "vue";
import { z } from "zod";
import * as m from "../src/index.ts";
import { Nodes as ReactNodes, type Props as ReactProps } from "../src/react.ts";
import type { NodesProps as SvelteNodesProps, Props as SvelteProps } from "../src/svelte.ts";
import type { Nodes, RichText } from "../src/types.ts";
import { Nodes as VueNodes, propsOf, type Props as VueProps } from "../src/vue.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

interface Trail {
  href?: string;
  variant: "plain" | "outline";
  title: string;
  stats: { label: string; value: Nodes }[];
  body: RichText;
}
type Kept = Omit<Trail, "body">;

test("each renderer moves the rich text fragment to its slot or children and keeps rich text props", () => {
  expectTypeOf<VueProps<m.InferOutput<typeof TrailCard>>>().not.toHaveProperty("body");
  expectTypeOf<VueProps<Trail>>().toEqualTypeOf<Kept>();
  expectTypeOf<Omit<ReactProps<Trail>, "children">>().toEqualTypeOf<Kept>();
  expectTypeOf<ReactProps<Trail>["children"]>().toEqualTypeOf<ReactNode>();
  expectTypeOf<ReactProps<Trail>>().not.toHaveProperty("body");
  expectTypeOf<ReactProps<{ body?: RichText }>>().not.toHaveProperty("body");
  expectTypeOf<Omit<SvelteProps<Trail>, "children">>().toEqualTypeOf<Kept>();
  expectTypeOf<SvelteProps<Trail>["children"]>().toEqualTypeOf<Snippet | undefined>();
  expectTypeOf<SvelteProps<Trail>>().not.toHaveProperty("body");

  const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
  expectTypeOf<VueProps<m.InferOutput<typeof Note>>>().toEqualTypeOf<{ tone: "info" | "warn" }>();
  expectTypeOf(propsOf(Note)).not.toHaveProperty("body");

  const Card = m.block("card", { props: { title: m.richText() } });
  type CardOut = m.InferOutput<typeof Card>;
  expectTypeOf<VueProps<CardOut>>().toEqualTypeOf<{ title: Nodes }>();
  expectTypeOf<ReactProps<CardOut>["title"]>().toEqualTypeOf<Nodes>();
  expectTypeOf<SvelteProps<CardOut>["title"]>().toEqualTypeOf<Nodes>();
  expectTypeOf(propsOf(Card).title.required).toEqualTypeOf<true>();
});

test("optional validator props and nested blocks stay typed in every renderer", () => {
  const Hut = m.block("hut", { props: { beds: m.optional(z.number()), name: v.string() } });
  type Hut = m.InferOutput<typeof Hut>;
  expectTypeOf<VueProps<Hut>>().toEqualTypeOf<{ beds?: number; name: string }>();
  expectTypeOf<Pick<ReactProps<Hut>, "beds" | "name">>().toEqualTypeOf<{
    beds?: number;
    name: string;
  }>();
  expectTypeOf<Pick<SvelteProps<Hut>, "beds" | "name">>().toEqualTypeOf<{
    beds?: number;
    name: string;
  }>();

  const Tab = m.block("tab", { props: { label: m.string() }, fragments: { body: m.richText() } });
  const Tabs = m.block("tabs", {
    fragments: { lead: m.optional(Tab), tabs: m.array(Tab), body: m.richText() },
  });
  interface Tabbed {
    lead?: { label: string; body: RichText };
    tabs: { label: string; body: RichText }[];
  }
  type Output = m.InferOutput<typeof Tabs>;
  expectTypeOf<VueProps<Output>>().toEqualTypeOf<Tabbed>();
  expectTypeOf<Omit<ReactProps<Output>, "children">>().toEqualTypeOf<Tabbed>();
  expectTypeOf<Omit<SvelteProps<Output>, "children">>().toEqualTypeOf<Tabbed>();
  expectTypeOf<ReactProps<Output>["tabs"][number]["body"]>().toExtend<Nodes>();
  defineComponent({
    props: propsOf(Tabs),
    setup(props) {
      expectTypeOf(props.lead).toEqualTypeOf<{ label: string; body: RichText } | undefined>();
      expectTypeOf(props.tabs).toEqualTypeOf<{ label: string; body: RichText }[]>();
      return () => h("section", props.tabs.length);
    },
  });
  expectTypeOf<m.InferInput<typeof Tabs>["tabs"]>().toExtend<{ label: string; body: Nodes }[]>();
});

test("propsOf types component props for plain blocks and variants", () => {
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]), until: m.string() } },
      { props: { type: m.picklist(["tip"]) }, fragments: { body: m.richText() } },
    ]),
  );
  defineComponent({
    props: propsOf(TrailCard),
    setup(props) {
      expectTypeOf(props.href).toEqualTypeOf<string | undefined>();
      expectTypeOf(props.variant).toEqualTypeOf<"plain" | "outline">();
      expectTypeOf(props.title).toEqualTypeOf<string>();
      expectTypeOf(props.stats).toEqualTypeOf<{ label: string; value: Nodes }[]>();
      expectTypeOf(props).not.toHaveProperty("body");
      // @ts-expect-error The schema has no `stars`.
      h("article", props.stars);
      return () => h("article", props.title);
    },
  });
  defineComponent({
    props: propsOf(Notice),
    setup(props) {
      expectTypeOf(props.type).toEqualTypeOf<"closed" | "tip">();
      expectTypeOf(props.until).toEqualTypeOf<string | undefined>();
      expectTypeOf(props).not.toHaveProperty("body");
      return () => h("aside", props.until);
    },
  });
});

test("components map accepts typed components and rejects unknown or missing required props", () => {
  const trail = { stats: [] as Trail["stats"] };
  const ReactCard = ({ title, children }: ReactProps<Trail>): ReactNode =>
    createElement("article", null, title, children);
  createElement(ReactNodes, { of: trail.stats[0]!.value, components: { "trail-card": ReactCard } });
  const VueCard = defineComponent((props: Trail) => () => h("article", props.title), {
    props: ["title"],
  });
  h(VueNodes, { of: trail.stats[0]!.value, components: { "trail-card": VueCard } });
  expectTypeOf<Component<SvelteProps<Trail>>>().toExtend<
    NonNullable<SvelteNodesProps["components"]>[string]
  >();

  type Card = m.InferOutput<typeof TrailCard>;
  // @ts-expect-error The schema has no `stars`.
  const BadReact = ({ title, stars }: ReactProps<Card>): ReactNode => `${title}${stars}`;
  expectTypeOf(BadReact).toBeFunction();
  // @ts-expect-error `title` is required.
  const title: ReactProps<Card>["title"] = undefined;
  const href: ReactProps<Card>["href"] = undefined;
  expectTypeOf([title, href]).toBeArray();
  expectTypeOf<ReactProps<Card>["title"]>().toEqualTypeOf<string>();
  expectTypeOf<ReactProps<Card>["href"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<undefined>().not.toExtend<VueProps<Card>["title"]>();
  expectTypeOf<undefined>().not.toExtend<SvelteProps<Card>["title"]>();
});
