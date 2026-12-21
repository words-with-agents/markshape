import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

test("describes props, limits, defaults, Standard JSON Schema, arrays, meta, variants, and $defs", () => {
  expect(m.toJsonSchema(TrailCard)).toEqual({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "trail-card",
    description: "Trail name, then one stat per line as Label: value.",
    type: "object",
    properties: {
      href: { type: "string", format: "uri-reference" },
      variant: { type: "string", enum: ["plain", "outline"], default: "plain" },
    },
    required: [],
  });

  const Task = m.block("task", {
    props: { checked: m.boolean() },
    fragments: { text: m.paragraph() },
  });
  const Step = m.block("step", { fragments: { title: m.heading(m.text(), { depth: 2 }) } });
  const Complex = m.block("complex", {
    title: "Complex",
    sections: ["steps"],
    props: {
      start: m.optional(
        m.pipe(
          m.number(),
          m.integer(),
          m.minValue(1),
          m.meta({ title: "Start", placeholder: "1" }),
        ),
        1,
      ),
      tags: m.pipe(m.array(m.pipe(m.string(), m.maxLength(12))), m.minLength(1), m.maxLength(5)),
      sync: m.flag(m.string()),
      links: z.array(z.object({ label: z.string() })),
      optValibot: toStandardJsonSchema(v.optional(v.array(v.string()))),
      since: z.date(),
    },
    fragments: { tasks: m.list(Task), steps: m.array(Step) },
  });
  expect(m.toJsonSchema(Complex)).toMatchObject({
    title: "Complex",
    properties: {
      start: {
        type: "integer",
        minimum: 1,
        default: 1,
        title: "Start",
        "x-meta": { placeholder: "1" },
      },
      tags: { type: "array", items: { type: "string", maxLength: 12 }, minItems: 1, maxItems: 5 },
      sync: { anyOf: [{ type: "boolean" }, { type: "string" }] },
      links: { type: "array", items: { type: "object" } },
      optValibot: { type: "array", items: { type: "string" } },
      since: {},
    },
    required: ["tags", "sync", "links", "since"],
    $defs: { task: { title: "task" }, step: { title: "step" } },
  });

  const Callout = m.pipe(
    m.block("callout", m.variant("type", [{ title: "Tip", props: { type: m.picklist(["tip"]) } }])),
    m.meta({ title: "Callout", icon: "info" }),
  );
  expect(m.toJsonSchema(Callout)).toMatchObject({
    title: "Callout",
    "x-meta": { icon: "info" },
    oneOf: [{ title: "Tip" }],
  });
});
