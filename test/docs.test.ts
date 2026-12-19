// Every sample of the docs site and the README, run against the built package. A page quotes the
// output asserted here, so a change that breaks a test changes a page.
import { createMarkdownParser, type ElementNode as ComarkElement } from "comark";
import { fromDescription, toDescription } from "markshape/description";
import * as m from "markshape";
import { comark, sourceOf, sourcesOf } from "markshape/comark";
import { jsonRender, toCatalog } from "markshape/json-render";
import { markdown } from "markshape/markdown";
import { openui, toLibrarySpec } from "markshape/openui";
import { Nodes as ReactNodes, type Props as ReactProps } from "markshape/react";
import { Nodes as VueNodes } from "markshape/vue";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRawSnippet } from "svelte";
import { render as renderSvelte } from "svelte/server";
import * as v from "valibot";
import { expect, test, vi } from "vite-plus/test";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import SvelteTrailCard from "./fixtures/DocsTrailCard.svelte";
import VueTrailCard from "./fixtures/DocsTrailCard.vue";

export const TrailCard = m.block("trail-card", {
  description: "Trail name, then one stat per line as Label: value.",
  props: {
    href: m.optional(m.pipe(m.string(), m.url())),
    variant: m.optional(m.picklist(["plain", "outline"]), "plain"),
  },
  fragments: {
    title: m.heading(),
    stats: m.pipe(
      m.list(m.entry({ label: m.text(), value: m.richText() })),
      m.minLength(1),
      m.maxLength(4),
    ),
    body: m.richText(),
  },
  example: {
    href: "/routes/marmot-ridge",
    variant: "outline",
    title: "Marmot Ridge",
    stats: [
      {
        label: "Distance",
        value: [
          { type: "strong", children: [{ type: "text", value: "8" }] },
          { type: "text", value: " km" },
        ],
      },
    ],
    body: [],
  },
});
export type Trail = m.InferOutput<typeof TrailCard>;

const Notice = m.block(
  "notice",
  m.variant("type", [
    {
      description: "A closed trail: the reason, then the detours.",
      props: { type: m.picklist(["closed"]), until: m.string() },
      fragments: { reason: m.paragraph(m.text()), detours: m.list(m.text()) },
    },
    {
      description: "A weather warning or a tip: one heading.",
      props: { type: m.picklist(["weather", "tip"]) },
      fragments: { title: m.heading() },
    },
  ]),
);

const fence = `::trail-card{variant="outline" href="/routes/marmot-ridge"}
## Marmot Ridge

Download [the map](/maps/marmot.pdf) before you lose signal.

- Distance: **8** km
- Climb: 320 m
::`;
const noColon =
  'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".';
const noColonParts = {
  label: "Marmot Ridge",
  where: "stats item 2",
  problem: '"Climb 320 m" has no colon.',
  fix: 'Write it as "Climb: 320 m".',
  received: "Climb 320 m",
};

async function one(source: string, options?: { partial?: boolean }): Promise<m.Block> {
  const [block] = await comark().read(source, options);
  if (!block) throw new Error("The source has no fence.");
  return block;
}

/** `code path message` per issue, as the pages list them. */
async function issuesOf(schema: m.BlockSchema, source: string): Promise<string[]> {
  const { issues } = m.safeParse(schema, await one(source));
  return issues.map((issue) => `${issue.code} ${JSON.stringify(issue.path)} ${issue.message}`);
}

async function trail(source = fence): Promise<Trail> {
  const result = m.safeParse(TrailCard, await one(source));
  if (!result.success) throw new Error(result.issues[0]?.message);
  return result.output;
}

test("reads the trail card, whatever the order of its fragments", async () => {
  const output = await trail();

  expect(output).toMatchObject({ href: "/routes/marmot-ridge", variant: "outline" });
  expect(output.title).toBe("Marmot Ridge");
  expect(output.stats.map((stat) => stat.label)).toEqual(["Distance", "Climb"]);
  expect(output.stats[0]?.value).toEqual([
    { type: "strong", children: [{ type: "text", value: "8" }] },
    { type: "text", value: " km" },
  ]);
  expect(output.body.map((node) => node.type)).toEqual(["paragraph"]);

  const listFirst = await trail("::trail-card\n- Distance: **8** km\n\n## Marmot Ridge\n::");
  expect(listFirst).toMatchObject({ variant: "plain", title: "Marmot Ridge", body: [] });
});

test("keeps what is valid and names the fix", async () => {
  const result = m.safeParse(TrailCard, await one(fence.replace("Climb: 320", "Climb 320")));

  expect(result.success).toBe(false);
  expect(result.issues).toEqual([
    {
      code: "entry-separator",
      message: noColon,
      path: ["stats", 1],
      block: "trail-card",
      ...noColonParts,
    },
  ]);
  expect(result.output.title).toBe("Marmot Ridge");
  expect(result.output.stats).toHaveLength(1);
  expect(m.safeParse(TrailCard, "not a block" as never).issues.map((issue) => issue.code)).toEqual([
    "fragment-missing",
    "fragment-missing",
  ]);
});

test("a plain Markdown file gives every issue a file and a line", () => {
  const file = `---
variant: outline
href: /routes/marmot-ridge
---
## Marmot Ridge

Download [the map](/maps/marmot.pdf) before you lose signal.

- Distance: **8** km
- Climb 320 m
`;
  const [block] = markdown({ name: "trail-card" }).read(file, { file: "trails/marmot-ridge.md" });

  expect(block).toMatchObject({
    name: "trail-card",
    props: { variant: "outline", href: "/routes/marmot-ridge" },
    line: 1,
  });
  expect(m.safeParse(TrailCard, block!).issues).toEqual([
    {
      code: "entry-separator",
      message: noColon,
      path: ["stats", 1],
      block: "trail-card",
      ...noColonParts,
      file: "trails/marmot-ridge.md",
      line: 10,
    },
  ]);
});

test("every issue code has one sentence", async () => {
  const Hut = m.block("hut", {
    props: {
      beds: m.number(),
      open: m.optional(m.boolean(), false),
      code: m.pipe(
        m.string(),
        m.regex(/^[A-Z]{3}$/, 'Write three capital letters, such as "MRH".'),
      ),
      name: m.pipe(m.string(), m.minLength(3), m.maxLength(10)),
      site: m.optional(m.pipe(m.string(), m.url())),
    },
    fragments: {
      title: m.heading(m.text(), { depth: 2 }),
      intro: m.pipe(m.paragraph(), m.maxWords(5)),
      steps: m.pipe(
        m.list(m.text(), { ordered: true }),
        m.check((items) => items.length % 2 === 0, "Write an even number of steps."),
      ),
    },
  });

  expect(
    await issuesOf(
      Hut,
      '::hut{beds="many" code="mrh" name="ab" site="ftp://example.com/hut" colour="red"}\n# Marmot hut\n\nThis intro has more than five words in it.\n\n1. One\n::',
    ),
  ).toEqual([
    'prop-invalid ["beds"] hut "Marmot hut", beds: "many" is not a number. Write a number such as 8.',
    'regex ["code"] hut "Marmot hut", code: "mrh" does not match. Write three capital letters, such as "MRH".',
    'too-short ["name"] hut "Marmot hut", name: it has 2 characters and needs at least 3. Add 1 more.',
    'url ["site"] hut "Marmot hut", site: "ftp://example.com/hut" is not a link a page can use. Write an http, https or mailto URL, or a path.',
    'prop-unknown ["colour"] hut "Marmot hut", colour: the block has no such prop. Remove it, or use one of beds, open, code, name, site.',
    'fragment-invalid ["title"] hut "Marmot hut", title: the heading is level 1. Write it with ##.',
    'too-many-words ["intro"] hut "Marmot hut", intro: it has 9 words and the limit is 5. Cut 4.',
    'check ["steps"] hut "Marmot hut", steps: Write an even number of steps.',
  ]);
  expect(
    await issuesOf(
      Hut,
      '::hut{#marmot .wide data-test="hut" aria-label="Hut"}\n## Marmot hut\n\nShort intro.\n\n1. One\n2. Two\n\nExtra paragraph.\n::',
    ),
  ).toEqual([
    'prop-missing ["beds"] hut "Marmot hut", beds: the prop is missing. Add it to the block.',
    'prop-missing ["code"] hut "Marmot hut", code: the prop is missing. Add it to the block.',
    'prop-missing ["name"] hut "Marmot hut", name: the prop is missing. Add it to the block.',
    'content-unexpected [] hut "Marmot hut": the paragraph "Extra paragraph." fits no fragment. Remove it.',
  ]);
  expect(
    m.safeParse(
      Hut,
      await one(
        '::hut{beds="12" open code="MRH" name="Marmot"}\n## Marmot hut\n\nShort intro.\n\n1. One\n2. Two\n::',
      ),
    ).output,
  ).toEqual({
    beds: 12,
    open: true,
    code: "MRH",
    name: "Marmot",
    title: "Marmot hut",
    intro: [{ type: "text", value: "Short intro." }],
    steps: ["One", "Two"],
  });

  expect(await issuesOf(TrailCard, "::trail-card\nJust a paragraph.\n::")).toEqual([
    'fragment-missing ["title"] trail-card, title: the heading is missing. Add a heading.',
    'fragment-missing ["stats"] trail-card, stats: the list is missing. Add a list.',
  ]);
  expect(
    await issuesOf(TrailCard, "::trail-card\n## T\n- A: 1\n- B: 2\n- C: 3\n- D: 4\n- E: 5\n::"),
  ).toEqual([
    'too-long ["stats"] trail-card "T", stats: it has 5 items and the limit is 4. Remove 1.',
  ]);
  expect(await issuesOf(TrailCard, '::trail-card{variant="big"}\n## T\n- A: 1\n::')).toEqual([
    'prop-invalid ["variant"] trail-card "T", variant: "big" is not an option. Write "plain" or "outline".',
  ]);
  expect(await issuesOf(Notice, '::notice{type="party"}\n## Hi\n::')).toEqual([
    'variant-unknown ["type"] notice "Hi", type: "party" matches no variant. Write "closed", "weather" or "tip".',
  ]);
});

