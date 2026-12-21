import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
// Samples of the docs site and README, run against the built package.
import { createMarkdownParser, type ElementNode as ComarkElement } from "comark";
import * as m from "markshape";
import { comark } from "markshape/comark";
import { fromDescription, toDescription } from "markshape/description";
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
import { expect, it, vi } from "vite-plus/test";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { TrailCard } from "../examples/basic/markshape.config.ts";
import SvelteTrailCard from "./fixtures/DocsTrailCard.svelte";
import VueTrailCard from "./fixtures/DocsTrailCard.vue";

export type Trail = m.InferOutput<typeof TrailCard>;

const fence =
  '::trail-card{variant="outline" href="/routes/marmot-ridge"}\n## Marmot Ridge\n\nDownload [the map](/maps/marmot.pdf) before you lose signal.\n\n- Distance: **8** km\n- Climb: 320 m\n::';
const page = (name: string) =>
  readFileSync(new URL(`../docs/content/${name}.md`, import.meta.url), "utf8");
// Use the checked-in schemas themselves. Only take declarations, since some examples also read files.
function example(
  name: string,
  file = "guide/schemas",
  index = 0,
): m.BlockSchema<string, Record<string, unknown>> {
  const snippets = Array.from(
    page(file).matchAll(/^```ts.*\n([\s\S]*?)^```$/gm),
    (match) => match[1]!,
  );
  const declarations = snippets.filter((code) => code.includes(`const ${name} = m.`))[index]!;
  const source = declarations.match(/^(?:export )?const [A-Z]\w+ = m\.[\s\S]*?;$/gm)!.join("\n");
  return compileFunction(`${source.replaceAll(/^export /gm, "")}\nreturn ${name};`, ["m", "v"])(
    m,
    v,
  );
}
const Notice = example("Notice");
const guide = page("guide/issues");
const sentences = new Map(
  Array.from(
    guide.matchAll(/\{#([\w-]+)\} .*? \| `{1,2}(.+?)`{1,2} \|$/gm),
    ([, code, message]) => [code!, message!],
  ),
);
const noColon = sentences.get("entry-separator")!;

const missingColon = {
  code: "entry-separator",
  message: noColon,
  path: ["stats", 1],
  block: "trail-card",
  label: "Marmot Ridge",
  where: "stats item 2",
  problem: '"Climb 320 m" has no colon.',
  fix: 'Write it as "Climb: 320 m".',
  received: "Climb 320 m",
};

async function one(source: string, options?: Parameters<ReturnType<typeof comark>["read"]>[1]) {
  const [block] = await comark().read(source, options);
  if (!block) throw new Error("The source has no fence.");
  return block;
}

async function parse<S extends m.BlockSchema>(schema: S, source: string) {
  return m.safeParse(schema, await one(source));
}

/** `code path message` per issue, as the pages list them. */
async function issuesOf(schema: m.BlockSchema, source: string): Promise<string[]> {
  const { issues } = await parse(schema, source);
  return issues.map((issue) => `${issue.code} ${JSON.stringify(issue.path)} ${issue.message}`);
}

async function trail(source = fence): Promise<Trail> {
  const result = await parse(TrailCard, source);
  if (!result.success) throw new Error(result.issues[0]?.message);
  return result.output;
}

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

it("trail card defaults, partial output and Markdown source locations", async () => {
  const output = await trail();
  expect(output).toMatchObject({ href: "/routes/marmot-ridge", variant: "outline" });
  expect(output.title).toBe("Marmot Ridge");
  expect(output.stats.map((stat) => stat.label)).toEqual(["Distance", "Climb"]);
  expect(output.stats[0]?.value).toEqual([["strong", {}, "8"], " km"]);
  expect(output.body.map((node) => (typeof node === "string" ? node : node[0]))).toEqual(["p"]);
  const listFirst = await trail("::trail-card\n- Distance: **8** km\n\n## Marmot Ridge\n::");
  expect(listFirst).toMatchObject({ variant: "plain", title: "Marmot Ridge", body: [] });
  const result = await parse(TrailCard, fence.replace("Climb: 320", "Climb 320"));
  expect(result.success).toBe(false);
  expect(result.issues).toEqual([missingColon]);
  expect(result.output.title).toBe("Marmot Ridge");
  expect(result.output.stats).toHaveLength(1);
  expect(m.safeParse(TrailCard, "not a block" as never).issues.map((issue) => issue.code)).toEqual([
    "fragment-missing",
    "fragment-missing",
  ]);
  const file = fence
    .replace(/^.*\n/, "---\nvariant: outline\nhref: /routes/marmot-ridge\n---\n")
    .replace("Climb:", "Climb")
    .replace(/::$/, "");
  const [block] = markdown({ name: "trail-card" }).read(file, { file: "trails/marmot-ridge.md" });
  expect(block).toMatchObject({
    name: "trail-card",
    props: { variant: "outline", href: "/routes/marmot-ridge" },
    line: 1,
  });
  expect(m.safeParse(TrailCard, block!).issues).toEqual([
    { ...missingColon, file: "trails/marmot-ridge.md", line: 10 },
  ]);
});

const Hut = m.block("hut", {
  props: {
    beds: m.number(),
    open: m.optional(m.boolean(), false),
    code: m.pipe(m.string(), m.regex(/^[A-Z]{3}$/, 'Write three capital letters, such as "MRH".')),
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
const Size = m.block("size", {
  props: {
    line: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1))),
    percent: m.optional(m.pipe(m.number(), m.maxValue(100))),
    log: m.optional(m.flag(m.picklist(["x", "y"]))),
  },
});

it.each([
  [
    Hut,
    '::hut{beds="many" code="mrh" name="ab" site="ftp://example.com/hut" colour="red"}\n# Marmot hut\n\nThis intro has more than five words in it.\n\n1. One\n::',
    {
      beds: "prop-invalid",
      code: "regex",
      name: "too-short",
      site: "url",
      colour: "prop-unknown",
      title: "fragment-invalid",
      intro: "too-many-words",
      steps: "check",
    },
  ],
  [
    TrailCard,
    "::trail-card\n## T\n- A: 1\n- B: 2\n- C: 3\n- D: 4\n- E: 5\n::",
    { stats: "too-long" },
  ],
  [Notice, '::notice{type="party"}\n## Hi\n::', { type: "variant-unknown" }],
  [Size, { line: "2.5", percent: "101", log: true }, { line: "not-integer", percent: "too-large" }],
  [Size, { line: "0", log: "x" }, { line: "too-small" }],
] as const)("issue sentences for %s with %j", async (schema, input, expected) => {
  const block =
    typeof input === "string"
      ? await one(input)
      : { name: schema.name, props: input, children: [] };
  expect(m.safeParse(schema, block).issues).toMatchObject(
    Object.entries(expected).map(([key, code]) => ({
      code,
      path: [key],
      message: sentences.get(code),
    })),
  );
});

it("issue messages, fragment mismatches and typo suggestions", async () => {
  expect(sentences.size).toBe(21);
  const missing = await one(
    '::hut{#marmot .wide data-test="hut" aria-label="Hut"}\n## Marmot hut\n\nShort intro.\n\n1. One\n2. Two\n\nExtra paragraph.\n::',
  );
  expect(m.safeParse(Hut, missing).issues).toMatchObject([
    ...["beds", "code", "name"].map((key) => ({
      code: "prop-missing",
      path: [key],
      message: sentences.get("prop-missing")!.replace("beds", key),
    })),
    { code: "content-unexpected", path: [], message: sentences.get("content-unexpected") },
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
    intro: ["Short intro."],
    steps: ["One", "Two"],
  });
  expect(await issuesOf(TrailCard, "::trail-card\nJust a paragraph.\n::")).toEqual([
    `fragment-missing ["title"] ${sentences.get("fragment-missing")}`,
    'fragment-missing ["stats"] trail-card, stats: the list is missing. Add a list.',
  ]);
  expect(await issuesOf(TrailCard, '::trail-card{variant="big"}\n## T\n- A: 1\n::')).toEqual([
    'prop-invalid ["variant"] trail-card "T", variant: "big" is not an option. Write "plain" or "outline".',
  ]);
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

it("fragment atoms, numbers and flags", () => {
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
  const source =
    '---\ntitle: Two days on the ridge\ndays: 2\nlevel: easy\n---\n# Marmot Ridge\n\nA loop with **one** hut.\n\nStart early.\n\n- Trailhead\n- [Marmot hut](/huts/marmot)\n\n| Item | Grams |\n| --- | --- |\n| Tent | 1200 |\n\n```xml title="ridge.gpx"\n<gpx version="1.1"></gpx>\n```\n\n![The ridge at dawn](/img/ridge.jpg "Dawn")\n\n[Download the map](/maps/marmot.pdf)\n\n> Carry two litres of water.\n\nAnything else.\n';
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
  const told = (props: Record<string, unknown>): string[] =>
    m.safeParse(Size, { name: "size", props, children: [] }).issues.map(({ message }) => message);
  expect(told({ line: "0x10" })).toEqual([
    'size, line: "0x10" is not a number. Write a number such as 8.',
  ]);
});

it("entries, scalar values, links and images", async () => {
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
  expect((await parse(Times, source)).output).toEqual({
    rows: [
      { day: "Monday", hours: 6, note: "over the pass" },
      { day: "Tuesday", hours: 4 },
    ],
  });
  expect(await issuesOf(Times, source)).toEqual([
    'entry-separator ["rows",2] times, rows item 3: "Wednesday" has no semicolon. Write it as "day; hours; note".',
    'fragment-invalid ["rows",3,"hours"] times, rows item 4, hours: "long" is not a number. Write a number such as 8.',
  ]);
  const Levels = m.block("levels", {
    fragments: {
      days: m.list(m.number(), { ordered: false }),
      stages: m.list(m.entry({ label: m.text(), level: m.picklist(["easy", "hard"]) }), {
        ordered: true,
      }),
      huts: m.table({ hut: m.text(), level: m.picklist(["easy", "hard"]) }),
    },
  });
  const result = await parse(
    Levels,
    "::levels\n- 1\n- 2\n\n1. Start: 08:30: easy\n2. End: steep\n\n| Hut | Level |\n| --- | --- |\n| Marmot | hard |\n::",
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
  const Gallery = m.block("gallery", {
    fragments: {
      photos: m.list(m.image()),
      links: m.list(m.entry({ label: m.text(), to: m.link() })),
    },
  });
  const read = (photo: string) =>
    parse(Gallery, `::gallery\n${photo}\n\n1. Map: [the map](/maps/marmot.pdf)\n::`);
  expect((await read("- ![The ridge at dawn](/img/ridge.jpg)")).output).toEqual({
    photos: [{ src: "/img/ridge.jpg", alt: "The ridge at dawn" }],
    links: [{ label: "Map", to: { href: "/maps/marmot.pdf", text: "the map" } }],
  });
  expect((await read("- The ridge: ![at dawn](/img/ridge.jpg)")).issues).toMatchObject([
    { code: "fragment-invalid", path: ["photos", 0] },
  ]);
});

it("optional and unnamed table columns", async () => {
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
  expect((await parse(Gear, source)).output).toEqual({
    gear: [{ item: "Stove", grams: 0 }],
  });

  {
    const Climbs = m.block("climbs", {
      fragments: { data: m.table({ day: m.text() }, { rest: m.number() }) },
    });
    const source = (cell: string): string =>
      `::climbs\n| Day | Marmot Ridge | Heron Lake |\n| --- | --- | --- |\n| Sat | 320 | 40 |\n| Sun | ${cell} | 45 |\n::`;
    expect((await parse(Climbs, source("310"))).output).toEqual({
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
  }
});

it("prop and fragment variants and implicit bodies", async () => {
  const closed =
    '::notice{type="closed" until="2026-06-01"}\nRockfall above the hut.\n\n- Take the lake path.\n::';
  expect((await parse(Notice, closed)).output).toEqual({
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
  const Chart = example("Chart");
  expect(await issuesOf(Chart, "::chart\n```vega-lite\n[1]\n```\n::")).toEqual([
    'check ["spec"] chart, spec: Write the spec as one JSON object.',
  ]);
  expect(
    await issuesOf(Chart, '::chart{type="bar"}\n| day | km |\n| --- | --- |\n| Mon | 8 |\n::'),
  ).toEqual([]);
  const Note = example("Note");
  const Divider = example("Divider");
  expect((await parse(Note, '::note{tone="warn"}\nBring **two** litres.\n::')).output).toEqual({
    tone: "warn",
    body: [["p", {}, "Bring ", ["strong", {}, "two"], " litres."]],
  });
  expect(await issuesOf(Divider, "::divider\nBring water.\n::")).toEqual([
    'content-unexpected [] divider: the paragraph "Bring water." fits no fragment. Remove it.',
  ]);
});

it("prompt instructions and example validation", () => {
  const blocks = [TrailCard, Notice];

  const excerpts = Array.from(
    page("guide/prompt").matchAll(/^````txt \[Output excerpt\]\n([\s\S]*?)\n````$/gm),
    (match) => match[1],
  );
  expect(excerpts).toHaveLength(2);
  const [card, notice] = excerpts;
  expect(m.prompt(blocks, { only: ["trail-card"] })).toBe(card);
  expect(m.prompt(blocks, { only: ["notice"] })).toBe(
    [
      notice,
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
  const file = m.prompt(blocks, {
    only: ["trail-card"],
    adapter: markdown({ name: "trail-card" }),
  });
  expect(file).toMatch(/^### `trail-card`\n/);
  expect(file).toContain("```md\n---\nhref: /routes/marmot-ridge\nvariant: outline\n---\n");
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

it("writing and editing cards", async () => {
  const data: Trail = {
    href: "/routes/heron-lake",
    variant: "plain",
    title: "Heron Lake",
    stats: [
      { label: "Distance", value: ["3 km"] },
      { label: "Climb", value: [["strong", {}, "40"], " m"] },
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
  const Rated = example("Rated", "guide/writing");
  const rating = {
    stars: 4,
    featured: true,
    tags: ["hut", "pass"],
    title: "Marmot Ridge",
    body: [],
  };
  const rated = m.write(Rated, rating);
  expect(rated).toBe(
    '::rated{:stars="4" featured title="Marmot Ridge"}\n---\ntags:\n  - hut\n  - pass\n---\n::',
  );
  expect((await parse(Rated, rated)).output).toEqual(rating);
  expect(
    m.stringify([
      [
        "p",
        {},
        "Download ",
        ["a", { href: "/maps/marmot.pdf" }, "the map"],
        " before you lose ",
        ["strong", {}, "signal"],
        ".",
      ],
    ]),
  ).toBe("Download [the map](/maps/marmot.pdf) before you lose **signal**.");
  const output = await trail();
  const stats: Trail["stats"] = [...output.stats, { label: "Time", value: ["4 h"] }];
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
      stats: [{ label: "Distance", value: ["3 km"] }],
      body: [["p", {}, "Flat and shaded."]],
    }),
  ).toBe("::trail-card\n## Heron Lake\n\n- Distance: 3 km\n\nFlat and shaded.\n::");
});

it("partial blocks and streaming traces", async () => {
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
  const full =
    '::trail-card{variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n- Climb: 320 m\n::\n';
  for (const [cut, last, open, success, pending, count] of [
    [30, '::trail-card{variant="outline"', true, false, ["title", "stats"], 0],
    [52, "- D", true, false, ["stats"], 0],
    [77, "- Climb", true, false, ["stats"], 1],
    [86, ":", true, true, [], 2],
    [full.length, "", undefined, true, [], 2],
  ] as const) {
    const source = full.slice(0, cut);
    const block = await one(source, { partial: true });
    const result = m.safeParse(TrailCard, block, { partial: block.open });
    expect(source.split("\n").at(-1)).toBe(last);
    expect(block.open).toBe(open);
    expect(result).toMatchObject({ success, pending, issues: [] });
    expect(result.output.stats?.length ?? 0).toBe(count);
  }
});

it("Standard Schema, JSON Schema and editor labels", async () => {
  const standard = TrailCard["~standard"];
  expect([standard.version, standard.vendor]).toEqual([1, "markshape"]);
  expect(standard.validate(await one(fence))).toHaveProperty("value.title", "Marmot Ridge");
  expect(standard.validate(await one(fence.replace("Climb: 320", "Climb 320")))).toEqual({
    issues: [{ message: noColon, path: ["stats", 1] }],
  });
  const Stage = example("Stage", "guide/standard-schema");
  expect((await parse(Stage, '::stage{day="3"}\n::')).output).toEqual({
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
    variant: { type: "picklist", options: ["plain", "outline"], optional: true, fallback: "plain" },
  });
  const restored = fromDescription(toDescription(TrailCard));
  expect(restored.name).toBe("trail-card");
  const card = await one(fence);
  expect(m.safeParse(restored, card).output).toEqual(await trail());
  for (const adapter of [
    markdown({ name: "trail-card" }),
    jsonRender({ blocks: [TrailCard] }),
    openui({ blocks: [TrailCard] }),
  ]) {
    expect(m.safeParse(TrailCard, adapter.read(adapter.write(card))[0]!).success).toBe(true);
  }
  expect(m.toJsonSchema(Notice).oneOf?.map((shape) => shape.required)).toEqual([
    ["type", "until"],
    ["type"],
  ]);

  {
    const Stage = example("Stage", "guide/schemas", 1);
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
  }
});

it("sections and frontmatter", () => {
  const Faq = example("Faq", "integrations/markdown");
  const faq =
    "# Questions\n\nWhat people ask before a first hike.\n\n## Do I need a map?\n\nYes. Download [the map](/maps/marmot.pdf) before you lose signal.\n\n## How long is the ridge?\n\nAbout four hours.\n\nLonger in fog.\n";
  const [page] = markdown({ name: "faq" }).read(faq, { file: "faq.md" });
  const result = m.safeParse(Faq, page!);
  expect(result.output).toMatchObject({
    questions: [{ question: "Do I need a map?" }, { question: "How long is the ridge?" }],
  });
  expect(result.issues.map((issue) => [issue.message, issue.line])).toEqual([
    [
      'faq "Questions", question 2: the paragraph "Longer in fog." fits no fragment. Remove it.',
      13,
    ],
  ]);

  {
    const Skill = example("Skill", "integrations/frontmatter");
    const skill =
      "---\nname: Trail Notes\ndescription: Use when writing a trail card.\ntags:\n  - hiking\n---\n\n# Trail notes\n\nThe body can say anything.\n";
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
  }
});

it("whole pages, file checks and config identity", async () => {
  const Page = example("Page", "integrations/comark");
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
  const Skill = example("Skill", "guide/atoms");
  const skill = "---\nname: trail-notes\ndescription: Notes.\n---\n";
  const at = (file: string) =>
    m.safeParse(Skill, markdown({ name: "frontmatter" }).read(skill, { file })[0]!).issues;
  expect(at("skills/trail-notes/SKILL.md")).toEqual([]);
  expect(at("skills/notes/SKILL.md").map((issue) => issue.message)).toEqual([
    "frontmatter: Give the skill the name of its folder.",
  ]);
  const config = m.defineConfig({ blocks: [TrailCard], files: { "trails/*.md": TrailCard } });
  expect(config.blocks).toEqual([TrailCard]);
});

it("nested fences and renderer nodes", async () => {
  const guide =
    '# Trails\n\n::tabs\n:::tabs-item{label="Card"}\n::::trail-card{href="/routes/heron-lake"}\n## Heron Lake\n\n- Distance: 3 km\n::::\n:::\n::\n';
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
      children: [["h2", {}, "Marmot Ridge"]],
    },
  );
  const Bars = example("Bars", "integrations/comark-ui");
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

it("Vue, React and Svelte cards and nested components", async () => {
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

  {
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
    const content = "<h2>Marmot Ridge</h2><ul><li>Distance: <strong>8</strong> km</li></ul>";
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
  }
});

it("nested blocks and lists of blocks", async () => {
  const Route = example("Route");
  const Routes = example("Routes");
  const source =
    '::routes\n## Routes\n\n:::route{label="Short"}\nTwo hours.\n:::\n\n:::route{label="Long"}\nSix hours.\n:::\n::';
  const paragraph = (value: string): m.Node => ["p", {}, value];
  const output = {
    title: "Routes",
    routes: [
      { label: "Short", body: [paragraph("Two hours.")] },
      { label: "Long", body: [paragraph("Six hours.")] },
    ],
  };
  expect((await parse(Routes, source)).output).toEqual(output);
  expect(await issuesOf(Routes, source.replace('label="Long"', 'labl="Long"'))).toEqual([
    'prop-unknown ["routes",1,"labl"] routes "Routes", route 2, labl: the block has no such prop. Did you mean `label`?',
    'prop-missing ["routes",1,"label"] routes "Routes", route 2, label: the prop is missing. Add it to the block.',
  ]);
  expect(m.write(Routes, output)).toBe(source);
  const Hero = m.block("hero", { fragments: { title: m.heading(), lead: Route } });
  expect(await issuesOf(Hero, "::hero\n## Marmot Ridge\n::")).toEqual([
    'fragment-missing ["lead"] hero "Marmot Ridge", lead: the route block is missing. Add a nested route block after the heading.',
  ]);

  {
    const Guide = example("Guide", "guide/atoms");
    const source =
      "::guide\n- [x] Create the config file.\n\n  ```ts\n  export default {};\n  ```\n- [ ] Pass its path to the plugin.\n::";
    const steps = [
      {
        checked: true,
        text: "Create the config file.",
        code: { lang: "ts", value: "export default {};" },
      },
      { checked: false, text: "Pass its path to the plugin." },
    ];
    expect(await parse(Guide, source)).toMatchObject({
      success: true,
      output: { steps },
    });
    expect(m.write(Guide, { steps })).toBe(source);
    expect((await parse(Guide, "::guide\n- Create it.\n- > Pass it.\n::")).issues).toMatchObject([
      { path: ["steps", 1, "text"], where: "steps item 2, text" },
      { path: ["steps", 1] },
    ]);
  }
});

it("block checks and thrown errors", async () => {
  const Stage = example("Stage");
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

  {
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
    expect((await parse(Stage, "::stage\n## Marmot Ridge\n::")).issues[0]?.message).toContain(
      'stage "Marmot Ridge": the check `in-order` threw "no stage".',
    );
  }
});

it("bindings, unsafe values and loose text", async () => {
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
      message: sentences.get("prop-unbound"),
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
  const Screenshot = m.block("screenshot", {
    props: { src: m.string(), alt: m.string(), href: m.optional(m.string()) },
  });
  const [block] = await comark().read(
    '::screenshot{src="a.png" alt="A" href="https://safe.example" :href=\'"javascript:alert(1)"\'}\n::',
  );
  const result = m.safeParse(Screenshot, block!);
  expect(block?.unsafe).toEqual({ href: "javascript:alert(1)" });
  expect(result.output.href).toBe("https://safe.example");
  expect(result.issues.map(({ code, received, message }) => [code, received, message])).toEqual([
    ["prop-unsafe", "javascript:alert(1)", sentences.get("prop-unsafe")],
  ]);
  const Annotation = m.block("annotation", { fragments: { note: m.richText() } });
  const [node] = (await createMarkdownParser()(":::annotation\nNote **b**\n:::")).nodes;
  const { output } = m.safeParse(Annotation, comark().from(node as ComarkElement));
  expect(output.note).toEqual(["Note ", ["strong", {}, "b"]]);
});

it("highlighted code and info lines", async () => {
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
  const parsed = m.safeParse(Snippet, block);
  expect(parsed.output).toEqual({
    code: {
      lang: "ts",
      meta: "[src/a.ts] {2}",
      filename: "src/a.ts",
      highlights: [2],
      value: "const a = 1;\nexport {};",
    },
  });
  expect(m.nodesOf(parsed.output, "code")[0]).toBe(pre);
  const info = await parse(Snippet, "::snippet\n```ts [src/a.ts] {2,4-5}\nconst a = 1;\n```\n::");
  expect(info.output.code).toMatchObject({ filename: "src/a.ts", highlights: [2, 4, 5] });
});

it("comark-ui readers and custom checks", async () => {
  const Diff = example("Diff", "integrations/comark-ui");
  const messages = async (source: string): Promise<string[]> =>
    (await parse(Diff, source)).issues.map((issue) => issue.message);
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
  const read = await parse(Diff, same);
  const rule = (issue: m.Issue): string => `comark/diff/${issue.rule ?? issue.code}`;
  expect(read.issues.map(rule)).toEqual([
    "comark/diff/prop-unknown",
    "comark/diff/content-unexpected",
    "comark/diff/no-change",
  ]);
  expect(read.issues[1]?.node).toEqual({ type: "list", tag: "ul" });
  const [before] = m.nodesOf(read.output, "before");
  expect(before?.[0]).toBe("pre");
  const Bars = example("Bars", "integrations/comark-ui");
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

it("rich text and list props", async () => {
  const Banner = example("Banner");
  const source = '::banner{title="Open **all** winter"}\n::';
  const title = ["Open ", ["strong", {}, "all"], " winter"];
  const block = await one(source, { blocks: [Banner] });
  expect(m.safeParse(Banner, block).output).toEqual({ title });
  expect(m.write(Banner, { title })).toBe(source);
  expect((await parse(Banner, source)).output).toEqual({ title: ["Open **all** winter"] });
  const [file] = markdown({ name: "banner" }).read("---\ntitle: Open **all** winter\n---\n", {
    blocks: [Banner],
  });
  expect(m.safeParse(Banner, file!).output).toEqual({ title });
  const Post = example("Post");
  expect((await parse(Post, '::post{:tags=\'["hut", "pass"]\'}\n::')).output).toEqual({
    tags: ["hut", "pass"],
  });
  expect((await parse(Post, "::post{:tags='[\"hut\", 7]'}\n::")).issues[0]?.message).toBe(
    "post, tags item 2: 7 is not text. Put it in quotes.",
  );
  expect((await parse(Post, "::post\n::")).issues[0]?.code).toBe("too-short");
  expect(m.write(Post, { tags: ["hut", "pass"] })).toBe(
    "::post\n---\ntags:\n  - hut\n  - pass\n---\n::",
  );
});

it("arrays of fragments and named blocks", async () => {
  const Install = example("Install");
  const pnpm = "```sh [pnpm]\npnpm add markshape\n```";
  const npm = "```sh [npm]\nnpm install markshape\n```";
  const whole = m.safeParse(
    Install,
    await one(`::install\n## Install\n\n${pnpm}\n\n${npm}\n\n[Read the guide](/guide)\n::`),
  );
  expect(whole.issues).toEqual([]);
  expect(whole.output.files).toMatchObject([{ filename: "pnpm" }, { filename: "npm" }]);
  expect(whole.output.actions).toEqual([{ href: "/guide", text: "Read the guide" }]);
  expect((await parse(Install, `::install\n## Install\n\n${pnpm}\n::`)).issues[0]?.message).toBe(
    'install "Install", files: it has 1 item and needs at least 2. Add 1 more.',
  );
  expect(() => m.array(m.richText())).toThrow(TypeError);
  const Page = example("Page");
  const hero = (title: string) => `:::hero\n## ${title}\n:::`;
  const written = `::page\n${hero("A day on the ridge")}\n\n:::cta{to="/routes"}\nSee the routes\n:::\n\n${hero("And a night")}\n::`;
  const output = {
    sections: [
      { block: "hero", title: "A day on the ridge" },
      { block: "cta", to: "/routes", label: "See the routes" },
      { block: "hero", title: "And a night" },
    ],
  };
  const result = await parse(Page, written);
  expect(result).toMatchObject({ success: true, output });
  expect(result.success && m.write(Page, result.output)).toBe(written);
  expect((await parse(Page, written.replace('{to="/routes"}', ""))).issues[0]?.message).toBe(
    "page, sections item 2 (cta), to: the prop is missing. Add it to the block.",
  );
  expect(() => m.array([m.block("card", { props: { block: m.string() }, fragments: {} })])).toThrow(
    TypeError,
  );
});

it("leg bindings, flags, nested blocks and custom fixes", async () => {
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
  const wrong = await one(
    '::leg{href="javascript:alert(1)" climb="+320" guide="Ada" log="false"}\n## Col\n\n:::warning\nSnow.\n:::\n::',
    { data },
  );
  const told = m.safeParse(Leg, wrong);
  expect(wrong.unsafe).toEqual({ href: "javascript:alert(1)" });
  expect(wrong.written).toEqual(["href", "climb", "guide", "log"]);
  expect(told.output).toEqual({ log: false, title: "Col", body: [] });
  expect(told.issues).toMatchObject([
    {
      code: "prop-unsafe",
      message:
        'leg "Col", href: `href` is "javascript:alert(1)", which Comark leaves out as unsafe. Write an http or https URL, or a path.',
    },
    { code: "check", message: 'leg "Col", climb: Write the metres without a sign.' },
    { code: "prop-literal", message: sentences.get("prop-literal") },
    {
      code: "fragment-missing",
      rule: "track",
      message: 'leg "Col", before: the code block is missing. Add the old track in a code block.',
    },
    {
      code: "block-unknown",
      message: sentences.get("block-unknown"),
      received: "warning",
      node: { type: "block", tag: "warning" },
      path: ["body"],
    },
  ]);
  const right = await one(
    '::leg{climb="320" :guide="frontmatter.guide" log}\n## Col\n\n```gpx\nold\n```\n\n```gpx\nnew\n```\n\n:::tip\nSnow.\n:::\n::',
    { data },
  );
  const read = m.safeParse(Leg, right);
  expect(right.bound).toEqual({ guide: "frontmatter.guide" });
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
  const back = await one(fence, { data: { guide: "Ada" } });
  expect(m.safeParse(Signed, back).output).toEqual({ guide: "Ada", body: [] });
  const Pair = m.block("pair", {
    fragments: { intro: m.paragraph(), lead: m.paragraph(m.text()) },
  });
  expect((await parse(Pair, "::pair\nOne.\n::")).issues).toMatchObject([{ path: ["lead"] }]);
  const none = m.block("plain", { fragments: { body: m.richText({ blocks: [] }) } });
  const nested = await parse(none, "::plain\nText.\n\n:::tip\nSnow.\n:::\n::");
  expect(nested.issues).toMatchObject([
    {
      message:
        "plain, body: the tip block is not one this block takes. Remove it: this block takes no nested block.",
    },
  ]);
});

it("json-render and OpenUI round trips", () => {
  const spec = JSON.stringify({
    root: "card",
    elements: {
      card: {
        type: "TrailCard",
        props: { title: "Marmot Ridge", stats: [{ label: "Distance", value: "**8** km" }] },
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
    const written = adapter.write(block!);
    if (adapter.name === "openui") expect(written).toBe(source);
    else expect(JSON.parse(written)).toEqual(JSON.parse(source));
  }
});
