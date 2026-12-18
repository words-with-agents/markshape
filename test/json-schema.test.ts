import * as v from "valibot";
import { expect, test } from "vite-plus/test";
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
        m.pattern(/^[A-Z]+$/, "Write capitals."),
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
