// Types only: `pnpm typecheck` compiles this file, and a wrong inferred type is a compile error.
import * as v from "valibot";
import { expectTypeOf, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

test("InferOutput gives the flat object of the spec", () => {
  expectTypeOf<m.InferOutput<typeof TrailCard>>().toEqualTypeOf<{
    href?: string;
    variant: "plain" | "outline";
    title: string;
    stats: { label: string; value: m.Nodes }[];
    body: m.Rest;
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
    fragments: { notes: m.optional(m.rest()) },
  });
  expectTypeOf<m.InferInput<typeof Page>>().toEqualTypeOf<{ tags: string[]; notes?: m.Nodes }>();
});

test("each atom infers its output", () => {
  expectTypeOf<m.InferOutput<ReturnType<typeof m.number>>>().toEqualTypeOf<number>();
  expectTypeOf(m.heading(m.inline())).toEqualTypeOf<m.Fragment<m.Nodes>>();
  expectTypeOf(m.list()).toEqualTypeOf<m.Fragment<m.Nodes[]>>();
  expectTypeOf(m.list(m.picklist(["easy", "hard"]))).toEqualTypeOf<
    m.Fragment<("easy" | "hard")[]>
  >();
  expectTypeOf(m.table({ leg: m.text(), km: m.optional(m.number()) })).toEqualTypeOf<
    m.Fragment<{ leg: string; km?: number }[]>
  >();
  expectTypeOf(m.optional(m.string())).toEqualTypeOf<m.Scalar<string | undefined>>();
  expectTypeOf(m.optional(m.picklist(["easy", "hard"]), "easy")).toEqualTypeOf<
    m.Scalar<"easy" | "hard">
  >();
  expectTypeOf(m.pipe(m.optional(m.string()), m.url(), m.maxLength(80))).toEqualTypeOf<
    m.Scalar<string | undefined>
  >();
});

test("a pipe takes only the actions that fit its value", () => {
  m.pipe(
    m.number(),
    m.custom((value) => value > 0, "Write a number above zero."),
  );
  m.pipe(m.rest(), m.maxWords(200), m.minLength(1));
  // @ts-expect-error A number has no length.
  m.pipe(m.number(), m.minLength(1));
  // @ts-expect-error A list is not a URL.
  m.pipe(m.list(), m.url());
});

test("a fallback has the type of its atom", () => {
  // @ts-expect-error "steep" is not an option.
  m.optional(m.picklist(["easy", "hard"]), "steep");
});

test("a Valibot or a Zod prop infers its output", () => {
  const day = v.pipe(v.string(), v.transform(Number));
  const Stage = m.block("stage", {
    props: {
      day,
      tags: z.array(z.string()).optional(),
      level: m.picklist(["easy", "hard"]),
    },
  });

  expectTypeOf<m.InferOutput<typeof Stage>>().toEqualTypeOf<{
    day: number;
    tags?: string[];
    level: "easy" | "hard";
  }>();
  expectTypeOf<m.InferOutput<typeof day>>().toEqualTypeOf<number>();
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
    { type: "closed"; until: string } | { type: "weather" | "tip"; title: string }
  >();
});

test("front matter infers its props, and a block keeps its name", () => {
  const Skill = m.frontmatter({ name: m.string(), license: m.optional(m.string()) });

  expectTypeOf<m.InferOutput<typeof Skill>>().toEqualTypeOf<{ name: string; license?: string }>();
  expectTypeOf(Skill.name).toEqualTypeOf<"frontmatter">();
  expectTypeOf(TrailCard.name).toEqualTypeOf<"trail-card">();
});

test("safeParse narrows on success, and a block is a Standard Schema of its output", () => {
  const result = m.safeParse(TrailCard, { name: "trail-card", props: {}, children: [] });
  if (result.success) expectTypeOf(result.output.title).toEqualTypeOf<string>();
  else expectTypeOf(result.output.title).toEqualTypeOf<string | undefined>();

  expectTypeOf<NonNullable<(typeof TrailCard)["~standard"]["types"]>["output"]>().toEqualTypeOf<
    m.InferOutput<typeof TrailCard>
  >();
});
