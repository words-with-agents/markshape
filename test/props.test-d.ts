// The `Props<T>` half of scenario 5, and the component signatures the launch post's snippets rely on.
import type { ReactNode } from "react";
import type { Snippet } from "svelte";
import { expectTypeOf, test } from "vite-plus/test";
import { defineComponent, h } from "vue";
import * as v from "valibot";
import { z } from "zod";
import * as m from "../src/index.ts";
import type { Props as ReactProps } from "../src/react.ts";
import type { Props as SvelteProps } from "../src/svelte.ts";
import type { Nodes, RichText } from "../src/types.ts";
import { propsOf } from "../src/vue.ts";
import type { Props as VueProps } from "../src/vue.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

// What `InferOutput` gives for the trail card of SPEC.md.
interface Trail {
  href?: string;
  variant: "plain" | "outline";
  title: string;
  stats: { label: string; value: Nodes }[];
  body: RichText;
}
type Kept = Omit<Trail, "body">;

test("vue leaves the rich text to the default slot", () => {
  expectTypeOf<VueProps<Trail>>().toEqualTypeOf<Kept>();
  // The body of a block with no fragments is that slot too.
  const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
  expectTypeOf<VueProps<m.InferOutput<typeof Note>>>().toEqualTypeOf<{ tone: "info" | "warn" }>();
  expectTypeOf(propsOf(Note)).not.toHaveProperty("body");
});

test("an optional validator prop is an optional key in each renderer's props", () => {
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
});

test("propsOf types the props a Vue component declares", () => {
  defineComponent({
    props: propsOf(TrailCard),
    setup(props) {
      expectTypeOf(props.href).toEqualTypeOf<string | undefined>();
      expectTypeOf(props.variant).toEqualTypeOf<"plain" | "outline">();
      expectTypeOf(props.title).toEqualTypeOf<string>();
      expectTypeOf(props.stats).toEqualTypeOf<{ label: string; value: Nodes }[]>();
      expectTypeOf(props).not.toHaveProperty("body");
      return () => h("article", props.title);
    },
  });

  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]), until: m.string() } },
      { props: { type: m.picklist(["tip"]) }, fragments: { body: m.richText() } },
    ]),
  );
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

test("react moves the rich text to children", () => {
  expectTypeOf<Omit<ReactProps<Trail>, "children">>().toEqualTypeOf<Kept>();
  expectTypeOf<ReactProps<Trail>["children"]>().toEqualTypeOf<ReactNode>();
  expectTypeOf<ReactProps<Trail>>().not.toHaveProperty("body");
  expectTypeOf<ReactProps<{ body?: RichText }>>().not.toHaveProperty("body");
});

test("svelte moves the rich text to the children snippet", () => {
  expectTypeOf<Omit<SvelteProps<Trail>, "children">>().toEqualTypeOf<Kept>();
  expectTypeOf<SvelteProps<Trail>["children"]>().toEqualTypeOf<Snippet | undefined>();
  expectTypeOf<SvelteProps<Trail>>().not.toHaveProperty("body");
});

test("a renderer cannot read a prop the schema lacks, and a required prop is not optional", () => {
  type Card = m.InferOutput<typeof TrailCard>;

  // @ts-expect-error The schema has no `stars`.
  const ReactCard = ({ title, stars }: ReactProps<Card>): ReactNode => `${title}${stars}`;
  expectTypeOf(ReactCard).toBeFunction();
  defineComponent({
    props: propsOf(TrailCard),
    setup(props) {
      // @ts-expect-error The schema has no `stars`.
      return () => h("article", props.stars);
    },
  });

  // @ts-expect-error `title` is required.
  const title: ReactProps<Card>["title"] = undefined;
  const href: ReactProps<Card>["href"] = undefined;
  expectTypeOf([title, href]).toBeArray();
  expectTypeOf<ReactProps<Card>["title"]>().toEqualTypeOf<string>();
  expectTypeOf<ReactProps<Card>["href"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<undefined>().not.toExtend<VueProps<Card>["title"]>();
  expectTypeOf<undefined>().not.toExtend<SvelteProps<Card>["title"]>();
});

test("a rich text prop stays a prop of the component, and the rich text fragment is the slot", () => {
  const Card = m.block("card", { props: { title: m.richText() } });
  type Output = m.InferOutput<typeof Card>;

  expectTypeOf<ReactProps<Output>["title"]>().toEqualTypeOf<Nodes>();
  expectTypeOf<VueProps<Output>>().toEqualTypeOf<{ title: Nodes }>();
  expectTypeOf<SvelteProps<Output>["title"]>().toEqualTypeOf<Nodes>();
  expectTypeOf(propsOf(Card).title.required).toEqualTypeOf<true>();
});
