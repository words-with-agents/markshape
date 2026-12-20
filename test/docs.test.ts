// The trail card and issue examples, run against the built package. A page quotes the
// output asserted here, so a change that breaks a test changes a page.
import * as m from "markshape";
import { comark } from "markshape/comark";
import { markdown } from "markshape/markdown";
import { Nodes as ReactNodes, type Props as ReactProps } from "markshape/react";
import { Nodes as VueNodes } from "markshape/vue";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRawSnippet } from "svelte";
import { render as renderSvelte } from "svelte/server";
import { expect, test } from "vite-plus/test";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import SvelteTrailCard from "./fixtures/DocsTrailCard.svelte";
import VueTrailCard from "./fixtures/DocsTrailCard.vue";
import { TrailCard } from "./fixtures/trail-card.ts";
type Trail = m.InferOutput<typeof TrailCard>;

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
  expect(output.stats[0]?.value).toEqual([["strong", {}, "8"], " km"]);
  expect(output.body.map((node) => (typeof node === "string" ? node : node[0]))).toEqual(["p"]);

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
    intro: ["Short intro."],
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
