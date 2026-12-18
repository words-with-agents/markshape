import * as v from "valibot";
import { describe, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import type { Block } from "../src/types.ts";

// --- Small: 2 props (TrailCard props) ---

const smallProps = {
  href: "/routes/marmot-ridge",
  variant: "outline",
};
const smallBlock: Block = { name: "frontmatter", props: smallProps, children: [] };

const mSmall = m.frontmatter({
  href: m.optional(m.pipe(m.string(), m.url())),
  variant: m.optional(m.picklist(["plain", "outline"]), "plain"),
});

const vSmall = v.object({
  href: v.optional(v.pipe(v.string(), v.minLength(1))),
  variant: v.optional(v.picklist(["plain", "outline"]), "plain"),
});

const zSmall = z.object({
  href: z.string().min(1).optional(),
  variant: z.enum(["plain", "outline"]).default("plain"),
});

// --- Medium: 10 props (Chart-like props) ---

const mediumProps = {
  type: "line",
  x: "Quarter",
  y: "Before, After",
  title: "Latency over time",
  description: "P50 across releases",
  unit: "ms",
  better: "lower",
  labels: true,
  horizontal: false,
  limit: 100,
};
const mediumBlock: Block = { name: "frontmatter", props: mediumProps, children: [] };

const mMedium = m.frontmatter({
  type: m.picklist(["bar", "line", "area", "scatter", "pie"]),
  x: m.string(),
  y: m.string(),
  title: m.optional(m.string()),
  description: m.optional(m.string()),
  unit: m.optional(m.string()),
  better: m.optional(m.picklist(["higher", "lower"])),
  labels: m.optional(m.boolean(), false),
  horizontal: m.optional(m.boolean(), false),
  limit: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1), m.maxValue(1000))),
});

const vMedium = v.object({
  type: v.picklist(["bar", "line", "area", "scatter", "pie"]),
  x: v.string(),
  y: v.string(),
  title: v.optional(v.string()),
  description: v.optional(v.string()),
  unit: v.optional(v.string()),
  better: v.optional(v.picklist(["higher", "lower"])),
  labels: v.optional(v.boolean(), false),
  horizontal: v.optional(v.boolean(), false),
  limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1000))),
});

const zMedium = z.object({
  type: z.enum(["bar", "line", "area", "scatter", "pie"]),
  x: z.string(),
  y: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  unit: z.string().optional(),
  better: z.enum(["higher", "lower"]).optional(),
  labels: z.boolean().default(false),
  horizontal: z.boolean().default(false),
  limit: z.number().int().min(1).max(1000).optional(),
});

// --- Large: 25 props ---

const largeProps: Record<string, unknown> = {};
const mLargeShape: Record<string, m.Scalar<unknown>> = {};
const vLargeShape: Record<string, v.GenericSchema> = {};
const zLargeShape: Record<string, z.ZodType> = {};

for (let i = 0; i < 25; i++) {
  const key = `field${i}`;
  if (i % 3 === 0) {
    largeProps[key] = `value-${i}`;
    mLargeShape[key] = m.pipe(m.string(), m.minLength(1), m.maxLength(64));
    vLargeShape[key] = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
    zLargeShape[key] = z.string().min(1).max(64);
  } else if (i % 3 === 1) {
    largeProps[key] = i * 10;
    mLargeShape[key] = m.pipe(m.number(), m.integer(), m.minValue(0));
    vLargeShape[key] = v.pipe(v.number(), v.integer(), v.minValue(0));
    zLargeShape[key] = z.number().int().min(0);
  } else {
    largeProps[key] = i % 2 === 0;
    mLargeShape[key] = m.boolean();
    vLargeShape[key] = v.boolean();
    zLargeShape[key] = z.boolean();
  }
}

const largeBlock: Block = { name: "frontmatter", props: largeProps, children: [] };
const mLarge = m.frontmatter(mLargeShape);
const vLarge = v.object(vLargeShape);
const zLarge = z.object(zLargeShape);

const OPTS = { time: 300, warmupTime: 80 };

describe("reference: props validation (markshape vs Valibot vs Zod)", () => {
  test("small (2 props)", async ({ bench }) => {
    await bench.compare(
      bench("markshape", () => {
        m.safeParse(mSmall, smallBlock);
      }),
      bench("valibot", () => {
        v.safeParse(vSmall, smallProps);
      }),
      bench("zod", () => {
        zSmall.safeParse(smallProps);
      }),
      OPTS,
    );
  });

  test("medium (10 props)", async ({ bench }) => {
    await bench.compare(
      bench("markshape", () => {
        m.safeParse(mMedium, mediumBlock);
      }),
      bench("valibot", () => {
        v.safeParse(vMedium, mediumProps);
      }),
      bench("zod", () => {
        zMedium.safeParse(mediumProps);
      }),
      OPTS,
    );
  });

  test("large (25 props)", async ({ bench }) => {
    await bench.compare(
      bench("markshape", () => {
        m.safeParse(mLarge, largeBlock);
      }),
      bench("valibot", () => {
        v.safeParse(vLarge, largeProps);
      }),
      bench("zod", () => {
        zLarge.safeParse(largeProps);
      }),
      OPTS,
    );
  });
});