test("a fragment whose options fit no node claims the first of its type", async () => {
  const Snippet = m.block("snippet", {
    fragments: {
      title: m.heading(m.text(), { depth: 3 }),
      source: m.code({ lang: ["ts", "js"] }),
      steps: m.list(m.text(), { ordered: true }),
    },
  });

  expect(
    await issuesOf(Snippet, "::snippet\n## Title\n\n```py\nprint(1)\n```\n\n- one\n::"),
  ).toEqual([
    'fragment-invalid ["title"] snippet "Title", title: the heading is level 2. Write it with ###.',
    'fragment-invalid ["source"] snippet "Title", source: the code block is "py". Open it with ```ts.',
    'fragment-invalid ["steps"] snippet "Title", steps: the list has bullets. Number its items, as in 1. and 2.',
  ]);
});

test("every fragment atom reads its node", () => {
  const Guide = m.block("guide", {
    props: {
      title: m.string(),
      days: m.number(),
      draft: m.optional(m.boolean(), false),
      level: m.picklist(["easy", "hard"]),
    },
    fragments: {
      name: m.heading(),
      intro: m.paragraph(),
      lead: m.paragraph(m.text()),
      stops: m.list(),
      gear: m.table({ item: m.text(), grams: m.number(), packed: m.optional(m.boolean()) }),
      gpx: m.code({ lang: "xml" }),
      photo: m.image(),
      map: m.link(),
      tip: m.quote(),
      body: m.richText(),
    },
  });
  const source = `---
title: Two days on the ridge
days: 2
level: easy
---
# Marmot Ridge

A loop with **one** hut.

Start early.

- Trailhead
- [Marmot hut](/huts/marmot)

| Item | Grams |
| --- | --- |
| Tent | 1200 |

\`\`\`xml title="ridge.gpx"
<gpx version="1.1"></gpx>
\`\`\`

![The ridge at dawn](/img/ridge.jpg "Dawn")

[Download the map](/maps/marmot.pdf)

> Carry two litres of water.

Anything else.
`;
  const result = m.safeParse(Guide, markdown({ name: "guide" }).read(source)[0]!);

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    title: "Two days on the ridge",
    days: 2,
    draft: false,
    level: "easy",
    name: "Marmot Ridge",
    lead: "Start early.",
    gear: [{ item: "Tent", grams: 1200 }],
    gpx: { lang: "xml", meta: 'title="ridge.gpx"', value: '<gpx version="1.1"></gpx>' },
    photo: { src: "/img/ridge.jpg", alt: "The ridge at dawn", title: "Dawn" },
    map: { href: "/maps/marmot.pdf", text: "Download the map" },
  });
  expect(m.stringify(result.output.intro ?? [])).toBe("A loop with **one** hut.");
  expect((result.output.stops ?? []).map((stop) => m.stringify(stop))).toEqual([
    "Trailhead",
    "[Marmot hut](/huts/marmot)",
  ]);
  expect(m.stringify(result.output.tip ?? [])).toBe("Carry two litres of water.");
  expect(m.stringify(result.output.body ?? [])).toBe("Anything else.");
});

test("entry splits at its separator and may leave an optional part off the end", async () => {
  const Times = m.block("times", {
    fragments: {
      rows: m.list(
        m.entry(
          { day: m.text(), hours: m.number(), note: m.optional(m.text()) },
          { separator: ";" },
        ),
      ),
    },
  });
  const source =
    "::times\n- Monday; 6; over the pass\n- Tuesday; 4\n- Wednesday\n- Thursday; long\n::";

  expect(m.safeParse(Times, await one(source)).output).toEqual({
    rows: [
      { day: "Monday", hours: 6, note: "over the pass" },
      { day: "Tuesday", hours: 4 },
    ],
  });
  expect(await issuesOf(Times, source)).toEqual([
    'entry-separator ["rows",2] times, rows item 3: "Wednesday" has no semicolon. Write it as "day; hours; note".',
    'fragment-invalid ["rows",3,"hours"] times, rows item 4, hours: "long" is not a number. Write a number such as 8.',
  ]);
});

test("an empty cell of an optional table column is left out", async () => {
  const Gear = m.block("gear", {
    fragments: {
      gear: m.table({
        item: m.text(),
        packed: m.optional(m.boolean()),
        grams: m.optional(m.number(), 0),
      }),
    },
  });
  const source = "::gear\n| Item | Packed | Grams |\n| --- | --- | --- |\n| Stove | | |\n::";

  expect(await issuesOf(Gear, source)).toEqual([]);
  expect(m.safeParse(Gear, await one(source)).output).toEqual({
    gear: [{ item: "Stove", grams: 0 }],
  });
});

test("a variant picks its shape by one prop", async () => {
  const closed =
    '::notice{type="closed" until="2026-06-01"}\nRockfall above the hut.\n\n- Take the lake path.\n::';

  expect(m.safeParse(Notice, await one(closed)).output).toEqual({
    type: "closed",
    until: "2026-06-01",
    reason: "Rockfall above the hut.",
    detours: ["Take the lake path."],
  });
  expect(() =>
    m.block("card", { props: { title: m.string() }, fragments: { title: m.heading() } }),
  ).toThrow(
    'card uses "title" for a prop and a fragment. Rename one: both land in the same object.',
  );
});

