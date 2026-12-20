import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

test("prints instructions, limits, Standard Schema props, placeholders, and filters with `only`", () => {
  const out = m.prompt([TrailCard]);
  expect(out).toContain("### `::trail-card`");
  expect(out).toContain(
    'Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).',
  );
  expect(out).toContain(
    "Fragments, in this order: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).",
  );
  expect(m.prompt([TrailCard], { adapter: markdown({ name: "trail-card" }) })).toContain(
    "### `trail-card`\n",
  );
  expect(m.prompt([TrailCard], { only: ["missing"] })).toBe("");

  const Page = m.block("page", {
    title: "Page",
    props: {
      links: z.array(z.object({ label: z.string() })),
      tags: toStandardJsonSchema(v.optional(v.array(v.string()))),
      arr: m.pipe(m.array(m.string()), m.minLength(1), m.maxLength(5)),
      start: m.optional(
        m.pipe(m.number(), m.meta({ title: "Start", description: "From 1.", examples: [2] })),
        1,
      ),
    },
    fragments: {
      code: m.pipe(m.array(m.code({ lang: "sh" })), m.minLength(2)),
      links: m.list(m.link()),
    },
  });
  const pagePrompt = m.prompt([Page]);
  expect(pagePrompt).toContain("### `::page` (Page)");
  expect(pagePrompt).toContain("`start` (Start): From 1. For example `2`.");
  expect(pagePrompt).toContain("`sh` code block, at least 2 of them (`code`)");
  expect(pagePrompt).toContain("written as `:arr='[…]'` or under `arr:` in the YAML props");
  expect(pagePrompt).toContain("````md\n::page");
});

test("validates examples once, throws on invalid examples, and describes list-item blocks & variants", () => {
  let runs = 0;
  const Counted = m.pipe(
    m.block("counted", { fragments: { title: m.heading() }, example: { title: "Hi" } }),
    m.check(() => {
      runs++;
      return true;
    }, "Never."),
  );
  expect(m.prompt([Counted])).toBe(m.prompt([Counted]));
  expect(runs).toBe(1);

  const Broken = m.block("broken", { fragments: { title: m.heading() }, example: {} });
  expect(() => m.prompt([Broken])).toThrow("The example of broken does not parse.");

  const Task = m.block("task", {
    props: { checked: m.boolean() },
    fragments: { text: m.paragraph() },
  });
  const Checklist = m.block("checklist", { fragments: { tasks: m.list(Task) } });
  expect(m.prompt([Checklist])).toContain(
    "Inside each `task` item:\nA task box, `[x]` or `[ ]` (`checked`).",
  );

  const Callout = m.block(
    "callout",
    m.variant("type", [{ title: "Tip", props: { type: m.picklist(["tip"]) }, fragments: {} }]),
  );
  expect(m.prompt([Callout])).toContain('When `type` is `"tip"` (Tip):');
  expect(m.defineConfig({ blocks: [TrailCard] })).toEqual({ blocks: [TrailCard] });
});
