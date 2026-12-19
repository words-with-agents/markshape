import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { toDescription } from "../src/description.ts";
import * as m from "../src/index.ts";
import { TrailCard, block, list, marmotRidge } from "./fixtures/trail-card.ts";

const Stage = m.block("stage", {
  props: {
    day: v.pipe(v.string(), v.transform(Number), v.integer("Write the day as a whole number")),
    tags: z.array(z.string()).optional(),
    huts: v.optional(v.number(), 1),
  },
});

test("a block is a Standard Schema with the vendor markshape", () => {
  const standard = TrailCard["~standard"];

  expect(standard.version).toBe(1);
  expect(standard.vendor).toBe("markshape");
  expect(standard.validate(marmotRidge())).toMatchObject({
    value: { title: "Marmot Ridge", variant: "outline" },
  });
});

test("validate returns issues with a message and a path", () => {
  const card = marmotRidge();
  card.children[2] = list("Climb 320 m");

  expect(TrailCard["~standard"].validate(card)).toEqual({
    issues: [
      {
        message:
          'trail-card "Marmot Ridge", stats item 1: "Climb 320 m" has no colon. Write it as "Climb: 320 m".',
        path: ["stats", 0],
      },
    ],
  });
  expect(TrailCard["~standard"].validate("not a block")).toHaveProperty("issues");
});

test("a Valibot or a Zod validator checks a prop and gives its output", () => {
  const result = m.safeParse(Stage, block("stage", { day: "3", tags: ["hut", "pass"] }));

  expect(result).toMatchObject({
    success: true,
    output: { day: 3, tags: ["hut", "pass"], huts: 1 },
  });
});

test("a validator's message becomes the issue", () => {
  const { issues } = m.safeParse(Stage, block("stage", { day: "2.5", tags: "hut" }));

  expect(issues).toMatchObject([
    {
      code: "prop-invalid",
      path: ["day"],
      message: 'stage, day: "2.5" is not valid: Write the day as a whole number.',
    },
    { code: "prop-invalid", path: ["tags"] },
  ]);
});

test("a missing prop is reported as missing when its validator refuses nothing", () => {
  expect(m.safeParse(Stage, block("stage", {})).issues).toMatchObject([
    { code: "prop-missing", path: ["day"] },
  ]);
});

test("an async validator is an invalid prop", () => {
  const Slow = m.block("slow", {
    props: {
      slug: v.pipeAsync(
        v.string(),
        v.checkAsync(() => Promise.resolve(true)),
      ),
    },
  });

  expect(m.safeParse(Slow, block("slow", { slug: "marmot" })).issues).toMatchObject([
    {
      code: "prop-invalid",
      message:
        "slow, slug: its validator is async, and a block is read in one go. Use a validator that is not async.",
    },
  ]);
});

test("optional around a validator is absent as undefined and checked when present", () => {
  const Hut = m.block("hut", {
    props: { beds: m.optional(z.number().int()), note: m.optional(v.string()) },
  });

  expect(m.safeParse(Hut, block("hut", {}))).toMatchObject({ success: true, output: {} });
  expect(m.safeParse(Hut, block("hut", { beds: 4, note: "dry" }))).toMatchObject({
    output: { beds: 4, note: "dry" },
  });
  expect(m.safeParse(Hut, block("hut", { beds: 1.5 })).issues).toMatchObject([
    { code: "prop-invalid" },
  ]);
});

test("a validator prop that takes undefined, or sits in optional, is listed as optional", () => {
  const Hut = m.block("hut", {
    props: {
      beds: z.number().int(),
      wrapped: m.optional(z.string()),
      own: z.string().optional(),
      valibot: m.optional(v.string()),
    },
  });

  expect(m.toJsonSchema(Hut).required).toEqual(["beds"]);
  expect(m.prompt([Hut])).toContain("`beds` (value");
  for (const key of ["wrapped", "own", "valibot"]) {
    expect(m.prompt([Hut])).toContain(`\`${key}\` (optional `);
  }
  expect(toDescription(Hut).props).toMatchObject({
    beds: { required: true },
    wrapped: { required: false },
    own: { required: false },
  });
});
