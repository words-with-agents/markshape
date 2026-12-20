// Types only: `pnpm typecheck` compiles this file, and a wrong inferred type is a compile error.
import type { CommentNode, ElementNode, ElementNodeAttributes, Node as ComarkNode } from "comark";
import * as v from "valibot";
import { expectTypeOf, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import type { Attrs, Comment, Element, Node } from "../src/types.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

test("InferOutput gives the flat object of the spec", () => {
  expectTypeOf<m.InferOutput<typeof TrailCard>>().toEqualTypeOf<{
    href?: string;
    variant: "plain" | "outline";
    title: string;
    stats: { label: string; value: m.Nodes }[];
    body: m.RichText;
  }>();
});

test("InferInput takes a plain node list where the output has Rest", () => {
  expectTypeOf<m.InferInput<typeof TrailCard>>().toEqualTypeOf<{
    href?: string;
    variant: "plain" | "outline";
    title: string;
    stats: { label: string; value: m.Nodes }[];
    body: m.Nodes;
  }>();
  expectTypeOf<m.InferOutput<typeof TrailCard>>().toExtend<m.InferInput<typeof TrailCard>>();
  expectTypeOf(m.write<typeof TrailCard>)
    .parameter(1)
    .toEqualTypeOf<m.InferInput<typeof TrailCard>>();

  const Page = m.block("page", {
    props: { tags: v.array(v.string()) },
    fragments: { notes: m.optional(m.richText()) },
  });
  expectTypeOf<m.InferInput<typeof Page>>().toEqualTypeOf<{ tags: string[]; notes?: m.Nodes }>();
});

test("a pipe takes only the actions that fit its value", () => {
  m.pipe(
    m.number(),
    m.check((value) => value > 0, "Write a number above zero."),
  );
  m.pipe(m.richText(), m.maxWords(200), m.minLength(1));
  // @ts-expect-error A number has no length.
  m.pipe(m.number(), m.minLength(1));
  // @ts-expect-error A list is not a URL.
  m.pipe(m.list(), m.url());
});

test("a fallback has the type of its atom", () => {
  // @ts-expect-error "steep" is not an option.
  m.optional(m.picklist(["easy", "hard"]), "steep");
});

test("optional around a validator makes the key optional", () => {
  const Hut = m.block("hut", { props: { beds: m.optional(z.number()), name: v.string() } });

  expectTypeOf<m.InferOutput<typeof Hut>>().toEqualTypeOf<{
    beds?: number;
    name: string;
    body: m.RichText;
  }>();
  expectTypeOf<m.InferFailed<typeof Hut>>().toEqualTypeOf<Partial<m.InferOutput<typeof Hut>>>();
});

test("a variant infers one object per shape", () => {
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]), until: m.string() } },
      { props: { type: m.picklist(["weather", "tip"]) }, fragments: { title: m.heading() } },
    ]),
  );

  expectTypeOf<m.InferOutput<typeof Notice>>().toEqualTypeOf<
    { type: "closed"; until: string; body: m.RichText } | { type: "weather" | "tip"; title: string }
  >();
});