test("prompt writes the instructions an agent reads", () => {
  const blocks = [TrailCard, Notice];

  expect(m.prompt(blocks, { only: ["trail-card"] })).toBe(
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
  expect(m.prompt(blocks, { only: ["notice"] })).toBe(
    [
      "### `::notice`",
      'When `type` is `"closed"`:',
      "A closed trail: the reason, then the detours.",
      'Props: `type` (`"closed"`), `until` (text).',
      "Fragments, in this order: paragraph (`reason`), bullet items (`detours`).",
      "```md",
      '::notice{type="closed" until="text"}',
      "Text",
      "",
      "- Text",
      "::",
      "```",
      'When `type` is `"weather"` or `"tip"`:',
      "A weather warning or a tip: one heading.",
      'Props: `type` (`"weather"` | `"tip"`).',
      "Fragments: heading (`title`).",
      "```md",
      '::notice{type="weather"}',
      "## Title",
      "::",
      "```",
    ].join("\n"),
  );
  // A block with no `example` prints a placeholder built from its atoms.
  const Hut = m.block("hut", {
    props: { beds: m.number() },
    fragments: {
      title: m.heading(m.text(), { depth: 2 }),
      intro: m.pipe(m.paragraph(), m.maxWords(5)),
      steps: m.list(m.text(), { ordered: true }),
      gear: m.optional(m.table({ item: m.text(), grams: m.number() })),
      src: m.optional(m.code({ lang: "ts" })),
    },
  });
  expect(m.prompt([Hut])).toBe(
    [
      "### `::hut`",
      "Props: `beds` (number).",
      "Fragments, in this order: level 2 heading (`title`), paragraph of up to 5 words (`intro`), numbered items (`steps`), optional table with the columns `item`, `grams` (`gear`), optional `ts` code block (`src`).",
      "```md",
      '::hut{:beds="1"}',
      "## Title",
      "",
      "Text",
      "",
      "1. Text",
      "::",
      "```",
    ].join("\n"),
  );
  expect(
    m.prompt(blocks, { only: ["trail-card"], adapter: markdown({ name: "trail-card" }) }),
  ).toContain("### `trail-card`\n");
  expect(() =>
    m.prompt([
      m.block("short", {
        fragments: { title: m.pipe(m.heading(), m.maxLength(3)) },
        example: { title: "Too long" },
      }),
    ]),
  ).toThrow(
    'The example of short does not parse. short "Too long", title: it has 8 characters and the limit is 3. Remove 5.',
  );
});

test("write gives Markdown that reads back as the same data", async () => {
  const data: Trail = {
    href: "/routes/heron-lake",
    variant: "plain",
    title: "Heron Lake",
    stats: [
      { label: "Distance", value: [{ type: "text", value: "3 km" }] },
      {
        label: "Climb",
        value: [
          { type: "strong", children: [{ type: "text", value: "40" }] },
          { type: "text", value: " m" },
        ],
      },
    ],
    body: (await trail("::trail-card\n## T\n- A: 1\n\nFlat and shaded.\n::")).body,
  };
  const written = m.write(TrailCard, data);

  expect(written).toBe(
    '::trail-card{href="/routes/heron-lake"}\n## Heron Lake\n\n- Distance: 3 km\n- Climb: **40** m\n\nFlat and shaded.\n::',
  );
  expect(await trail(written)).toEqual(data);
  expect(
    m.write(
      TrailCard,
      { ...data, variant: "outline" },
      { adapter: markdown({ name: "trail-card" }) },
    ),
  ).toBe(
    "---\nhref: /routes/heron-lake\nvariant: outline\n---\n\n## Heron Lake\n\n- Distance: 3 km\n- Climb: **40** m\n\nFlat and shaded.\n",
  );

  const Rated = m.block("rated", {
    props: {
      stars: m.number(),
      featured: m.optional(m.boolean(), false),
      tags: v.array(v.string()),
      title: m.string(),
    },
  });
  const rated = m.write(Rated, {
    stars: 4,
    featured: true,
    tags: ["hut", "pass"],
    title: "Marmot Ridge",
    body: [],
  });
  expect(rated).toBe(
    '::rated{:stars="4" featured title="Marmot Ridge"}\n---\ntags:\n  - hut\n  - pass\n---\n::',
  );
  expect(m.safeParse(Rated, await one(rated)).output).toEqual({
    stars: 4,
    featured: true,
    tags: ["hut", "pass"],
    title: "Marmot Ridge",
    body: [],
  });

  expect(
    m.stringify([
      {
        type: "paragraph",
        children: [
          { type: "text", value: "Download " },
          {
            type: "link",
            attrs: { href: "/maps/marmot.pdf" },
            children: [{ type: "text", value: "the map" }],
          },
          { type: "text", value: " before you lose " },
          { type: "strong", children: [{ type: "text", value: "signal" }] },
          { type: "text", value: "." },
        ],
      },
    ]),
  ).toBe("Download [the map](/maps/marmot.pdf) before you lose **signal**.");
});

test("partial holds back what has not arrived", async () => {
  const half = '::trail-card{variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n- Climb';
  const block = await one(half, { partial: true });
  const result = m.safeParse(TrailCard, block, { partial: block.open });

  expect(block.open).toBe(true);
  expect(result).toMatchObject({ success: false, issues: [], pending: ["stats"] });
  expect(result.output.title).toBe("Marmot Ridge");
  expect(result.output.stats).toHaveLength(1);
  expect(m.safeParse(TrailCard, block).issues.map((issue) => issue.message)).toEqual([
    'trail-card "Marmot Ridge", stats item 2: "Climb" has no colon. Write it as "label: value".',
  ]);

  const early = await one('::trail-card{variant="outline"}\n## Marmot', { partial: true });
  expect(m.safeParse(TrailCard, early, { partial: true })).toMatchObject({
    output: { variant: "outline", title: "Marmot", body: [] },
    issues: [],
    pending: ["stats"],
  });
});

test("a block is a Standard Schema, a prop takes one, and the props have a JSON Schema", async () => {
  const standard = TrailCard["~standard"];
  expect([standard.version, standard.vendor]).toEqual([1, "markshape"]);
  expect(standard.validate(await one(fence))).toHaveProperty("value.title", "Marmot Ridge");
  expect(standard.validate(await one(fence.replace("Climb: 320", "Climb 320")))).toEqual({
    issues: [{ message: noColon, path: ["stats", 1] }],
  });

  const Stage = m.block("stage", {
    props: {
      day: v.pipe(v.string(), v.transform(Number), v.integer("Write the day as a whole number")),
      huts: v.optional(v.number(), 1),
    },
  });
  expect(m.safeParse(Stage, await one('::stage{day="3"}\n::')).output).toEqual({
    day: 3,
    huts: 1,
    body: [],
  });
  expect(await issuesOf(Stage, '::stage{day="3.5"}\n::')).toEqual([
    'prop-invalid ["day"] stage, day: "3.5" is not valid: Write the day as a whole number.',
  ]);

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
  expect(toDescription(TrailCard).props).toEqual({
    href: { type: "string", pipe: [{ type: "url" }], optional: true },
    variant: {
      type: "picklist",
      options: ["plain", "outline"],
      optional: true,
      fallback: "plain",
    },
  });
  expect(fromDescription(toDescription(TrailCard)).name).toBe("trail-card");
  expect(m.toJsonSchema(Notice).oneOf?.map((shape) => shape.required)).toEqual([
    ["type", "until"],
    ["type"],
  ]);
});

test("a title and meta label a block for an editor", () => {
  const Stage = m.block("stage", {
    title: "Stage",
    description: "One day of a route.",
    props: {
      day: m.pipe(
        m.number(),
        m.integer(),
        m.meta({
          title: "Day",
          description: "The day of the route, counted from 1.",
          examples: [3],
          widget: "stepper",
        }),
      ),
    },
    fragments: {
      title: m.pipe(m.heading(), m.meta({ title: "Name" })),
    },
  });

  expect(m.toJsonSchema(Stage).properties).toEqual({
    day: {
      type: "integer",
      title: "Day",
      description: "The day of the route, counted from 1.",
      examples: [3],
      "x-meta": { widget: "stepper" },
    },
  });
  expect(m.prompt([Stage])).toBe(
    [
      "### `::stage` (Stage)",
      "One day of a route.",
      "Props: `day` (whole number).",
      "Fragments: heading (`title`).",
      "`day` (Day): The day of the route, counted from 1. For example `3`.",
      "`title` (Name)",
      "```md",
      '::stage{:day="1"}',
      "## Title",
      "::",
      "```",
    ].join("\n"),
  );
  expect(Stage.title).toBe("Stage");
  expect(
    m.pipe(m.block("stage", {}), m.meta({ icon: "i-lucide-flag", group: "Routes" })).pipe,
  ).toHaveLength(1);
});

test("split reads one block per section", () => {
  const Question = m.block("question", {
    fragments: {
      question: m.heading(m.text(), { depth: 2 }),
      answer: m.pipe(m.paragraph(), m.maxWords(12)),
    },
  });
  const faq = `# Questions

What people ask before a first hike.

## Do I need a map?

Yes. Download [the map](/maps/marmot.pdf) before you lose signal.

## How long is the ridge?

About four hours.

Longer in fog.
`;
  const blocks = markdown({ name: "question", split: "h2" }).read(faq, { file: "faq.md" });
  const results = blocks.map((block) => m.safeParse(Question, block));

  expect(blocks.map((block) => [block.name, block.line, block.props])).toEqual([
    ["question", 5, {}],
    ["question", 9, {}],
  ]);
  expect(results.map((result) => result.output.question)).toEqual([
    "Do I need a map?",
    "How long is the ridge?",
  ]);
  expect(results[1]?.issues).toEqual([
    {
      code: "content-unexpected",
      message:
        'question "How long is the ridge?": the paragraph "Longer in fog." fits no fragment. Remove it.',
      path: [],
      block: "question",
      label: "How long is the ridge?",
      where: "",
      problem: 'the paragraph "Longer in fog." fits no fragment.',
      fix: "Remove it.",
      node: { type: "paragraph" },
      file: "faq.md",
      line: 13,
    },
  ]);
});

test("frontmatter checks the YAML of a skill file and ignores the body", () => {
  const Skill = m.frontmatter({
    name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lowercase letters, digits and dashes.")),
    description: m.pipe(m.string(), m.maxLength(1024)),
    license: m.optional(m.string()),
  });
  const skill = `---
name: Trail Notes
description: Use when writing a trail card.
tags:
  - hiking
---

# Trail notes

The body can say anything.
`;
  const [block] = markdown({ name: "frontmatter" }).read(skill, {
    file: "skills/trail-notes/SKILL.md",
  });
  const result = m.safeParse(Skill, block!);

  expect(result.output).toEqual({ description: "Use when writing a trail card." });
  expect(m.toJsonSchema(Skill).required).toEqual(["name", "description"]);
  expect(result.issues.map((issue) => `${issue.file}:${issue.line} ${issue.message}`)).toEqual([
    'skills/trail-notes/SKILL.md:1 frontmatter "Trail notes", name: "Trail Notes" does not match. Use lowercase letters, digits and dashes.',
    'skills/trail-notes/SKILL.md:1 frontmatter "Trail notes", tags: the block has no such prop. Remove it, or use one of name, description, license.',
  ]);

  const Loose = m.frontmatter(Skill.props, { loose: true });
  expect(m.safeParse(Loose, block!).issues.map((issue) => issue.message)).toEqual([
    'frontmatter "Trail notes", name: "Trail Notes" does not match. Use lowercase letters, digits and dashes.',
  ]);
  const Post = m.block("post", { loose: true, props: { title: m.string() } });
  expect(
    m.safeParse(Post, { name: "post", props: { title: "A", layout: "wide" }, children: [] }),
  ).toMatchObject({ success: true, output: { title: "A" } });
});

test("the Comark adapter reads nested fences and a node a renderer holds", async () => {
  const guide = `# Trails

::tabs
:::tabs-item{label="Card"}
::::trail-card{href="/routes/heron-lake"}
## Heron Lake

- Distance: 3 km
::::
:::
::
`;
  const blocks = await comark().read(guide);

  expect(blocks.map((block) => block.name)).toEqual(["tabs", "tabs-item", "trail-card"]);
  expect(blocks.every((block) => block.line === undefined)).toBe(true);
  expect(
    (await comark().read('::trail-card{variant="outline"}\n## Marmot'))[0]?.open,
  ).toBeUndefined();
  expect(comark().from(["trail-card", { variant: "outline" }, ["h2", {}, "Marmot Ridge"]])).toEqual(
    {
      name: "trail-card",
      props: { variant: "outline" },
      children: [
        {
          type: "heading",
          attrs: { depth: 2 },
          children: [{ type: "text", value: "Marmot Ridge" }],
        },
      ],
    },
  );
});

test("a whole Comark page is one block, and a check knows its file", async () => {
  const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });
  const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
  const Page = m.block("page", {
    props: { title: m.string() },
    fragments: { sections: m.array([Hero, Cta]) },
  });
  const source = '---\ntitle: Home\n---\n\n::hero\n# Plan the week\n::\n\n::cta{to="/start"}\n::\n';
  const blocks = await comark().read(source, { whole: Page });

  expect(blocks.map((block) => block.name)).toEqual(["page", "hero", "cta"]);
  expect(m.safeParse(Page, blocks[0]!).output).toEqual({
    title: "Home",
    sections: [
      { block: "hero", title: "Plan the week" },
      { block: "cta", to: "/start" },
    ],
  });
  expect(
    m.defineConfig({ adapter: comark(), files: { "content/**/*.md": Page } }).adapter?.name,
  ).toBe("comark");

  const Skill = m.pipe(
    m.frontmatter({ name: m.string(), description: m.string() }),
    m.check(
      (skill, { file }) => file?.split("/").at(-2) === skill.name,
      "Give the skill the name of its folder.",
    ),
  );
  const skill = "---\nname: trail-notes\ndescription: Notes.\n---\n";
  const at = (file: string) =>
    m.safeParse(Skill, markdown({ name: "frontmatter" }).read(skill, { file })[0]!).issues;

  expect(at("skills/trail-notes/SKILL.md")).toEqual([]);
  expect(at("skills/notes/SKILL.md").map((issue) => issue.message)).toEqual([
    "frontmatter: Give the skill the name of its folder.",
  ]);
});

