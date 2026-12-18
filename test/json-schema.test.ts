import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

test("describes the props of the trail card and none of its fragments", () => {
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
});

test("gives types, limits, defaults and what is required", () => {
  const Stage = m.block("stage", {
    props: {
      day: m.number(),
      rest: m.optional(m.boolean(), false),
      code: m.pipe(
        m.string(),
        m.minLength(2),
        m.maxLength(4),
        m.regex(/^[A-Z]+$/, "Write capitals."),
      ),
      tags: v.array(v.string()),
      note: v.optional(v.string()),
    },
  });

  expect(m.toJsonSchema(Stage)).toMatchObject({
    properties: {
      day: { type: "number" },
      rest: { type: "boolean", default: false },
      code: { type: "string", minLength: 2, maxLength: 4, pattern: "^[A-Z]+$" },
      tags: {},
      note: {},
    },
    required: ["day", "code", "tags"],
  });
});

test("describes a Zod or Valibot prop with the JSON Schema its library gives", () => {
  const Page = m.block("page", {
    props: {
      links: z.array(z.object({ label: z.string(), to: z.string().optional() })),
      tags: toStandardJsonSchema(v.optional(v.array(v.string()))),
      note: z.string().optional(),
      day: z.string().transform(Number),
      // Zod has no JSON Schema for a date, and its converter throws.
      since: z.date(),
    },
  });

  expect(m.toJsonSchema(Page)).toEqual({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "page",
    type: "object",
    properties: {
      links: {
        type: "array",
        items: {
          type: "object",
          properties: { label: { type: "string" }, to: { type: "string" } },
          required: ["label"],
        },
      },
      tags: { type: "array", items: { type: "string" } },
      note: { type: "string" },
      day: { type: "string" },
      since: {},
    },
    required: ["links", "day", "since"],
  });
});

test("describes front matter the same way", () => {
  const Skill = m.frontmatter({
    name: m.string(),
    description: m.pipe(m.string(), m.maxLength(200)),
  });

  expect(m.toJsonSchema(Skill)).toMatchObject({
    title: "frontmatter",
    properties: { name: { type: "string" }, description: { type: "string", maxLength: 200 } },
    required: ["name", "description"],
  });
});

test("an array prop is a list of its items, required only when it needs one", () => {
  const Post = m.block("post", {
    props: {
      tags: m.pipe(m.array(m.pipe(m.string(), m.maxLength(12))), m.minLength(1), m.maxLength(5)),
      days: m.array(m.pipe(m.number(), m.integer())),
      levels: m.optional(m.array(m.picklist(["easy", "hard"])), ["easy"]),
    },
  });

  expect(m.toJsonSchema(Post)).toMatchObject({
    properties: {
      tags: { type: "array", items: { type: "string", maxLength: 12 }, minItems: 1, maxItems: 5 },
      days: { type: "array", items: { type: "integer" } },
      levels: {
        type: "array",
        items: { type: "string", enum: ["easy", "hard"] },
        default: ["easy"],
      },
    },
    required: ["tags"],
  });
});

test("lists the props of a list item's block under `$defs`", () => {
  const Task = m.block("task", {
    props: { checked: m.boolean() },
    fragments: { text: m.paragraph() },
  });
  const Checklist = m.block("checklist", { fragments: { tasks: m.array(m.list(Task)) } });

  expect(m.toJsonSchema(Checklist).$defs).toEqual({
    task: {
      title: "task",
      type: "object",
      properties: { checked: { type: "boolean" } },
      required: ["checked"],
    },
  });
});
