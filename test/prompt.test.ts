import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

const Summary = m.block("summary", {
  description: "One short paragraph for the top of a route page.",
  props: {
    days: m.number(),
    loop: m.optional(m.boolean()),
    code: m.pipe(m.string(), m.maxLength(4), m.regex(/^[A-Z]+$/, "Write capitals.")),
  },
  fragments: {
    title: m.optional(m.pipe(m.heading(m.text(), { depth: 3 }), m.maxLength(60))),
    text: m.pipe(m.paragraph(), m.maxWords(40)),
    legs: m.pipe(m.table({ leg: m.text(), km: m.number() }), m.minLength(1)),
    steps: m.pipe(m.list(m.text(), { ordered: true }), m.maxLength(5)),
    track: m.optional(m.code({ lang: "xml" })),
    notes: m.pipe(m.richText(), m.minLength(1)),
  },
});

test("prints the instructions of the launch post for the trail card", () => {
  expect(m.prompt([TrailCard])).toBe(
    [
      "### `::trail-card`",
      "Trail name, then one stat per line as Label: value.",
      'Props: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).',
      "Fragments, in this order: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).",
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
  expect(m.prompt([Summary])).toBe(
    [
      "### `::summary`",
      "One short paragraph for the top of a route page.",
      "Props: `days` (number), `loop` (optional `true` or `false`), `code` (text of up to 4 characters, matching `/^[A-Z]+$/`).",
      "Fragments, in this order: optional level 3 heading of up to 60 characters (`title`), paragraph of up to 40 words (`text`), table with the columns `leg`, `km` and at least 1 row (`legs`), up to 5 numbered items (`steps`), optional `xml` code block (`track`), body (`notes`).",
      "```md",
      '::summary{:days="1" code="text"}',
      "Text",
      "",
      "| leg | km |",
      "| --- | --- |",
      "| Leg | 1 |",
      "",
      "1. Text",
      "",
      "Text",
      "::",
      "```",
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

  expect(m.prompt([Page])).toBe(
    [
      "### `::page`",
      'Props: `links` (value with the JSON Schema `{"type":"array","items":{"type":"object","properties":{"label":{"type":"string"}},"required":["label"]}}`), `tags` (optional value with the JSON Schema `{"type":"array","items":{"type":"string"}}`), `note` (optional value), `size` (value).',
      "Fragments: optional body (`body`).",
      "```md",
      "::page",
      "::",
      "```",
    ].join("\n"),
  );
});

test("prints every block, or only the named ones", () => {
  const all = [TrailCard, Summary];

  expect(m.prompt(all).split("\n\n### ")).toHaveLength(2);
  expect(m.prompt(all, { only: ["summary"] })).toBe(m.prompt([Summary]));
  expect(m.prompt(all, { only: ["missing"] })).toBe("");
});

test("writes the example through the adapter it is given", () => {
  const files: m.Adapter = {
    name: "markdown",
    read: () => [],
    write: (block) => `# ${block.name}`,
  };

  expect(m.prompt([TrailCard], { adapter: files })).toContain("### `trail-card`\n");
  expect(m.prompt([TrailCard], { adapter: files })).toContain("```md\n# trail-card\n```");
});

test("throws when an example does not parse", () => {
  const Broken = m.block("broken", {
    fragments: { stats: m.pipe(m.list(m.text()), m.minLength(2)) },
    example: { stats: ["Distance: 8 km"] },
  });

  expect(() => m.prompt([Broken])).toThrow(
    "The example of broken does not parse. broken, stats: it has 1 item and needs at least 2. Add 1 more.",
  );
});

test("prints a placeholder example from the atoms when a block has none", () => {
  const Stop = m.block("stop", {
    props: {
      kind: m.picklist(["hut", "pass"]),
      name: m.pipe(m.string(), m.meta({ placeholder: "Marmot hut" })),
      beds: m.number(),
      open: m.boolean(),
      note: m.optional(m.string()),
      colour: m.optional(m.string(), "red"),
    },
    fragments: {
      title: m.heading(),
      stats: m.list(m.entry({ label: m.text(), value: m.text() })),
      legs: m.table({ leg: m.text(), km: m.number() }),
      remark: m.optional(m.paragraph()),
    },
  });

  expect(m.prompt([Stop]).split("```md\n")[1]).toBe(
    [
      '::stop{kind="hut" name="Marmot hut" :beds="1" open}',
      "## Title",
      "",
      "- Label: Value",
      "",
      "| leg | km |",
      "| --- | --- |",
      "| Leg | 1 |",
      "::",
      "```",
    ].join("\n"),
  );
});

test("defineConfig returns the config it is given", () => {
  const config = {
    blocks: [TrailCard],
    files: { "trails/*.md": TrailCard, "CHANGELOG.md": { schema: Summary, split: "h2" as const } },
  };

  expect(m.defineConfig(config)).toBe(config);
});

test("says how a list in a prop is written, in a fence and in a file", () => {
  const Post = m.block("post", {
    props: {
      tags: m.pipe(m.array(m.string()), m.minLength(1), m.maxLength(5)),
      levels: m.optional(m.array(m.picklist(["easy", "hard"]))),
    },
    fragments: {},
    example: { tags: ["hut", "pass"] },
  });

  expect(m.prompt([Post])).toBe(
    [
      "### `::post`",
      "Props: `tags` (list of 1 to 5, each text, written as `:tags='[…]'` or under `tags:` in the YAML props), `levels` (optional list, each `\"easy\"` | `\"hard\"`, written as `:levels='[…]'` or under `levels:` in the YAML props).",
      "```md",
      "::post",
      "---",
      "tags:",
      "  - hut",
      "  - pass",
      "---",
      "::",
      "```",
    ].join("\n"),
  );
  expect(m.prompt([Post], { adapter: markdown({ name: "post" }) }).split("\n")[1]).toBe(
    'Props: `tags` (list of 1 to 5, each text), `levels` (optional list, each `"easy"` | `"hard"`).',
  );
});

test("says that an item is one link or one image", () => {
  const Gallery = m.block("gallery", {
    fragments: { photos: m.pipe(m.list(m.image()), m.minLength(1)), links: m.list(m.link()) },
    example: {
      photos: [{ src: "/img/ridge.jpg", alt: "The ridge at dawn" }],
      links: [{ href: "/maps/marmot.pdf", text: "the map" }],
    },
  });

  expect(m.prompt([Gallery])).toBe(
    [
      "### `::gallery`",
      "Fragments, in this order: at least 1 bullet items as one image, `![alt](/path.jpg)` (`photos`), bullet items as one link, `[text](/path)` (`links`).",
      "```md",
      "::gallery",
      "- ![The ridge at dawn](/img/ridge.jpg)",
      "",
      // Comark changes the marker so the second list does not join the first.
      "* [the map](/maps/marmot.pdf)",
      "::",
      "```",
    ].join("\n"),
  );
});

test("says how many of a fragment an array takes", () => {
  const Install = m.block("install", {
    fragments: {
      files: m.pipe(m.array(m.code({ lang: "sh" })), m.minLength(2)),
      actions: m.array(m.link()),
    },
  });

  expect(m.prompt([Install])).toBe(
    [
      "### `::install`",
      "Fragments, in this order: `sh` code block, at least 2 of them (`files`), link, any number of them (`actions`).",
      "````md",
      "::install",
      "```sh",
      "code",
      "```",
      "",
      "[Link](/)",
      "::",
      "````",
    ].join("\n"),
  );
});

test("checks the examples of a schema once, and refuses a wrong one on every call", () => {
  let runs = 0;
  const Counted = m.pipe(
    m.block("counted", { fragments: { title: m.heading() }, example: { title: "Marmot Ridge" } }),
    m.check(() => {
      runs++;
      return true;
    }, "Never."),
  );
  const Wrong = m.block("wrong", { fragments: { title: m.heading() }, example: {} });

  expect(m.prompt([Counted])).toBe(m.prompt([Counted]));
  expect(runs).toBe(1);
  expect(() => m.prompt([Wrong])).toThrow("The example of wrong does not parse.");
  expect(() => m.prompt([Wrong])).toThrow("The example of wrong does not parse.");
});

test("prints the title of a block and what `meta` says about a prop or a fragment", () => {
  const Tab = m.block("tab", { title: "Tab", props: { label: m.string() } });
  const Tabs = m.block("tabs", {
    title: "Tabs",
    description: "One panel per tab.",
    props: {
      start: m.optional(
        m.pipe(
          m.number(),
          m.meta({ title: "First tab", description: "Counted from 1.", examples: [2, 3] }),
        ),
        1,
      ),
      sync: m.optional(m.pipe(m.string(), m.meta({ widget: "toggle" }))),
    },
    fragments: {
      intro: m.optional(
        m.pipe(m.paragraph(), m.meta({ description: "One sentence above the tabs." })),
      ),
      tabs: m.pipe(m.array(Tab), m.minLength(1), m.meta({ title: "Panels" })),
    },
  });

  expect(m.prompt([Tabs])).toBe(
    [
      "### `::tabs` (Tabs)",
      "One panel per tab.",
      "Props: `start` (number, default `1`), `sync` (optional text).",
      "Fragments, in this order: optional paragraph (`intro`), at least 1 nested `tab` blocks (`tabs`).",
      "`start` (First tab): Counted from 1. For example `2` or `3`.",
      "`intro`: One sentence above the tabs.",
      "`tabs` (Panels)",
      "Inside it, each `::tab` (Tab):",
      "Props: `label` (text).",
      "Fragments: optional body (`body`).",
      "```md",
      "::tabs",
      ':::tab{label="text"}',
      ":::",
      "::",
      "```",
    ].join("\n"),
  );
});

test("prints the title of each shape of a variant", () => {
  const Callout = m.block(
    "callout",
    m.variant("type", [
      { title: "Tip", props: { type: m.picklist(["tip"]) }, fragments: {} },
      { props: { type: m.picklist(["warn"]) }, fragments: {} },
    ]),
  );

  expect(m.prompt([Callout])).toBe(
    [
      "### `::callout`",
      'When `type` is `"tip"` (Tip):',
      'Props: `type` (`"tip"`).',
      "```md",
      '::callout{type="tip"}',
      "::",
      "```",
      'When `type` is `"warn"`:',
      'Props: `type` (`"warn"`).',
      "```md",
      '::callout{type="warn"}',
      "::",
      "```",
    ].join("\n"),
  );
});

test("says what each item of a list of a block schema holds", () => {
  const Task = m.block("task", {
    props: { checked: m.boolean() },
    fragments: { text: m.paragraph(), code: m.optional(m.code()) },
  });
  const Checklist = m.block("checklist", {
    fragments: { tasks: m.pipe(m.list(Task), m.minLength(1)) },
    example: { tasks: [{ checked: true, text: [{ type: "text", value: "Tag the release" }] }] },
  });

  expect(m.prompt([Checklist])).toBe(
    [
      "### `::checklist`",
      "Fragments: at least 1 bullet items, each a `task` (`tasks`).",
      "Inside each `task` item:",
      "A task box, `[x]` or `[ ]` (`checked`).",
      "Fragments, in this order: paragraph (`text`), optional code block (`code`).",
      "```md",
      "::checklist",
      "- [x] Tag the release",
      "::",
      "```",
    ].join("\n"),
  );
});