test("the config is the object it was given", () => {
  const config = m.defineConfig({ blocks: [TrailCard], files: { "trails/*.md": TrailCard } });

  expect(config.blocks).toEqual([TrailCard]);
});

const html =
  '<article data-variant="outline"><h2><a href="/routes/marmot-ridge">Marmot Ridge</a></h2>' +
  "<dl><div><dt>Distance</dt><dd><strong>8</strong> km</dd></div><div><dt>Climb</dt><dd>320 m</dd></div></dl>" +
  '<p>Download <a href="/maps/marmot.pdf">the map</a> before you lose signal.</p></article>';

/** The markup without the comments a server renderer leaves for hydration. */
function plain(markup: string): string {
  return markup
    .replaceAll(/<!--.*?-->/g, "")
    .replaceAll(/>\s+</g, "><")
    .trim();
}

test("the three renderers draw the same card", async () => {
  const output = await trail();
  const { body, ...props } = output;

  // A single-file component that declares its props with `defineProps(propsOf(TrailCard))`.
  const app = createSSRApp(() => h(VueTrailCard, props, () => h(VueNodes, { of: body })));
  expect(plain(await renderToString(app))).toBe(html);
  // A prop the Markdown leaves out gets the fallback of the schema.
  const bare = createSSRApp(() => h(VueTrailCard, { title: "Heron Lake", stats: [] }));
  expect(plain(await renderToString(bare))).toBe(
    '<article data-variant="plain"><h2>Heron Lake</h2><dl></dl></article>',
  );

  const ReactCard = ({ variant, href, title, stats, children }: ReactProps<Trail>): ReactNode =>
    createElement(
      "article",
      { "data-variant": variant },
      createElement("h2", null, href ? createElement("a", { href }, title) : title),
      createElement(
        "dl",
        null,
        stats.map((stat) =>
          createElement(
            "div",
            { key: stat.label },
            createElement("dt", null, stat.label),
            createElement("dd", null, createElement(ReactNodes, { of: stat.value })),
          ),
        ),
      ),
      children,
    );
  expect(
    renderToStaticMarkup(createElement(ReactCard, props, createElement(ReactNodes, { of: body }))),
  ).toBe(html);

  const children = createRawSnippet(() => ({
    render: () => '<p>Download <a href="/maps/marmot.pdf">the map</a> before you lose signal.</p>',
  }));
  expect(plain(renderSvelte(SvelteTrailCard, { props: { ...props, children } }).body)).toBe(html);
});

test("a scalar reads a list item, an entry part and a table cell", async () => {
  const Levels = m.block("levels", {
    fragments: {
      days: m.list(m.number(), { ordered: false }),
      stages: m.list(m.entry({ label: m.text(), level: m.picklist(["easy", "hard"]) }), {
        ordered: true,
      }),
      huts: m.table({ hut: m.text(), level: m.picklist(["easy", "hard"]) }),
    },
  });
  const result = m.safeParse(
    Levels,
    await one(
      "::levels\n- 1\n- 2\n\n1. Start: 08:30: easy\n2. End: steep\n\n| Hut | Level |\n| --- | --- |\n| Marmot | hard |\n::",
    ),
  );

  expect(result.output).toEqual({
    days: [1, 2],
    stages: [],
    huts: [{ hut: "Marmot", level: "hard" }],
  });
  expect(result.issues.map((issue) => issue.message)).toEqual([
    'levels, stages item 1, level: "08:30: easy" is not an option. Write "easy" or "hard".',
    'levels, stages item 2, level: "steep" is not an option. Write "easy" or "hard".',
  ]);
  const Days = m.block("days", { fragments: { days: m.list(m.number(), { ordered: false }) } });
  expect(await issuesOf(Days, "::days\n1. 1\n::")).toEqual([
    'fragment-invalid ["days"] days, days: the list is numbered. Start each item with a dash.',
  ]);
});

