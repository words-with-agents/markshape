import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { toDescription } from "../src/description.ts";
import * as m from "../src/index.ts";
import { TrailCard, block, list, marmotRidge } from "./fixtures/trail-card.ts";

test("blocks implement Standard Schema v1", () => {
  expect(TrailCard["~standard"]).toMatchObject({ version: 1, vendor: "markshape" });
  expect(TrailCard["~standard"].validate(marmotRidge())).toMatchObject({
    value: { title: "Marmot Ridge" },
  });
  expect(TrailCard["~standard"].validate("not a block")).toHaveProperty("issues");
  const broken = marmotRidge();
  broken.children[2] = list("Climb 320 m");
  expect(TrailCard["~standard"].validate(broken)).toMatchObject({
    issues: [{ path: ["stats", 0] }],
  });
});

test("Valibot, Zod, optional(validator), and async validator props", () => {
  const Stage = m.block("stage", {
    props: {
      day: v.pipe(v.string(), v.transform(Number), v.integer("Whole number")),
      huts: v.optional(v.number(), 1),
      tags: z.array(z.string()).optional(),
      beds: m.optional(z.number().int()),
      note: m.optional(v.string()),
    },
  });
  expect(m.safeParse(Stage, block("stage", { day: "3", tags: ["hut"] }))).toMatchObject({
    success: true,
    output: { day: 3, huts: 1, tags: ["hut"] },
  });
  expect(
    m
      .safeParse(Stage, block("stage", { day: "2.5", beds: 1.5 }))
      .issues.map((i) => [i.code, i.path]),
  ).toEqual([
    ["prop-invalid", ["day"]],
    ["prop-invalid", ["beds"]],
  ]);
  expect(m.safeParse(Stage, block("stage", {})).issues[0]).toMatchObject({
    code: "prop-missing",
    path: ["day"],
  });
  expect(m.toJsonSchema(Stage).required).toEqual(["day"]);
  expect(toDescription(Stage).props).toMatchObject({
    day: { required: true },
    beds: { required: false },
  });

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
