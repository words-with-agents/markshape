import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { toDescription } from "../src/description.ts";
import * as m from "../src/index.ts";
import { TrailCard, block } from "./fixtures/trail-card.ts";

const Stage = m.block("stage", {
  props: {
    day: v.pipe(v.string(), v.transform(Number), v.integer("Write the day as a whole number")),
    tags: z.array(z.string()).optional(),
    huts: v.optional(v.number(), 1),
  },
});

test("validate rejects non-block input and reports missing or invalid validator props", () => {
  expect(TrailCard["~standard"].validate("not a block")).toHaveProperty("issues");
  expect(m.safeParse(Stage, block("stage", { day: "3", tags: ["hut", "pass"] }))).toMatchObject({
    success: true,
    output: { day: 3, tags: ["hut", "pass"], huts: 1 },
  });
  expect(m.safeParse(Stage, block("stage", { day: "2.5", tags: "hut" })).issues).toMatchObject([
    { code: "prop-invalid", path: ["day"] },
    { code: "prop-invalid", path: ["tags"] },
  ]);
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

test("optional around a validator accepts absence, validates values, and marks the prop optional", () => {
  const Hut = m.block("hut", {
    props: {
      beds: z.number().int(),
      wrapped: m.optional(z.number().int()),
      own: z.string().optional(),
      valibot: m.optional(v.string()),
    },
  });

  expect(m.safeParse(Hut, block("hut", { beds: 2 }))).toMatchObject({
    success: true,
    output: { beds: 2 },
  });
  expect(m.safeParse(Hut, block("hut", { beds: 2, wrapped: 4, valibot: "dry" }))).toMatchObject({
    output: { beds: 2, wrapped: 4, valibot: "dry" },
  });
  expect(m.safeParse(Hut, block("hut", { beds: 2, wrapped: 1.5 })).issues).toMatchObject([
    { code: "prop-invalid", path: ["wrapped"] },
  ]);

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