test("a stream of one card raises no issue on the way", async () => {
  const full =
    '::trail-card{variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n- Climb: 320 m\n::\n';
  const rows = [];
  for (const cut of [30, 52, 77, 86, full.length]) {
    const block = await one(full.slice(0, cut), { partial: true });
    const result = m.safeParse(TrailCard, block, { partial: block.open });
    rows.push([
      full.slice(0, cut).split("\n").at(-1),
      block.open,
      result.success,
      result.pending,
      result.output.stats?.length ?? 0,
      result.issues.length,
    ]);
  }

  expect(rows).toEqual([
    ['::trail-card{variant="outline"', true, false, ["title", "stats"], 0, 0],
    ["- D", true, false, ["stats"], 0, 0],
    ["- Climb", true, false, ["stats"], 1, 0],
    [":", true, true, [], 2, 0],
    ["", undefined, true, [], 2, 0],
  ]);
});

test("a node a reader holds goes through the same schema", async () => {
  const Bars = m.block("bars", {
    description: "A bar chart: a title, then a table with one row per bar.",
    props: { unit: m.optional(m.string()) },
    fragments: { title: m.heading(), rows: m.table({ trail: m.text(), km: m.number() }) },
  });
  const tree = await createMarkdownParser()(
    '::bars{unit="km"}\n## Longest trails\n\n| Trail | Km |\n| --- | --- |\n| Marmot Ridge | 8 |\n| Heron Lake | three |\n::',
  );
  const result = m.safeParse(Bars, comark().from(tree.nodes[0] as ComarkElement));

  expect(result.output).toEqual({
    unit: "km",
    title: "Longest trails",
    rows: [{ trail: "Marmot Ridge", km: 8 }],
  });
  expect(result.issues.map((issue) => issue.message)).toEqual([
    'bars "Longest trails", rows row 2, km: "three" is not a number. Write a number such as 8.',
  ]);
  const unsafe = m.safeParse(
    TrailCard,
    await one('::trail-card{href="javascript:alert(1)"}\n## T\n- A: 1\n::'),
  );
  expect(unsafe.output.href).toBeUndefined();
  expect(unsafe.issues.map((issue) => issue.message)).toEqual([
    'trail-card "T", href: `href` is "javascript:alert(1)", which Comark leaves out as unsafe. Write an http or https URL, or a path.',
  ]);
});

test("a nested block is a fragment of its parent", async () => {
  const Route = m.block("route", {
    description: "One route: its name, then what to expect.",
    props: { label: m.string() },
    fragments: { body: m.richText() },
  });
  const Routes = m.block("routes", {
    description: "Routes to pick from.",
    fragments: { title: m.heading(), routes: m.pipe(m.array(Route), m.minLength(2)) },
  });
  const source =
    '::routes\n## Routes\n\n:::route{label="Short"}\nTwo hours.\n:::\n\n:::route{label="Long"}\nSix hours.\n:::\n::';
  const paragraph = (value: string): m.Node => ({
    type: "paragraph",
    children: [{ type: "text", value }],
  });
  const output = {
    title: "Routes",
    routes: [
      { label: "Short", body: [paragraph("Two hours.")] },
      { label: "Long", body: [paragraph("Six hours.")] },
    ],
  };

  expect(m.safeParse(Routes, await one(source)).output).toEqual(output);
  expect(await issuesOf(Routes, source.replace('label="Long"', 'labl="Long"'))).toEqual([
    'prop-unknown ["routes",1,"labl"] routes "Routes", route 2, labl: the block has no such prop. Did you mean `label`?',
    'prop-missing ["routes",1,"label"] routes "Routes", route 2, label: the prop is missing. Add it to the block.',
  ]);
  expect(m.write(Routes, output)).toBe(source);

  const Hero = m.block("hero", { fragments: { title: m.heading(), lead: Route } });
  expect(await issuesOf(Hero, "::hero\n## Marmot Ridge\n::")).toEqual([
    'fragment-missing ["lead"] hero "Marmot Ridge", lead: the route block is missing. Add a nested route block after the heading.',
  ]);
});

test("a block check compares two values of one block", async () => {
  const Stage = m.pipe(
    m.block("stage", {
      props: { from: m.number(), to: m.number() },
      fragments: { title: m.heading() },
    }),
    m.check(
      (stage) => stage.from < stage.to,
      (stage) => `Write a \`to\` above ${stage.from}.`,
      { path: ["to"] },
    ),
  );

  expect(await issuesOf(Stage, '::stage{from="12" to="8"}\n## Marmot Ridge\n::')).toEqual([
    'check ["to"] stage "Marmot Ridge", to: Write a `to` above 12.',
  ]);
  // A check that reads a key with an issue is left out, and runs beside any other issue.
  expect(await issuesOf(Stage, '::stage{from="12"}\n## Marmot Ridge\n::')).toEqual([
    'prop-missing ["to"] stage "Marmot Ridge", to: the prop is missing. Add it to the block.',
  ]);
  expect(
    await issuesOf(Stage, '::stage{from="12" to="8" pace="slow"}\n## Marmot Ridge\n::'),
  ).toEqual([
    'prop-unknown ["pace"] stage "Marmot Ridge", pace: the block has no such prop. Remove it, or use one of from, to.',
    'check ["to"] stage "Marmot Ridge", to: Write a `to` above 12.',
  ]);
});

test("a table keeps the columns no key names", async () => {
  const Climbs = m.block("climbs", {
    fragments: { data: m.table({ day: m.text() }, { rest: m.number() }) },
  });
  const source = (cell: string): string =>
    `::climbs\n| Day | Marmot Ridge | Heron Lake |\n| --- | --- | --- |\n| Sat | 320 | 40 |\n| Sun | ${cell} | 45 |\n::`;

  expect(m.safeParse(Climbs, await one(source("310"))).output).toEqual({
    data: {
      headers: ["Day", "Marmot Ridge", "Heron Lake"],
      rows: [
        { day: "Sat", rest: { "Marmot Ridge": 320, "Heron Lake": 40 } },
        { day: "Sun", rest: { "Marmot Ridge": 310, "Heron Lake": 45 } },
      ],
    },
  });
  expect(await issuesOf(Climbs, source("steep"))).toEqual([
    'fragment-invalid ["data",1,"Marmot Ridge"] climbs, data row 2, Marmot Ridge: "steep" is not a number. Write a number such as 8.',
  ]);
});

test("a typo gets the name it was close to", async () => {
  expect(
    await issuesOf(TrailCard, '::trail-card{variant="outlin" hreff="/routes/t"}\n## T\n- A: 1\n::'),
  ).toEqual([
    'prop-invalid ["variant"] trail-card "T", variant: "outlin" is not an option. Did you mean "outline"?',
    'prop-unknown ["hreff"] trail-card "T", hreff: the block has no such prop. Did you mean `href`?',
  ]);
  expect(await issuesOf(TrailCard, "::trail-card\n## T\n::")).toEqual([
    'fragment-missing ["stats"] trail-card "T", stats: the list is missing. Add a list after the heading.',
  ]);
});

test("a bound prop reads its value from the data", async () => {
  const Card = m.block("card", { props: { title: m.string(), count: m.optional(m.number()) } });
  const page =
    '---\ntitle: Marmot Ridge\n---\n\n::card{:title="frontmatter.title" :count="stats.count"}\n::\n\n::card{:title="frontmatter.name"}\n::\n';
  const [bound, unbound] = await comark().read(page, { data: { stats: { count: 3 } } });

  expect(bound?.props).toEqual({ title: "Marmot Ridge", count: 3 });
  expect(bound?.bound).toEqual({ title: "frontmatter.title", count: "stats.count" });
  expect(unbound).toEqual({
    name: "card",
    props: {},
    children: [],
    unbound: { title: "frontmatter.name" },
    written: [":title"],
  });
  expect(m.safeParse(Card, unbound!).issues).toEqual([
    {
      code: "prop-unbound",
      message:
        'card, title: `:title` points at frontmatter.name, which is not in the data. Fix the path, or write title="…" with the value.',
      path: ["title"],
      block: "card",
      where: "title",
      problem: "`:title` points at frontmatter.name, which is not in the data.",
      fix: 'Fix the path, or write title="…" with the value.',
      received: "frontmatter.name",
    },
  ]);
  expect(
    comark().from(["card", { ":title": "trail.name" }], { data: { trail: { name: "Heron Lake" } } })
      .props,
  ).toEqual({ title: "Heron Lake" });
});

