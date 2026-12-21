import type { CommentNode, ElementNode, ElementNodeAttributes, Node as ComarkNode } from "comark";
import * as v from "valibot";
import { expectTypeOf, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import type { Attrs, Comment, Element, Node } from "../src/types.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

test("InferOutput, InferInput, InferFailed, atoms, and pipe typing", () => {
  expectTypeOf<m.InferOutput<typeof TrailCard>>().toEqualTypeOf<{
    href?: string;
    variant: "plain" | "outline";
    title: string;
    stats: { label: string; value: m.Nodes }[];
    body: m.RichText;
  }>();
  expectTypeOf<m.InferInput<typeof TrailCard>>().toEqualTypeOf<{
    href?: string;
    variant: "plain" | "outline";
    title: string;
    stats: { label: string; value: m.Nodes }[];
    body: m.Nodes;
  }>();
  expectTypeOf<m.InferOutput<typeof TrailCard>>().toExtend<m.InferInput<typeof TrailCard>>();

  expectTypeOf(m.flag(m.picklist(["x", "y"]))).toEqualTypeOf<m.Scalar<boolean | "x" | "y">>();
  expectTypeOf(m.bound(m.number())).toEqualTypeOf<m.Scalar<number>>();
  expectTypeOf(m.array(m.string())).toEqualTypeOf<m.Scalar<string[]>>();
  expectTypeOf(m.array(m.link())).toEqualTypeOf<
    m.Fragment<{ href: string; text: string; title?: string }[]>
  >();

  // @ts-expect-error a scalar array is a prop, not a fragment
  m.block("x", { fragments: { tags: m.array(m.string()) } });
  // @ts-expect-error number has no length
  m.pipe(m.number(), m.minLength(1));
  // @ts-expect-error fallback must match picklist options
  m.optional(m.picklist(["easy", "hard"]), "steep");
  // @ts-expect-error loose is true or omitted
  m.block("x", { loose: false });
  // @ts-expect-error meta title must be string
  m.meta({ title: 1 });
});

test("variants, nested blocks, Standard Schema, default body, richText props, and recursive refs", () => {
  const Mark = m.block("mark", { props: { x: m.number() }, fragments: { note: m.richText() } });
  const Hero = m.block("hero", { fragments: { title: m.heading() } });
  const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
  const Page = m.block("page", {
    props: {
      day: v.pipe(v.string(), v.transform(Number)),
      beds: m.optional(z.number()),
      lead: m.richText(),
    },
    fragments: {
      marks: m.array(Mark),
      sections: m.array([Hero, Cta]),
      body: m.richText(),
    },
  });
  expectTypeOf<m.InferOutput<typeof Page>>().toEqualTypeOf<{
    day: number;
    beds?: number;
    lead: m.Nodes;
    marks: { x: number; note: m.RichText }[];
    sections: ({ block: "hero"; title: string } | { block: "cta"; to: string })[];
    body: m.RichText;
  }>();
  expectTypeOf<m.InferFailed<typeof Page>["marks"]>().toEqualTypeOf<
    { x?: number; note?: m.RichText }[] | undefined
  >();

  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["tip"]) } },
      { props: { type: m.picklist(["closed"]) }, fragments: {} },
    ]),
  );
  expectTypeOf<m.InferOutput<typeof Notice>>().toEqualTypeOf<
    { type: "tip"; body: m.RichText } | { type: "closed" }
  >();
  expectTypeOf<
    m.InferOutput<ReturnType<typeof m.frontmatter<{ name: ReturnType<typeof m.string> }>>>
  >().toEqualTypeOf<{
    name: string;
  }>();

  interface Entry {
    label: m.Nodes;
    children?: Entry[];
  }
  const Entry = m.block("entry", {
    fragments: { label: m.paragraph(), children: m.optional(m.list<Entry>("entry")) },
  });
  expectTypeOf<m.InferOutput<typeof Entry>>().toEqualTypeOf<{
    label: m.Nodes;
    children?: Entry[];
  }>();
});

test("node types assign both ways with Comark", () => {
  expectTypeOf<Element>().toExtend<ElementNode>();
  expectTypeOf<ElementNode>().toExtend<Element>();
  expectTypeOf<Comment>().toExtend<CommentNode>();
  expectTypeOf<CommentNode>().toExtend<Comment>();
  expectTypeOf<Node>().toExtend<ComarkNode>();
  expectTypeOf<ComarkNode>().toExtend<Node>();
  expectTypeOf<Attrs>().toExtend<ElementNodeAttributes>();
  expectTypeOf<ElementNodeAttributes>().toExtend<Attrs>();
});
