import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

const Summary = m.block("summary", {
  description: "One short paragraph for the top of a route page.",
  props: {
    days: m.number(),
    loop: m.optional(m.boolean()),
    code: m.pipe(m.string(), m.maxLength(4), m.pattern(/^[A-Z]+$/, "Write capitals.")),
  },
  fragments: {
    title: m.optional(m.pipe(m.heading(m.text(), { depth: 3 }), m.maxLength(60))),
    text: m.pipe(m.paragraph(), m.maxWords(40)),
    legs: m.pipe(m.table({ leg: m.text(), km: m.number() }), m.minLength(1)),
    steps: m.pipe(m.list(m.text(), { ordered: true }), m.maxLength(5)),
    track: m.optional(m.code({ lang: "xml" })),
    notes: m.pipe(m.rest(), m.minLength(1)),
  },
});

test("prints the instructions of the launch post for the trail card", () => {
  expect(m.library([TrailCard]).prompt()).toBe(
    [
      "### `::trail-card`",
      "Trail name, then one stat per line as Label: value.",
      'Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).',
      "Fragments: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).",
      "```md",
      '::trail-card{href="/routes/marmot-ridge" variant="outline"}',
      "## Marmot Ridge",
      "",
      "- Distance: **8** km",
      "::",
      "```",
    ].join("\n"),
  );
});

test("puts every limit in words", () => {
  expect(m.library([Summary]).prompt()).toBe(
    [
      "### `::summary`",
      "One short paragraph for the top of a route page.",
      "Props: `days` (number), `loop` (optional `true` or `false`), `code` (text of up to 4 characters, matching `/^[A-Z]+$/`).",
      "Fragments: optional level 3 heading of up to 60 characters (`title`), paragraph of up to 40 words (`text`), table with the columns `leg`, `km` and at least 1 row (`legs`), up to 5 numbered items (`steps`), optional `xml` code block (`track`), body (`notes`).",
    ].join("\n"),
  );
});

test("prints the JSON Schema of a Zod or Valibot prop, and says when it is optional", () => {
  const Page = m.block("page", {
    props: {
      links: z.array(z.object({ label: z.string() })),
      tags: toStandardJsonSchema(v.optional(v.array(v.string()))),
      note: v.optional(v.string()),
      size: v.number(),
    },
  });

  expect(m.library([Page]).prompt()).toBe(
    [
      "### `::page`",
      'Props: `links` (value with the JSON Schema `{"type":"array","items":{"type":"object","properties":{"label":{"type":"string"}},"required":["label"]}}`), `tags` (optional value with the JSON Schema `{"type":"array","items":{"type":"string"}}`), `note` (optional value), `size` (value).',
    ].join("\n"),
  );
});

test("prints every block, or only the named ones", () => {
  const all = m.library([TrailCard, Summary]);

  expect(all.prompt().split("\n\n### ")).toHaveLength(2);
  expect(all.prompt({ only: ["summary"] })).toBe(m.library([Summary]).prompt());
  expect(all.prompt({ only: ["missing"] })).toBe("");
});

test("writes the example through the adapter it is given", () => {
  const files: m.Adapter = {
    name: "markdown",
    read: () => [],
    write: (block) => `# ${block.name}`,
  };

  expect(m.library([TrailCard]).prompt({ adapter: files })).toContain("### `trail-card`\n");
  expect(m.library([TrailCard]).prompt({ adapter: files })).toContain("```md\n# trail-card\n```");
});

test("gets a block by its name", () => {
  const all = m.library([TrailCard, Summary]);

  expect(all.blocks).toEqual([TrailCard, Summary]);
  expect(all.get("summary")).toBe(Summary);
  expect(all.get("missing")).toBeUndefined();
});

test("throws when an example does not parse", () => {
  const Broken = m.block("broken", {
    fragments: { stats: m.pipe(m.list(m.text()), m.minLength(2)) },
    example: { stats: ["Distance: 8 km"] },
  });

  expect(() => m.library([Broken])).toThrow(
    "The example of broken does not parse. broken, stats: it has 1 item and needs at least 2. Add 1 more.",
  );
});

test("defineConfig returns the config it is given", () => {
  const config = {
    blocks: [TrailCard],
    files: { "trails/*.md": TrailCard, "CHANGELOG.md": { schema: Summary, split: "h2" as const } },
  };

  expect(m.defineConfig(config)).toBe(config);
});