test("a highlighted code block still gives its source", () => {
  const Snippet = m.block("snippet", { fragments: { code: m.code() } });
  const pre: ComarkElement = [
    "pre",
    { language: "ts", filename: "src/a.ts", highlights: [2], class: "shiki" },
    [
      "code",
      {},
      ["span", { class: "line" }, ["span", { style: "color:#D73A49" }, "const"], " a = 1;", "\n"],
      ["span", { class: "line highlight" }, "export {};"],
    ],
  ];
  const block = comark().from(["snippet", {}, pre]);

  expect(m.safeParse(Snippet, block).output).toEqual({
    code: {
      lang: "ts",
      meta: "[src/a.ts] {2}",
      filename: "src/a.ts",
      highlights: [2],
      value: "const a = 1;\nexport {};",
    },
  });
  const [code] = m.nodesOf(m.safeParse(Snippet, block).output, "code");
  expect(code && sourceOf(code)).toBe(pre);
});

test("a comark-ui reader becomes a schema with a block check", async () => {
  const Diff = m.pipe(
    m.block("diff", {
      description: "A change to one file: the old lines, then the new lines.",
      props: { file: m.optional(m.string()) },
      fragments: { before: m.code(), after: m.code() },
    }),
    m.check(
      ({ before, after }) => before.value !== after.value,
      "Before and after are the same. Edit the second code block, or remove the diff.",
      { id: "no-change" },
    ),
  );
  const messages = async (source: string): Promise<string[]> =>
    m.safeParse(Diff, await one(source)).issues.map((issue) => issue.message);

  expect(await messages("::diff\n```ts\na();\n```\n::")).toEqual([
    "diff, after: the code block is missing. Add another code block after the code block.",
  ]);
  expect(await messages("::diff\n```ts\na();\n```\n```ts\na();\n```\n::")).toEqual([
    "diff: Before and after are the same. Edit the second code block, or remove the diff.",
  ]);
  const same = '::diff{title="Close"}\n```ts\na();\n```\n```ts\na();\n```\n\n- Guard it.\n::';
  expect(await messages(same)).toEqual([
    'diff "Close", title: the block has no such prop. Remove it, or use one of file.',
    'diff "Close": the list fits no fragment. Remove it.',
    'diff "Close": Before and after are the same. Edit the second code block, or remove the diff.',
  ]);
  const read = m.safeParse(Diff, await one(same));
  const rule = (issue: m.Issue): string => `comark/diff/${issue.rule ?? issue.code}`;
  expect(read.issues.map(rule)).toEqual([
    "comark/diff/prop-unknown",
    "comark/diff/content-unexpected",
    "comark/diff/no-change",
  ]);
  expect(read.issues[1]?.node).toEqual({ type: "list", tag: "ul" });
  const [before] = m.nodesOf(read.output, "before");
  expect(before && sourceOf(before)?.[0]).toBe("pre");

  const Bars = m.block("bars", {
    fragments: { title: m.heading(), rows: m.table({ trail: m.text(), km: m.number() }) },
  });
  const sentence = (issue: m.Issue, name: string): string =>
    [`${name}${issue.where && `, ${issue.where}`}:`, issue.problem, issue.fix]
      .filter(Boolean)
      .join(" ");
  const { issues } = m.safeParse(
    Bars,
    await one(
      "::bars\n## Longest trails\n\n| Trail | Km |\n| --- | --- |\n| Marmot Ridge | 8 |\n| Heron Lake | three |\n::",
    ),
  );
  expect(issues.map((issue) => sentence(issue, "Chart 2"))).toEqual([
    'Chart 2, rows row 2, km: "three" is not a number. Write a number such as 8.',
  ]);
});

test("the info line of a code block gives its file and its highlighted lines", async () => {
  const Snippet = m.block("snippet", { fragments: { code: m.code() } });
  const block = await one("::snippet\n```ts [src/a.ts] {2,4-5}\nconst a = 1;\n```\n::");

  expect(m.safeParse(Snippet, block).output?.code).toMatchObject({
    filename: "src/a.ts",
    highlights: [2, 4, 5],
  });
});

test("a body renders a nested block with the component registered for it", async () => {
  const Page = m.block("page", { fragments: { title: m.heading(), body: m.richText() } });
  const { output } = m.safeParse(
    Page,
    await one(
      '::page\n# Trails\n\nPick one.\n\n:::trail-card{variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n:::\n::',
    ),
  );
  const Card = ({ variant, children }: { variant?: string; children?: ReactNode }): ReactNode =>
    createElement("article", { "data-variant": variant }, children);
  const body = output.body ?? [];
  const content = "<h2>Marmot Ridge</h2><ul><li><p>Distance: <strong>8</strong> km</p></li></ul>";
  const error = vi.spyOn(console, "error").mockImplementation(() => {});

  expect(
    renderToStaticMarkup(
      createElement(ReactNodes, { of: body, components: { "trail-card": Card } }),
    ),
  ).toBe(`<p>Pick one.</p><article data-variant="outline">${content}</article>`);
  expect(renderToStaticMarkup(createElement(ReactNodes, { of: body }))).toBe(
    `<p>Pick one.</p>${content}`,
  );
  // React logs a list with no keys as an error, and a body is not such a list.
  expect(error.mock.calls).toEqual([]);
  error.mockRestore();
});

test("a card that was read takes a change and is written back", async () => {
  const output = await trail();
  const stats: Trail["stats"] = [
    ...output.stats,
    { label: "Time", value: [{ type: "text", value: "4 h" }] },
  ];
  const body = "Download [the map](/maps/marmot.pdf) before you lose signal.";
  const list = "- Distance: **8** km\n- Climb: 320 m\n- Time: 4 h";

  expect(m.write(TrailCard, { ...output, variant: "plain", stats })).toBe(
    `::trail-card{href="/routes/marmot-ridge"}\n## Marmot Ridge\n\n${list}\n\n${body}\n::`,
  );
  expect(
    m.write(TrailCard, { ...output, stats }, { adapter: markdown({ name: "trail-card" }) }),
  ).toBe(
    `---\nhref: /routes/marmot-ridge\nvariant: outline\n---\n\n## Marmot Ridge\n\n${list}\n\n${body}\n`,
  );
  // A body built by hand is a plain list of nodes, which `write` takes where the output has `RichText`.
  expect(m.write(TrailCard, { ...output, body: [] })).not.toContain(body);
  expect(
    m.write(TrailCard, {
      title: "Heron Lake",
      variant: "plain",
      stats: [{ label: "Distance", value: [{ type: "text", value: "3 km" }] }],
      body: [{ type: "paragraph", children: [{ type: "text", value: "Flat and shaded." }] }],
    }),
  ).toBe("::trail-card\n## Heron Lake\n\n- Distance: 3 km\n\nFlat and shaded.\n::");
});

test("atoms and issues: the number actions and the flag read as the pages say", () => {
  const Size = m.block("size", {
    props: {
      line: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1))),
      percent: m.optional(m.pipe(m.number(), m.maxValue(100))),
      log: m.optional(m.flag(m.picklist(["x", "y"]))),
    },
  });
  const told = (props: Record<string, unknown>): string[] =>
    m.safeParse(Size, { name: "size", props, children: [] }).issues.map(({ message }) => message);

  expect(told({ line: "2.5", percent: "101", log: true })).toEqual([
    "size, line: 2.5 is not a whole number. Write it without a fraction.",
    "size, percent: 101 is above 100. Write 100 or less.",
  ]);
  expect(told({ line: "0", log: "x" })).toEqual(["size, line: 0 is below 1. Write 1 or more."]);
  expect(told({ line: "0x10" })).toEqual([
    'size, line: "0x10" is not a number. Write a number such as 8.',
  ]);
});

