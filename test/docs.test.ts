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
import { expect, test, vi } from "vite-plus/test";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { TrailCard } from "../examples/basic/markshape.config.ts";
import SvelteTrailCard from "./fixtures/DocsTrailCard.svelte";
import VueTrailCard from "./fixtures/DocsTrailCard.vue";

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

const fence =
  '::trail-card{variant="outline" href="/routes/marmot-ridge"}\n## Marmot Ridge\n\nDownload [the map](/maps/marmot.pdf) before you lose signal.\n\n- Distance: **8** km\n- Climb: 320 m\n::';
const noColon =
  'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".';

async function one(source: string, options?: { partial?: boolean }): Promise<m.Block> {
  const [block] = await comark().read(source, options);
  if (!block) throw new Error("The source has no fence.");
  return block;
}

const issuesOf = async (schema: m.BlockSchema, source: string) =>
  m
    .safeParse(schema, await one(source))
    .issues.map((i) => `${i.code} ${JSON.stringify(i.path)} ${i.message}`);

async function trail(source = fence): Promise<Trail> {
  const r = m.safeParse(TrailCard, await one(source));
  if (!r.success) throw new Error(r.issues[0]?.message);
  return r.output;
}

test("trail card, issue codes, fragment mismatches, typos, and number/flag actions", async () => {
  const output = await trail();
  expect(output).toMatchObject({
    href: "/routes/marmot-ridge",
    variant: "outline",
    title: "Marmot Ridge",
  });
  expect(output.stats[0]).toEqual({ label: "Distance", value: [["strong", {}, "8"], " km"] });
  expect(await trail("::trail-card\n- Distance: **8** km\n\n## Marmot Ridge\n::")).toMatchObject({
    variant: "plain",
    title: "Marmot Ridge",
    body: [],
  });

  const broken = m.safeParse(TrailCard, await one(fence.replace("Climb: 320", "Climb 320")));
  expect(broken).toMatchObject({
    success: false,
    issues: [
      { code: "entry-separator", message: noColon, path: ["stats", 1], block: "trail-card" },
    ],
  });
  expect(broken.output.stats).toHaveLength(1);
  expect(m.safeParse(TrailCard, "not a block" as never).issues.map((i) => i.code)).toEqual([
    "fragment-missing",
    "fragment-missing",
  ]);

  const file =
    "---\nvariant: outline\nhref: /routes/marmot-ridge\n---\n## Marmot Ridge\n\nDownload [the map](/maps/marmot.pdf) before you lose signal.\n\n- Distance: **8** km\n- Climb 320 m\n";
  expect(
    m.safeParse(
      TrailCard,
      markdown({ name: "trail-card" }).read(file, { file: "trails/marmot-ridge.md" })[0]!,
    ).issues,
  ).toMatchObject([
    { code: "entry-separator", message: noColon, file: "trails/marmot-ridge.md", line: 10 },
  ]);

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
  ).toMatchObject({ beds: 12, open: true, code: "MRH", name: "Marmot", steps: ["One", "Two"] });

  expect(
    await issuesOf(TrailCard, "::trail-card\n## T\n- A: 1\n- B: 2\n- C: 3\n- D: 4\n- E: 5\n::"),
  ).toEqual([
    'too-long ["stats"] trail-card "T", stats: it has 5 items and the limit is 4. Remove 1.',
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
  expect(await issuesOf(Notice, '::notice{type="party"}\n## Hi\n::')).toEqual([
    'variant-unknown ["type"] notice "Hi", type: "party" matches no variant. Write "closed", "weather" or "tip".',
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

  const Size = m.block("size", {
    props: {
      line: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1))),
      percent: m.optional(m.pipe(m.number(), m.maxValue(100))),
      log: m.optional(m.flag(m.picklist(["x", "y"]))),
    },
  });
  const told = (props: Record<string, unknown>) =>
    m.safeParse(Size, { name: "size", props, children: [] }).issues.map((i) => i.message);
  expect(told({ line: "2.5", percent: "101", log: true })).toEqual([
    "size, line: 2.5 is not a whole number. Write it without a fraction.",
    "size, percent: 101 is above 100. Write 100 or less.",
  ]);
  expect(told({ line: "0", log: "x" })).toEqual(["size, line: 0 is below 1. Write 1 or more."]);
  expect(told({ line: "0x10" })).toEqual([
    'size, line: "0x10" is not a number. Write a number such as 8.',
  ]);
});

