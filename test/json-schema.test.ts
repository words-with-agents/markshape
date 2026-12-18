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

const Tabs = m.block("tabs", {
  title: "Tabs",
  description: "One panel per tab.",
  props: {
    start: m.optional(
      m.pipe(
        m.number(),
        m.integer(),
        m.meta({
          title: "First tab",
          description: "The tab that is open at first, counted from 1.",
          examples: [2],
          placeholder: "1",
          widget: "stepper",
        }),
      ),
      1,
    ),
    tags: m.pipe(m.array(m.string()), m.meta({ title: "Tags" })),
    sync: m.pipe(m.flag(m.string()), m.meta({ description: "Remembers the tab across pages." })),
  },
});

test("gives the labels of a block and of its props, and the other keys under x-meta", () => {
  expect(m.toJsonSchema(Tabs)).toEqual({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Tabs",
    description: "One panel per tab.",
    type: "object",
    properties: {
      start: {
        type: "integer",
        default: 1,
        title: "First tab",
        description: "The tab that is open at first, counted from 1.",
        examples: [2],
        "x-meta": { placeholder: "1", widget: "stepper" },
      },
      tags: { type: "array", items: { type: "string" }, title: "Tags" },
      sync: {
        anyOf: [{ type: "boolean" }, { type: "string" }],
        description: "Remembers the tab across pages.",
      },
    },
    required: ["sync"],
  });
});

test("labels each shape of a variant, the block around them and a nested block", () => {
  const Callout = m.pipe(
    m.block(
      "callout",
      m.variant("type", [
        { title: "Tip", props: { type: m.picklist(["tip"]) } },
        {
          title: "Warning",
          description: "Something to avoid.",
          props: { type: m.picklist(["warn"]) },
        },
      ]),
    ),
    m.meta({ title: "Callout", icon: "i-lucide-info", group: "Text" }),
  );
  const Page = m.block("page", { fragments: { tabs: Tabs, callouts: m.array(Callout) } });

  expect(m.toJsonSchema(Callout)).toMatchObject({
    title: "Callout",
    "x-meta": { icon: "i-lucide-info", group: "Text" },
    oneOf: [{ title: "Tip" }, { title: "Warning", description: "Something to avoid." }],
  });
  expect(m.toJsonSchema(Page)).toMatchObject({
    title: "page",
    $defs: { tabs: { title: "Tabs" }, callout: { title: "Callout" } },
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

test("lists the block of a section under $defs, and a slot adds nothing", () => {
  const Step = m.block("step", {
    props: { level: m.optional(m.number()) },
    fragments: { title: m.heading(m.text(), { depth: 3 }), body: m.richText() },
  });
  const Steps = m.block("steps", {
    slots: ["note"],
    sections: ["steps"],
    fragments: { steps: m.array(Step), note: m.paragraph(m.text()) },
  });

  const schema = m.toJsonSchema(Steps);

  expect(Object.keys(schema.$defs ?? {})).toEqual(["step"]);
  expect(schema.properties).toEqual({});
});