test("schemas: a variant on a fragment, with a check on one shape", async () => {
  const Chart = m.block(
    "chart",
    m.variant("spec", [
      m.pipe(
        {
          props: { title: m.optional(m.string()) },
          fragments: { spec: m.code({ lang: "vega-lite" }) },
        },
        m.check(
          ({ spec }) => spec.value.trim().startsWith("{"),
          "Write the spec as one JSON object.",
          { path: ["spec"] },
        ),
      ),
      {
        props: { type: m.optional(m.picklist(["bar", "line"])) },
        fragments: { data: m.table({}, { rest: m.text() }) },
      },
    ]),
  );

  expect(await issuesOf(Chart, "::chart\n```vega-lite\n[1]\n```\n::")).toEqual([
    'check ["spec"] chart, spec: Write the spec as one JSON object.',
  ]);
  expect(
    await issuesOf(Chart, '::chart{type="bar"}\n| day | km |\n| --- | --- |\n| Mon | 8 |\n::'),
  ).toEqual([]);
});

test("schemas: a shape with no fragments takes any Markdown as its body", async () => {
  const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
  const Divider = m.block("divider", { fragments: {} });

  expect(
    m.safeParse(Note, await one('::note{tone="warn"}\nBring **two** litres.\n::')).output,
  ).toEqual({
    tone: "warn",
    body: [
      {
        type: "paragraph",
        children: [
          { type: "text", value: "Bring " },
          { type: "strong", children: [{ type: "text", value: "two" }] },
          { type: "text", value: " litres." },
        ],
      },
    ],
  });
  expect(await issuesOf(Divider, "::divider\nBring water.\n::")).toEqual([
    'content-unexpected [] divider: the paragraph "Bring water." fits no fragment. Remove it.',
  ]);
});

test("schemas: a rich text prop is one line of Markdown, parsed by an adapter that has the schema", async () => {
  const Banner = m.block("banner", { props: { title: m.richText() }, fragments: {} });
  const source = '::banner{title="Open **all** winter"}\n::';
  const title = [
    { type: "text", value: "Open " },
    { type: "strong", children: [{ type: "text", value: "all" }] },
    { type: "text", value: " winter" },
  ];

  const [block] = await comark().read(source, { blocks: [Banner] });
  expect(m.safeParse(Banner, block!).output).toEqual({ title });
  expect(m.write(Banner, { title } as m.InferInput<typeof Banner>)).toBe(source);
  expect(m.safeParse(Banner, await one(source)).output).toEqual({
    title: [{ type: "text", value: "Open **all** winter" }],
  });
  const [file] = markdown({ name: "banner" }).read("---\ntitle: Open **all** winter\n---\n", {
    blocks: [Banner],
  });
  expect(m.safeParse(Banner, file!).output).toEqual({ title });
});

test("schemas: a list in a prop is read item by item", async () => {
  const Post = m.block("post", {
    props: { tags: m.pipe(m.array(m.string()), m.minLength(1)) },
    fragments: {},
  });

  expect(m.safeParse(Post, await one(`::post{:tags='["hut", "pass"]'}\n::`)).output).toEqual({
    tags: ["hut", "pass"],
  });
  expect(m.safeParse(Post, await one(`::post{:tags='["hut", 7]'}\n::`)).issues[0]?.message).toBe(
    "post, tags item 2: 7 is not text. Put it in quotes.",
  );
  expect(m.safeParse(Post, await one("::post\n::")).issues[0]?.code).toBe("too-short");
  expect(m.write(Post, { tags: ["hut", "pass"] })).toBe(
    "::post\n---\ntags:\n  - hut\n  - pass\n---\n::",
  );
});

test("atoms: a link or an image fills a list item", async () => {
  const Gallery = m.block("gallery", {
    fragments: {
      photos: m.list(m.image()),
      links: m.list(m.entry({ label: m.text(), to: m.link() })),
    },
  });
  const read = async (photo: string) =>
    m.safeParse(
      Gallery,
      await one(`::gallery\n${photo}\n\n1. Map: [the map](/maps/marmot.pdf)\n::`),
    );

  expect((await read("- ![The ridge at dawn](/img/ridge.jpg)")).output).toEqual({
    photos: [{ src: "/img/ridge.jpg", alt: "The ridge at dawn" }],
    links: [{ label: "Map", to: { href: "/maps/marmot.pdf", text: "the map" } }],
  });
  expect((await read("- The ridge: ![at dawn](/img/ridge.jpg)")).issues).toMatchObject([
    { code: "fragment-invalid", path: ["photos", 0] },
  ]);
});

test("schemas: an array of a fragment reads every node of one kind", async () => {
  const Install = m.block("install", {
    fragments: {
      title: m.heading(),
      files: m.pipe(m.array(m.code()), m.minLength(2)),
      actions: m.array(m.link()),
    },
  });
  const pnpm = "```sh [pnpm]\npnpm add markshape\n```";
  const npm = "```sh [npm]\nnpm install markshape\n```";
  const whole = m.safeParse(
    Install,
    await one(`::install\n## Install\n\n${pnpm}\n\n${npm}\n\n[Read the guide](/guide)\n::`),
  );

  expect(whole.issues).toEqual([]);
  expect(whole.output.files?.map((file) => file.filename)).toEqual(["pnpm", "npm"]);
  expect(whole.output.actions).toEqual([{ href: "/guide", text: "Read the guide" }]);
  expect(
    m.safeParse(Install, await one(`::install\n## Install\n\n${pnpm}\n::`)).issues[0]?.message,
  ).toBe('install "Install", files: it has 1 item and needs at least 2. Add 1 more.');
  expect(() => m.array(m.richText())).toThrow(TypeError);
});

test("schemas: an array of several schemas tags each block with its name", async () => {
  const Hero = m.block("hero", { fragments: { title: m.heading() } });
  const Cta = m.block("cta", {
    props: { to: m.string() },
    fragments: { label: m.paragraph(m.text()) },
  });
  const Page = m.block("page", {
    fragments: { sections: m.pipe(m.array([Hero, Cta]), m.minLength(1)) },
  });
  const hero = (title: string) => `:::hero\n## ${title}\n:::`;
  const source = (cta: string) =>
    [
      "::page",
      hero("A day on the ridge"),
      "",
      `${cta}\nSee the routes\n:::`,
      "",
      hero("And a night"),
      "::",
    ].join("\n");
  const written = source(':::cta{to="/routes"}');
  const output = {
    sections: [
      { block: "hero", title: "A day on the ridge" },
      { block: "cta", to: "/routes", label: "See the routes" },
      { block: "hero", title: "And a night" },
    ],
  };
  const result = m.safeParse(Page, await one(written));

  expect(result).toMatchObject({ success: true, output });
  expect(m.write(Page, result.success ? result.output : { sections: [] })).toBe(written);
  expect(m.safeParse(Page, await one(source(":::cta"))).issues[0]?.message).toBe(
    "page, sections item 2 (cta), to: the prop is missing. Add it to the block.",
  );
  expect(() => m.array([m.block("card", { props: { block: m.string() }, fragments: {} })])).toThrow(
    TypeError,
  );
});

test("schemas: a check that throws is an issue that names it", () => {
  const Stage = m.pipe(
    m.block("stage", { fragments: { title: m.heading() } }),
    m.check(
      (): boolean => {
        throw new Error("no stage");
      },
      "Never.",
      { id: "in-order" },
    ),
  );
  const title: m.Node = {
    type: "heading",
    attrs: { depth: 2 },
    children: [{ type: "text", value: "Marmot Ridge" }],
  };

  expect(
    m.safeParse(Stage, { name: "stage", props: {}, children: [title] }).issues[0]?.message,
  ).toContain('stage "Marmot Ridge": the check `in-order` threw "no stage".');
});

test("an unsafe bound value is reported, and loose text leads to Comark's own children", async () => {
  const Screenshot = m.block("screenshot", {
    props: { src: m.string(), alt: m.string(), href: m.optional(m.string()) },
  });
  const [block] = await comark().read(
    `::screenshot{src="a.png" alt="A" href="https://safe.example" :href='"javascript:alert(1)"'}\n::`,
  );
  const result = m.safeParse(Screenshot, block!);

  expect(block?.unsafe).toEqual({ href: "javascript:alert(1)" });
  expect(result.output.href).toBe("https://safe.example");
  expect(result.issues.map(({ code, received, message }) => [code, received, message])).toEqual([
    [
      "prop-unsafe",
      "javascript:alert(1)",
      'screenshot, href: `:href` gives "javascript:alert(1)", which Comark leaves out as unsafe. Bind an http or https URL, or a path.',
    ],
  ]);

  const Annotation = m.block("annotation", { fragments: { note: m.richText() } });
  const [node] = (await createMarkdownParser()(":::annotation\nNote **b**\n:::")).nodes;
  const { output } = m.safeParse(Annotation, comark().from(node as ComarkElement));
  expect(sourcesOf(output.note ?? [])).toEqual(["Note ", ["strong", {}, "b"]]);
  expect(output.note?.map((one) => sourceOf(one))).toEqual([undefined]);
});