test("atoms, entries, tables, variants, nested blocks, and block checks", async () => {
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
  const guideSrc =
    '---\ntitle: Two days on the ridge\ndays: 2\nlevel: easy\n---\n# Marmot Ridge\n\nA loop with **one** hut.\n\nStart early.\n\n- Trailhead\n- [Marmot hut](/huts/marmot)\n\n| Item | Grams |\n| --- | --- |\n| Tent | 1200 |\n\n```xml title="ridge.gpx"\n<gpx version="1.1"></gpx>\n```\n\n![The ridge at dawn](/img/ridge.jpg "Dawn")\n\n[Download the map](/maps/marmot.pdf)\n\n> Carry two litres of water.\n\nAnything else.\n';
  const guide = m.safeParse(Guide, markdown({ name: "guide" }).read(guideSrc)[0]!);
  expect(guide.issues).toEqual([]);
  expect(guide.output).toMatchObject({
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
  expect(m.stringify(guide.output.tip ?? [])).toBe("Carry two litres of water.");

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
  const timesSrc =
    "::times\n- Monday; 6; over the pass\n- Tuesday; 4\n- Wednesday\n- Thursday; long\n::";
  expect(m.safeParse(Times, await one(timesSrc)).output).toEqual({
    rows: [
      { day: "Monday", hours: 6, note: "over the pass" },
      { day: "Tuesday", hours: 4 },
    ],
  });
  expect(await issuesOf(Times, timesSrc)).toEqual([
    'entry-separator ["rows",2] times, rows item 3: "Wednesday" has no semicolon. Write it as "day; hours; note".',
    'fragment-invalid ["rows",3,"hours"] times, rows item 4, hours: "long" is not a number. Write a number such as 8.',
  ]);

  const Gear = m.block("gear", {
    fragments: {
      gear: m.table({
        item: m.text(),
        packed: m.optional(m.boolean()),
        grams: m.optional(m.number(), 0),
      }),
    },
  });
  expect(
    m.safeParse(
      Gear,
      await one("::gear\n| Item | Packed | Grams |\n| --- | --- | --- |\n| Stove | | |\n::"),
    ).output,
  ).toEqual({
    gear: [{ item: "Stove", grams: 0 }],
  });

  const Climbs = m.block("climbs", {
    fragments: { data: m.table({ day: m.text() }, { rest: m.number() }) },
  });
  const climbsSrc = (c: string) =>
    `::climbs\n| Day | Marmot Ridge | Heron Lake |\n| --- | --- | --- |\n| Sat | 320 | 40 |\n| Sun | ${c} | 45 |\n::`;
  expect(m.safeParse(Climbs, await one(climbsSrc("310"))).output).toEqual({
    data: {
      headers: ["Day", "Marmot Ridge", "Heron Lake"],
      rows: [
        { day: "Sat", rest: { "Marmot Ridge": 320, "Heron Lake": 40 } },
        { day: "Sun", rest: { "Marmot Ridge": 310, "Heron Lake": 45 } },
      ],
    },
  });
  expect(await issuesOf(Climbs, climbsSrc("steep"))).toEqual([
    'fragment-invalid ["data",1,"Marmot Ridge"] climbs, data row 2, Marmot Ridge: "steep" is not a number. Write a number such as 8.',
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
  const levels = m.safeParse(
    Levels,
    await one(
      "::levels\n- 1\n- 2\n\n1. Start: 08:30: easy\n2. End: steep\n\n| Hut | Level |\n| --- | --- |\n| Marmot | hard |\n::",
    ),
  );
  expect(levels.output).toEqual({
    days: [1, 2],
    stages: [],
    huts: [{ hut: "Marmot", level: "hard" }],
  });
  expect(levels.issues).toHaveLength(2);
  expect(
    await issuesOf(
      m.block("days", { fragments: { days: m.list(m.number(), { ordered: false }) } }),
      "::days\n1. 1\n::",
    ),
  ).toEqual([
    'fragment-invalid ["days"] days, days: the list is numbered. Start each item with a dash.',
  ]);

  expect(
    m.safeParse(
      Notice,
      await one('::notice{type="closed" until="2026-06-01"}\nRockfall.\n\n- Lake path.\n::'),
    ).output,
  ).toEqual({ type: "closed", until: "2026-06-01", reason: "Rockfall.", detours: ["Lake path."] });
  expect(() =>
    m.block("card", { props: { title: m.string() }, fragments: { title: m.heading() } }),
  ).toThrow(
    'card uses "title" for a prop and a fragment. Rename one: both land in the same object.',
  );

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

  const Route = m.block("route", {
    props: { label: m.string() },
    fragments: { body: m.richText() },
  });
  const Routes = m.block("routes", {
    fragments: { title: m.heading(), routes: m.pipe(m.array(Route), m.minLength(2)) },
  });
  const routesSrc =
    '::routes\n## Routes\n\n:::route{label="Short"}\nTwo hours.\n:::\n\n:::route{label="Long"}\nSix hours.\n:::\n::';
  const routesOut = {
    title: "Routes",
    routes: [
      { label: "Short", body: [["p", {}, "Two hours."] as m.Node] },
      { label: "Long", body: [["p", {}, "Six hours."] as m.Node] },
    ],
  };
  expect(m.safeParse(Routes, await one(routesSrc)).output).toEqual(routesOut);
  expect(m.write(Routes, routesOut)).toBe(routesSrc);
  expect(await issuesOf(Routes, routesSrc.replace('label="Long"', 'labl="Long"'))).toEqual([
    'prop-unknown ["routes",1,"labl"] routes "Routes", route 2, labl: the block has no such prop. Did you mean `label`?',
    'prop-missing ["routes",1,"label"] routes "Routes", route 2, label: the prop is missing. Add it to the block.',
  ]);
  expect(
    await issuesOf(
      m.block("hero", { fragments: { title: m.heading(), lead: Route } }),
      "::hero\n## Marmot Ridge\n::",
    ),
  ).toEqual([
    'fragment-missing ["lead"] hero "Marmot Ridge", lead: the route block is missing. Add a nested route block after the heading.',
  ]);

  const Stage = m.pipe(
    m.block("stage", {
      props: { from: m.number(), to: m.number() },
      fragments: { title: m.heading() },
    }),
    m.check(
      (s) => s.from < s.to,
      (s) => `Write a \`to\` above ${s.from}.`,
      { path: ["to"] },
    ),
  );
  expect(
    await issuesOf(Stage, '::stage{from="12" to="8" pace="slow"}\n## Marmot Ridge\n::'),
  ).toEqual([
    'prop-unknown ["pace"] stage "Marmot Ridge", pace: the block has no such prop. Remove it, or use one of from, to.',
    'check ["to"] stage "Marmot Ridge", to: Write a `to` above 12.',
  ]);
  expect(await issuesOf(Stage, '::stage{from="12"}\n## Marmot Ridge\n::')).toEqual([
    'prop-missing ["to"] stage "Marmot Ridge", to: the prop is missing. Add it to the block.',
  ]);
  const Throwing = m.pipe(
    m.block("stage", { fragments: { title: m.heading() } }),
    m.check(
      (): boolean => {
        throw new Error("no stage");
      },
      "Never.",
      { id: "in-order" },
    ),
  );
  expect(
    m.safeParse(Throwing, { name: "stage", props: {}, children: [["h2", {}, "Marmot Ridge"]] })
      .issues[0]?.message,
  ).toContain('stage "Marmot Ridge": the check `in-order` threw "no stage".');
});

test("prompt, write, stringify, and streaming", async () => {
  expect(m.prompt([TrailCard, Notice], { only: ["trail-card"] })).toBe(
    '### `::trail-card`\nTrail name, then one stat per line as Label: value.\nProps: `href` (optional URL), `variant` (`"plain"` | `"outline"`, default `"plain"`).\nFragments, in this order: heading (`title`), 1 to 4 bullet items as `Label: value` (`stats`), optional body (`body`).\n```md\n::trail-card{href="/routes/marmot-ridge" variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n::\n```',
  );
  expect(m.prompt([Notice])).toContain('When `type` is `"closed"`:\n');
  expect(m.prompt([TrailCard], { adapter: markdown({ name: "trail-card" }) })).toContain(
    "### `trail-card`\n",
  );
  expect(() =>
    m.prompt([
      m.block("short", {
        fragments: { title: m.pipe(m.heading(), m.maxLength(3)) },
        example: { title: "Too long" },
      }),
    ]),
  ).toThrow("The example of short does not parse.");

  const output = await trail();
  const editedStats: Trail["stats"] = [...output.stats, { label: "Time", value: ["4 h"] }];
  const bodyStr = "Download [the map](/maps/marmot.pdf) before you lose signal.";
  const listStr = "- Distance: **8** km\n- Climb: 320 m\n- Time: 4 h";
  expect(m.write(TrailCard, { ...output, variant: "plain", stats: editedStats })).toBe(
    `::trail-card{href="/routes/marmot-ridge"}\n## Marmot Ridge\n\n${listStr}\n\n${bodyStr}\n::`,
  );
  expect(
    m.write(
      TrailCard,
      { ...output, stats: editedStats },
      { adapter: markdown({ name: "trail-card" }) },
    ),
  ).toBe(
    `---\nhref: /routes/marmot-ridge\nvariant: outline\n---\n\n## Marmot Ridge\n\n${listStr}\n\n${bodyStr}\n`,
  );
  expect(m.write(TrailCard, { ...output, body: [] })).not.toContain(bodyStr);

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

  const half = '::trail-card{variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n- Climb';
  const openBlock = await one(half, { partial: true });
  expect(openBlock.open).toBe(true);
  expect(m.safeParse(TrailCard, openBlock, { partial: openBlock.open })).toMatchObject({
    success: false,
    issues: [],
    pending: ["stats"],
    output: { title: "Marmot Ridge" },
  });
  expect(m.safeParse(TrailCard, openBlock).issues.map((i) => i.message)).toEqual([
    'trail-card "Marmot Ridge", stats item 2: "Climb" has no colon. Write it as "label: value".',
  ]);
  const full =
    '::trail-card{variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n- Climb: 320 m\n::\n';
  const rows = [];
  for (const cut of [30, 52, 77, 86, full.length]) {
    const b = await one(full.slice(0, cut), { partial: true });
    const r = m.safeParse(TrailCard, b, { partial: b.open });
    rows.push([b.open, r.success, r.pending, r.output.stats?.length ?? 0, r.issues.length]);
  }
  expect(rows).toEqual([
    [true, false, ["title", "stats"], 0, 0],
    [true, false, ["stats"], 0, 0],
    [true, false, ["stats"], 1, 0],
    [true, true, [], 2, 0],
    [undefined, true, [], 2, 0],
  ]);
});

test("Standard Schema, JSON Schema, Block Description, editor labels, sections, frontmatter, and whole page", async () => {
  expect([TrailCard["~standard"].version, TrailCard["~standard"].vendor]).toEqual([1, "markshape"]);
  expect(TrailCard["~standard"].validate(await one(fence))).toHaveProperty(
    "value.title",
    "Marmot Ridge",
  );
  expect(
    TrailCard["~standard"].validate(await one(fence.replace("Climb: 320", "Climb 320"))),
  ).toEqual({
    issues: [{ message: noColon, path: ["stats", 1] }],
  });

  const Stage = m.block("stage", {
    props: {
      day: v.pipe(v.string(), v.transform(Number), v.integer("Write the day as a whole number")),
      huts: m.optional(m.number(), 1),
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
  expect(fromDescription(toDescription(TrailCard)).name).toBe("trail-card");
  expect(m.toJsonSchema(Notice).oneOf?.map((s) => s.required)).toEqual([
    ["type", "until"],
    ["type"],
  ]);

  const Labelled = m.block("stage", {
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
    fragments: { title: m.pipe(m.heading(), m.meta({ title: "Name" })) },
  });
  expect(m.toJsonSchema(Labelled).properties).toEqual({
    day: {
      type: "integer",
      title: "Day",
      description: "The day of the route, counted from 1.",
      examples: [3],
      "x-meta": { widget: "stepper" },
    },
  });
  expect(m.prompt([Labelled])).toContain("### `::stage` (Stage)\n");
  expect(
    m.pipe(m.block("stage", {}), m.meta({ icon: "i-lucide-flag", group: "Routes" })).pipe,
  ).toHaveLength(1);

  const Question = m.block("question", {
    fragments: {
      question: m.heading(m.text(), { depth: 2 }),
      answer: m.pipe(m.paragraph(), m.maxWords(12)),
    },
  });
  const Faq = m.block("faq", {
    sections: ["questions"],
    fragments: {
      title: m.heading(m.text(), { depth: 1 }),
      intro: m.paragraph(m.text()),
      questions: m.array(Question),
    },
  });
  const faq =
    "# Questions\n\nWhat people ask.\n\n## Do I need a map?\n\nYes.\n\n## How long?\n\nAbout four hours.\n\nLonger in fog.\n";
  expect(
    m.safeParse(Faq, markdown({ name: "faq" }).read(faq, { file: "faq.md" })[0]!).issues,
  ).toMatchObject([{ code: "content-unexpected", line: 13 }]);

  const Skill = m.frontmatter({
    name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lowercase letters, digits and dashes.")),
    description: m.pipe(m.string(), m.maxLength(1024)),
    license: m.optional(m.string()),
  });
  const [skillBlock] = markdown({ name: "frontmatter" }).read(
    "---\nname: Trail Notes\ndescription: Use when writing a trail card.\ntags:\n  - hiking\n---\n\n# Trail notes\n\nFree body.\n",
    { file: "skills/trail-notes/SKILL.md" },
  );
  expect(m.safeParse(Skill, skillBlock!).issues).toHaveLength(2);
  expect(m.safeParse(m.frontmatter(Skill.props, { loose: true }), skillBlock!).issues).toHaveLength(
    1,
  );

  const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });
  const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
  const Page = m.block("page", {
    props: { title: m.string() },
    fragments: { sections: m.array([Hero, Cta]) },
  });
  const pageBlocks = await comark().read(
    '---\ntitle: Home\n---\n\n::hero\n# Plan the week\n::\n\n::cta{to="/start"}\n::\n',
    { whole: Page },
  );
  expect(pageBlocks.map((b) => b.name)).toEqual(["page", "hero", "cta"]);
  expect(m.safeParse(Page, pageBlocks[0]!).output).toEqual({
    title: "Home",
    sections: [
      { block: "hero", title: "Plan the week" },
      { block: "cta", to: "/start" },
    ],
  });
  expect(
    m.defineConfig({ adapter: comark(), files: { "content/**/*.md": Page } }).adapter?.name,
  ).toBe("comark");

  const SkillFolder = m.pipe(
    m.frontmatter({ name: m.string(), description: m.string() }),
    m.check(
      (s, { file }) => file?.split("/").at(-2) === s.name,
      "Give the skill the name of its folder.",
    ),
  );
  const checkSkill = (file: string) =>
    m.safeParse(
      SkillFolder,
      markdown({ name: "frontmatter" }).read("---\nname: trail-notes\ndescription: Notes.\n---\n", {
        file,
      })[0]!,
    ).issues;
  expect(checkSkill("skills/trail-notes/SKILL.md")).toEqual([]);
  expect(checkSkill("skills/notes/SKILL.md")).toHaveLength(1);
});

test("Vue, React and Svelte renderers draw the same card and nested block components", async () => {
  const expectedHtml =
    '<article data-variant="outline"><h2><a href="/routes/marmot-ridge">Marmot Ridge</a></h2>' +
    "<dl><div><dt>Distance</dt><dd><strong>8</strong> km</dd></div><div><dt>Climb</dt><dd>320 m</dd></div></dl>" +
    '<p>Download <a href="/maps/marmot.pdf">the map</a> before you lose signal.</p></article>';
  const plain = (markup: string) =>
    markup
      .replaceAll(/<!--.*?-->/g, "")
      .replaceAll(/>\s+</g, "><")
      .trim();

  const { body, ...props } = await trail();
  expect(
    plain(
      await renderToString(
        createSSRApp(() => h(VueTrailCard, props, () => h(VueNodes, { of: body }))),
      ),
    ),
  ).toBe(expectedHtml);
  expect(
    plain(
      await renderToString(createSSRApp(() => h(VueTrailCard, { title: "Heron Lake", stats: [] }))),
    ),
  ).toBe('<article data-variant="plain"><h2>Heron Lake</h2><dl></dl></article>');

  const ReactCard = ({ variant, href, title, stats, children }: ReactProps<Trail>): ReactNode =>
    createElement(
      "article",
      { "data-variant": variant },
      createElement("h2", null, href ? createElement("a", { href }, title) : title),
      createElement(
        "dl",
        null,
        stats.map((s) =>
          createElement(
            "div",
            { key: s.label },
            createElement("dt", null, s.label),
            createElement("dd", null, createElement(ReactNodes, { of: s.value })),
          ),
        ),
      ),
      children,
    );
  expect(
    renderToStaticMarkup(createElement(ReactCard, props, createElement(ReactNodes, { of: body }))),
  ).toBe(expectedHtml);

  const children = createRawSnippet(() => ({
    render: () => '<p>Download <a href="/maps/marmot.pdf">the map</a> before you lose signal.</p>',
  }));
  expect(plain(renderSvelte(SvelteTrailCard, { props: { ...props, children } }).body)).toBe(
    expectedHtml,
  );

  const Page = m.block("page", { fragments: { title: m.heading(), body: m.richText() } });
  const pageOut = m.safeParse(
    Page,
    await one(
      '::page\n# Trails\n\nPick one.\n\n:::trail-card{variant="outline"}\n## Marmot Ridge\n\n- Distance: **8** km\n:::\n::',
    ),
  ).output;
  const Card = ({
    variant,
    children: kids,
  }: {
    variant?: string;
    children?: ReactNode;
  }): ReactNode => createElement("article", { "data-variant": variant }, kids);
  const content = "<h2>Marmot Ridge</h2><ul><li>Distance: <strong>8</strong> km</li></ul>";
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(
    renderToStaticMarkup(
      createElement(ReactNodes, { of: pageOut.body ?? [], components: { "trail-card": Card } }),
    ),
  ).toBe(`<p>Pick one.</p><article data-variant="outline">${content}</article>`);
  expect(renderToStaticMarkup(createElement(ReactNodes, { of: pageOut.body ?? [] }))).toBe(
    `<p>Pick one.</p>${content}`,
  );
  expect(error.mock.calls).toEqual([]);
  error.mockRestore();
});

test("Comark `from`, bindings, highlighted code, loose text, comark-ui, richText/array atoms, and generative UI", async () => {
  const Bars = m.block("bars", {
    props: { unit: m.optional(m.string()) },
    fragments: { title: m.heading(), rows: m.table({ trail: m.text(), km: m.number() }) },
  });
  const barsTree = await createMarkdownParser()(
    '::bars{unit="km"}\n## Longest trails\n\n| Trail | Km |\n| --- | --- |\n| Marmot Ridge | 8 |\n| Heron Lake | three |\n::',
  );
  const barsRes = m.safeParse(Bars, comark().from(barsTree.nodes[0] as ComarkElement));
  expect(barsRes.output).toEqual({
    unit: "km",
    title: "Longest trails",
    rows: [{ trail: "Marmot Ridge", km: 8 }],
  });
  expect(barsRes.issues.map((i) => i.message)).toEqual([
    'bars "Longest trails", rows row 2, km: "three" is not a number. Write a number such as 8.',
  ]);

  const Card = m.block("card", { props: { title: m.string(), count: m.optional(m.number()) } });
  const [bound, unbound] = await comark().read(
    '---\ntitle: Marmot Ridge\n---\n\n::card{:title="frontmatter.title" :count="stats.count"}\n::\n\n::card{:title="frontmatter.name"}\n::\n',
    { data: { stats: { count: 3 } } },
  );
  expect(bound?.props).toEqual({ title: "Marmot Ridge", count: 3 });
  expect(m.safeParse(Card, unbound!).issues).toMatchObject([
    { code: "prop-unbound", received: "frontmatter.name" },
  ]);
  expect(
    comark().from(["card", { ":title": "trail.name" }], { data: { trail: { name: "Heron Lake" } } })
      .props,
  ).toEqual({
    title: "Heron Lake",
  });

  const Snippet = m.block("snippet", { fragments: { code: m.code() } });
  const pre: ComarkElement = [
    "pre",
    { language: "ts", filename: "src/a.ts", highlights: [2], class: "shiki" },
    [
      "code",
      {},
      ["span", { class: "line" }, "const a = 1;\n"],
      ["span", { class: "line highlight" }, "export {};"],
    ],
  ];
  const snipOut = m.safeParse(Snippet, comark().from(["snippet", {}, pre])).output;
  expect(snipOut.code).toMatchObject({
    filename: "src/a.ts",
    highlights: [2],
    value: "const a = 1;\nexport {};",
  });
  expect(m.nodesOf(snipOut, "code")[0]).toBe(pre);

  const [looseNode] = (await createMarkdownParser()(":::annotation\nNote **b**\n:::")).nodes;
  expect(
    m.safeParse(
      m.block("annotation", { fragments: { note: m.richText() } }),
      comark().from(looseNode as ComarkElement),
    ).output.note,
  ).toEqual(["Note ", ["strong", {}, "b"]]);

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
  const [wrongLeg] = await comark().read(
    '::leg{href="javascript:alert(1)" climb="+320" guide="Ada" log="false"}\n## Col\n\n:::warning\nSnow.\n:::\n::',
    { data: { frontmatter: { guide: "Ada" } } },
  );
  const legTold = m.safeParse(Leg, wrongLeg!);
  expect(legTold.issues.map((i) => i.code)).toEqual([
    "prop-unsafe",
    "check",
    "prop-literal",
    "fragment-missing",
    "block-unknown",
  ]);
  expect(legTold.issues[3]?.rule).toBe("track");

  const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
  expect(
    m.safeParse(Note, await one('::note{tone="warn"}\nBring **two** litres.\n::')).output,
  ).toEqual({
    tone: "warn",
    body: [["p", {}, "Bring ", ["strong", {}, "two"], " litres."]],
  });
  const Banner = m.block("banner", { props: { title: m.richText() }, fragments: {} });
  const bannerSrc = '::banner{title="Open **all** winter"}\n::';
  expect(
    m.safeParse(Banner, (await comark().read(bannerSrc, { blocks: [Banner] }))[0]!).output,
  ).toEqual({
    title: ["Open ", ["strong", {}, "all"], " winter"],
  });
  const Post = m.block("post", {
    props: { tags: m.pipe(m.array(m.string()), m.minLength(1)) },
    fragments: {},
  });
  expect(m.safeParse(Post, await one(`::post{:tags='["hut", "pass"]'}\n::`)).output).toEqual({
    tags: ["hut", "pass"],
  });

  const Gallery = m.block("gallery", {
    fragments: {
      photos: m.list(m.image()),
      links: m.list(m.entry({ label: m.text(), to: m.link() })),
    },
  });
  expect(
    m.safeParse(
      Gallery,
      await one("::gallery\n- ![Dawn](/img/ridge.jpg)\n\n1. Map: [map](/m.pdf)\n::"),
    ).output,
  ).toEqual({
    photos: [{ src: "/img/ridge.jpg", alt: "Dawn" }],
    links: [{ label: "Map", to: { href: "/m.pdf", text: "map" } }],
  });

  const Step = m.block("step", {
    props: { checked: m.optional(m.boolean()) },
    fragments: { text: m.paragraph(m.text()), code: m.optional(m.code()) },
  });
  const Guide = m.block("guide", { fragments: { steps: m.list(Step) } });
  const stepsSrc =
    "::guide\n- [x] Create it.\n\n  ```ts\n  export default {};\n  ```\n- [ ] Pass it.\n::";
  const steps = [
    { checked: true, text: "Create it.", code: { lang: "ts", value: "export default {};" } },
    { checked: false, text: "Pass it." },
  ];
  expect(m.safeParse(Guide, await one(stepsSrc))).toMatchObject({
    success: true,
    output: { steps },
  });
  expect(m.write(Guide, { steps })).toBe(stepsSrc);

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
  const program =
    'root = TrailCard("Marmot Ridge", [{label: "Distance", value: "**8** km"}], [note])\nnote = Markdown("Bring water.")';
  const genMd = "::trail-card\n## Marmot Ridge\n\n- Distance: **8** km\n\nBring water.\n::";
  expect(Object.keys(toCatalog([TrailCard]))).toEqual(["TrailCard", "Markdown"]);
  expect(toLibrarySpec([TrailCard], { root: "trail-card" }).components.TrailCard?.signature).toBe(
    'TrailCard(title: string, stats: {label: string, value: string}[], body?: (TrailCard | Markdown)[], href?: string, variant?: "plain" | "outline")',
  );
  for (const [adapter, src] of [
    [jsonRender({ blocks: [TrailCard] }), spec],
    [openui({ blocks: [TrailCard] }), program],
  ] as const) {
    const [b] = adapter.read(src);
    const r = m.safeParse(TrailCard, b!);
    expect(r.issues).toEqual([]);
    expect(r.success && m.write(TrailCard, r.output)).toBe(genMd);
    expect(adapter.errors(src)).toEqual([]);
  }
});