test("a failed read types a nested block as it is kept: any key may be absent", () => {
  const Mark = m.block("annotation", {
    props: { x: m.number(), color: m.optional(m.string()) },
    fragments: { note: m.richText() },
  });
  const Shot = m.block("screenshot", {
    props: { src: m.string() },
    fragments: {
      annotations: m.pipe(m.array(Mark), m.minLength(1)),
      lead: m.optional(Mark),
      stats: m.list(m.entry({ label: m.text(), value: m.number() })),
      code: m.code(),
    },
  });
  type Kept = { x?: number; color?: string; note?: m.RichText };
  const result = m.safeParse(Shot, { name: "screenshot", props: {}, children: [] });

  if (result.success) {
    expectTypeOf(result.output).toEqualTypeOf<m.InferOutput<typeof Shot>>();
    expectTypeOf(result.output.annotations[0]!.x).toEqualTypeOf<number>();
    expectTypeOf(result.output.lead).toEqualTypeOf<
      { x: number; color?: string; note: m.RichText } | undefined
    >();
  } else {
    expectTypeOf(result.output).toEqualTypeOf<m.InferFailed<typeof Shot>>();
    expectTypeOf(result.output.annotations).toEqualTypeOf<Kept[] | undefined>();
    expectTypeOf(result.output.annotations![0]!.x).toEqualTypeOf<number | undefined>();
    expectTypeOf(result.output.lead).toEqualTypeOf<Kept | undefined>();
    // What is not a nested block is whole when it is there: an item with an issue is dropped.
    expectTypeOf(result.output.stats).toEqualTypeOf<
      { label: string; value: number }[] | undefined
    >();
    expectTypeOf(result.output.code!.value).toEqualTypeOf<string>();
  }

  // A schema without a nested block fails as before, and one typed by hand does too.
  expectTypeOf<m.InferFailed<typeof TrailCard>>().toEqualTypeOf<
    Partial<m.InferOutput<typeof TrailCard>>
  >();
  expectTypeOf<m.Result<{ a: string }>>().toEqualTypeOf<
    | { success: true; output: { a: string }; issues: []; pending: [] }
    | { success: false; output: { a?: string }; issues: m.Issue[]; pending: string[] }
  >();

  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]) }, fragments: { mark: Mark } },
      { props: { type: m.picklist(["tip"]) }, fragments: { title: m.heading() } },
    ]),
  );
  expectTypeOf<m.InferFailed<typeof Notice>>().toEqualTypeOf<
    { type?: "closed"; mark?: Kept } | { type?: "tip"; title?: string }
  >();
});

test("a list of a block schema infers one output of that block per item", () => {
  const Task = m.block("task", {
    props: { checked: m.optional(m.boolean()) },
    fragments: { text: m.paragraph(m.text()), code: m.optional(m.code()) },
  });
  const Checklist = m.block("checklist", { fragments: { tasks: m.list(Task) } });
  type Item = { checked?: boolean; text: string; code?: m.InferOutput<ReturnType<typeof m.code>> };

  expectTypeOf<m.InferOutput<typeof Checklist>>().toEqualTypeOf<{ tasks: Item[] }>();
  expectTypeOf<m.InferFailed<typeof Checklist>>().toEqualTypeOf<{ tasks?: Partial<Item>[] }>();
  expectTypeOf<m.InferInput<typeof Checklist>>().toEqualTypeOf<{ tasks: Item[] }>();
});

test("a block that holds itself takes the type written for it", () => {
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

// The core declares Comark's tree itself, since it may not import `comark`. A change of comark's
// types that stops the two from assigning both ways fails here.
test("the node types match Comark's", () => {
  expectTypeOf<Element>().toExtend<ElementNode>();
  expectTypeOf<ElementNode>().toExtend<Element>();
  expectTypeOf<Comment>().toExtend<CommentNode>();
  expectTypeOf<CommentNode>().toExtend<Comment>();
  expectTypeOf<Node>().toExtend<ComarkNode>();
  expectTypeOf<ComarkNode>().toExtend<Node>();
  expectTypeOf<Attrs>().toExtend<ElementNodeAttributes>();
  expectTypeOf<ElementNodeAttributes>().toExtend<Attrs>();
  expectTypeOf<m.Nodes>().toExtend<readonly ComarkNode[]>();
});

test("a rich text is a list of tuples", () => {
  expectTypeOf<m.RichText>().toExtend<readonly Node[]>();
  expectTypeOf<m.Block["children"]>().toEqualTypeOf<Node[]>();
  expectTypeOf<NonNullable<m.Issue["node"]>>().toEqualTypeOf<{ type: m.NodeType; tag: string }>();
});