test("a leg takes a binding, a flag that is off, one kind of nested block and its own fix", async () => {
  const Leg = m.block("leg", {
    props: {
      guide: m.bound(m.string()),
      log: m.optional(m.flag(m.picklist(["short", "full"])), false),
      climb: m.pipe(
        m.number(),
        m.check((_, { raw }) => !raw?.startsWith("+"), "Write the metres without a sign."),
      ),
      href: m.optional(m.pipe(m.string(), m.url())),
    },
    fragments: {
      title: m.heading(),
      before: m.pipe(m.code(), m.missing("Add the old track in a code block.", { id: "track" })),
      after: m.optional(m.code()),
      body: m.richText({ blocks: ["tip"] }),
    },
  });
  const data = { frontmatter: { guide: "Ada" } };
  const [wrong] = await comark().read(
    '::leg{href="javascript:alert(1)" climb="+320" guide="Ada" log="false"}\n## Col\n\n:::warning\nSnow.\n:::\n::',
    { data },
  );
  const told = m.safeParse(Leg, wrong!);

  expect(wrong?.unsafe).toEqual({ href: "javascript:alert(1)" });
  expect(wrong?.written).toEqual(["href", "climb", "guide", "log"]);
  expect(told.output).toEqual({ log: false, title: "Col", body: [] });
  expect(told.issues.map(({ code, message }) => [code, message])).toEqual([
    [
      "prop-unsafe",
      'leg "Col", href: `href` is "javascript:alert(1)", which Comark leaves out as unsafe. Write an http or https URL, or a path.',
    ],
    ["check", 'leg "Col", climb: Write the metres without a sign.'],
    [
      "prop-literal",
      'leg "Col", guide: "Ada" is written as a value, and the prop takes a binding. Write :guide="…" with a path into the data, such as frontmatter.guide.',
    ],
    [
      "fragment-missing",
      'leg "Col", before: the code block is missing. Add the old track in a code block.',
    ],
    [
      "block-unknown",
      'leg "Col", body: the warning block is not one this block takes. Remove it, or use the tip block.',
    ],
  ]);
  expect(told.issues[3]?.rule).toBe("track");
  expect(told.issues[4]).toMatchObject({
    received: "warning",
    node: { type: "block", tag: "warning" },
    path: ["body"],
  });

  const [right] = await comark().read(
    '::leg{climb="320" :guide="frontmatter.guide" log}\n## Col\n\n```gpx\nold\n```\n\n```gpx\nnew\n```\n\n:::tip\nSnow.\n:::\n::',
    { data },
  );
  const read = m.safeParse(Leg, right!);
  expect(right?.bound).toEqual({ guide: "frontmatter.guide" });
  expect(read.issues).toEqual([]);
  expect(read.output).toMatchObject({
    guide: "Ada",
    log: true,
    climb: 320,
    before: { lang: "gpx", value: "old" },
    after: { lang: "gpx", value: "new" },
  });
  expect(m.prompt([Leg])).toContain(
    'Props: `guide` (bound as `:guide="…"`, text), `log` (bare, or `"short"` | `"full"`, default `false`), `climb` (number), `href` (optional URL).\nFragments, in this order: heading (`title`), code block (`before`), optional code block (`after`), optional body with only `tip` blocks nested (`body`).',
  );
  expect(m.toJsonSchema(Leg).properties).toMatchObject({
    guide: { type: "string", format: "reference" },
    log: { anyOf: [{ type: "boolean" }, { type: "string", enum: ["short", "full"] }] },
  });

  const Signed = m.block("signed", { props: { guide: m.bound(m.string()) } });
  const fence = m.write(Signed, { guide: "Ada", body: [] });
  expect(fence).toBe('::signed{:guide="guide"}\n::');
  const [back] = await comark().read(fence, { data: { guide: "Ada" } });
  expect(m.safeParse(Signed, back!).output).toEqual({ guide: "Ada", body: [] });

  const Pair = m.block("pair", {
    fragments: { intro: m.paragraph(), lead: m.paragraph(m.text()) },
  });
  const [single] = await comark().read("::pair\nOne.\n::");
  expect(m.safeParse(Pair, single!).issues.map(({ path }) => path)).toEqual([["lead"]]);

  const none = m.block("plain", { fragments: { body: m.richText({ blocks: [] }) } });
  const [nested] = await comark().read("::plain\nText.\n\n:::tip\nSnow.\n:::\n::");
  expect(m.safeParse(none, nested!).issues.map(({ message }) => message)).toEqual([
    "plain, body: the tip block is not one this block takes. Remove it: this block takes no nested block.",
  ]);
});

test("atoms: a list of a block schema reads what each item holds", async () => {
  const Step = m.block("step", {
    props: { checked: m.optional(m.boolean()) },
    fragments: { text: m.paragraph(m.text()), code: m.optional(m.code()) },
  });
  const Guide = m.block("guide", { fragments: { steps: m.list(Step) } });
  const source = [
    "::guide",
    "- [x] Create the config file.",
    "",
    "  ```ts",
    "  export default {};",
    "  ```",
    "- [ ] Pass its path to the plugin.",
    "::",
  ].join("\n");
  const steps = [
    {
      checked: true,
      text: "Create the config file.",
      code: { lang: "ts", value: "export default {};" },
    },
    { checked: false, text: "Pass its path to the plugin." },
  ];

  expect(m.safeParse(Guide, await one(source))).toMatchObject({ success: true, output: { steps } });
  expect(m.write(Guide, { steps })).toBe(source);
  expect(
    m.safeParse(Guide, await one("::guide\n- Create it.\n- > Pass it.\n::")).issues,
  ).toMatchObject([
    { path: ["steps", 1, "text"], where: "steps item 2, text" },
    { path: ["steps", 1] },
  ]);
});

test("generative UI: a json-render catalog and spec, an OpenUI library and program", () => {
  const spec = JSON.stringify({
    root: "card",
    elements: {
      card: {
        type: "TrailCard",
        props: {
          title: "Marmot Ridge",
          stats: [{ label: "Distance", value: "**8** km" }],
        },
        children: ["note"],
      },
      note: { type: "Markdown", props: { content: "Bring water." }, children: [] },
    },
  });
  const program = [
    'root = TrailCard("Marmot Ridge", [{label: "Distance", value: "**8** km"}], [note])',
    'note = Markdown("Bring water.")',
  ].join("\n");
  const markdown = "::trail-card\n## Marmot Ridge\n\n- Distance: **8** km\n\nBring water.\n::";

  const catalog = toCatalog([TrailCard]);
  expect(Object.keys(catalog)).toEqual(["TrailCard", "Markdown"]);
  expect(catalog.TrailCard?.slots).toEqual(["default"]);
  expect(catalog.TrailCard?.props.required).toEqual(["title", "stats"]);

  const library = toLibrarySpec([TrailCard], { root: "trail-card" });
  expect(library.components.TrailCard?.signature).toBe(
    'TrailCard(title: string, stats: {label: string, value: string}[], body?: (TrailCard | Markdown)[], href?: string, variant?: "plain" | "outline")',
  );

  for (const [adapter, source] of [
    [jsonRender({ blocks: [TrailCard] }), spec],
    [openui({ blocks: [TrailCard] }), program],
  ] as const) {
    const [block] = adapter.read(source);
    const result = m.safeParse(TrailCard, block!);
    expect(result.issues).toEqual([]);
    expect(result.success && m.write(TrailCard, result.output)).toBe(markdown);
    expect(adapter.errors(source)).toEqual([]);
  }
  expect(
    JSON.parse(
      jsonRender({ blocks: [TrailCard] }).write(jsonRender({ blocks: [TrailCard] }).read(spec)[0]!),
    ),
  ).toEqual(JSON.parse(spec));
  expect(
    openui({ blocks: [TrailCard] }).write(openui({ blocks: [TrailCard] }).read(program)[0]!),
  ).toBe(program);
});
