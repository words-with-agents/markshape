// Source to typed output, through a real adapter. The other core tests build nodes by hand; these
// prove that the core reads what the adapters produce.
import { readFileSync } from "node:fs";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { lineOf, typeOf } from "../src/nodes.ts";
import { markdown } from "../src/markdown.ts";
import { TrailCard, link, paragraph, strong, text } from "./fixtures/trail-card.ts";

type Trail = m.InferOutput<typeof TrailCard>;

const body = [
  "## Marmot Ridge",
  "",
  "Download [the map](/maps/marmot.pdf) before you lose signal.",
  "",
  "- Distance: **8** km",
  "- Climb: 320 m",
];
const fence = ['::trail-card{variant="outline" href="/routes/marmot-ridge"}', ...body, "::"];
const file = ["---", "variant: outline", "href: /routes/marmot-ridge", "---", ...body, ""];

const trail = {
  href: "/routes/marmot-ridge",
  variant: "outline",
  title: "Marmot Ridge",
  stats: [
    { label: "Distance", value: [strong("8"), text(" km")] },
    { label: "Climb", value: [text("320 m")] },
  ],
  body: [paragraph("Download ", link("the map", "/maps/marmot.pdf"), " before you lose signal.")],
};
const noColon =
  'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".';
const noColonParts = {
  label: "Marmot Ridge",
  where: "stats item 2",
  problem: '"Climb 320 m" has no colon.',
  fix: 'Write it as "Climb: 320 m".',
  received: "Climb 320 m",
};

function fixture(name: string): string {
  return readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
}

function html(value: string): m.Node {
  return [null, { $: { html: 1 } }, value];
}

/** The first block of a source; a test that has none fails on the name. */
function first(blocks: m.Block[]): m.Block {
  return blocks[0] ?? { name: "", props: {}, children: [] };
}

/** Start lines are where a node was, not what it says, so a comparison of content drops them. */
function unlined(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, inner: unknown) => {
      if (key !== "$" || typeof inner !== "object" || inner === null) return inner;
      const { start: _start, ...notes } = inner as Record<string, unknown>;
      return Object.keys(notes).length > 0 ? notes : undefined;
    }),
  );
}

test("reads the trail card of the launch post from a Comark fence", async () => {
  const blocks = await comark().read(fence.join("\n"));

  expect(m.safeParse(TrailCard, first(blocks))).toEqual({
    success: true,
    output: trail,
    issues: [],
    pending: [],
  });
});

test("names the stat without a colon in a Comark fence, and keeps the rest", async () => {
  const blocks = await comark().read(fence.join("\n").replace("Climb: 320 m", "Climb 320 m"));
  const result = m.safeParse(TrailCard, first(blocks));

  expect(result.issues).toEqual([
    {
      code: "entry-separator",
      message: noColon,
      path: ["stats", 1],
      block: "trail-card",
      ...noColonParts,
    },
  ]);
  expect(result.output).toEqual({ ...trail, stats: [trail.stats[0]] });
});

test("reads the same card from a plain Markdown file with front matter", () => {
  const adapter = markdown({ name: "trail-card" });
  const result = m.safeParse(TrailCard, first(adapter.read(file.join("\n"))));

  expect(result.success).toBe(true);
  expect(unlined(result.output)).toEqual(trail);
});

test("an issue in a plain Markdown file carries the file and the line", () => {
  const adapter = markdown({ name: "trail-card" });
  const source = file.join("\n").replace("Climb: 320 m", "Climb 320 m");
  const result = m.safeParse(
    TrailCard,
    first(adapter.read(source, { file: "trails/marmot-ridge.md" })),
  );

  expect(result.issues).toEqual([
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

test("reads each `##` section of a file with `sections`", () => {
  const Question = m.block("question", {
    fragments: {
      title: m.heading(m.text(), { depth: 2 }),
      answer: m.pipe(m.richText(), m.minLength(1)),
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
  const page = first(markdown({ name: "faq" }).read(fixture("faq.md"), { file: "faq.md" }));
  const result = m.safeParse(Faq, page);

  expect(result.issues).toEqual([]);
  expect(result.output.questions?.map((question) => question.title)).toEqual([
    "Do I need a map?",
    "How long is the ridge?",
  ]);
  expect(result.output.questions?.map((question) => question.answer?.map(typeOf))).toEqual([
    ["paragraph"],
    ["list", "heading", "paragraph"],
  ]);

  const empty = markdown({ name: "faq" }).read("# Questions\n\nNone.\n\n## Do I need a map?\n", {
    file: "faq.md",
  });
  expect(m.safeParse(Faq, first(empty)).issues).toMatchObject([
    { code: "too-short", path: ["questions", 0, "answer"], file: "faq.md", line: 5 },
  ]);
});

test("checks the front matter of a skill file and ignores its body", () => {
  const Skill = m.frontmatter({
    name: m.pipe(m.string(), m.regex(/^[a-z-]+$/, "Use lowercase words joined by hyphens.")),
    description: m.pipe(m.string(), m.maxWords(40)),
    tags: v.optional(v.array(v.string())),
    draft: m.optional(m.boolean(), false),
  });
  const adapter = markdown({ name: "frontmatter" });
  const source = fixture("skill.md");

  expect(m.safeParse(Skill, first(adapter.read(source)))).toEqual({
    success: true,
    output: {
      name: "trail-notes",
      description: "Use when writing a trail card.",
      tags: ["hiking", "maps"],
      draft: false,
    },
    issues: [],
    pending: [],
  });

  const broken = source
    .replace("name: trail-notes", "name: Trail Notes")
    .replace(/^description.*\n/m, "");
  const result = m.safeParse(Skill, first(adapter.read(broken, { file: "SKILL.md" })));
  expect(result.issues.map(({ code, path, file: where }) => ({ code, path, where }))).toEqual([
    { code: "regex", path: ["name"], where: "SKILL.md" },
    { code: "prop-missing", path: ["description"], where: "SKILL.md" },
  ]);
});

test("holds back what a model has not written yet", async () => {
  const adapter = comark();
  const typed = (length: number): string => fence.slice(0, length).join("\n");

  const early = first(await adapter.read(`${typed(1)}\n## Marmot Rid`, { partial: true }));
  expect(early.open).toBe(true);
  expect(m.safeParse(TrailCard, early, { partial: true })).toEqual({
    success: false,
    output: { href: "/routes/marmot-ridge", variant: "outline", title: "Marmot Rid", body: [] },
    issues: [],
    pending: ["stats"],
  });

  // The model is in the middle of the second stat, before its colon.
  const source = `${typed(6)}\n- Climb`;
  const late = first(await adapter.read(source, { partial: true }));
  const held = m.safeParse(TrailCard, late, { partial: true });
  expect(late.open).toBe(true);
  expect(held.issues).toEqual([]);
  expect(held.output).toEqual({ ...trail, stats: [trail.stats[0]] });

  const closed = first(await adapter.read(`${source}\n::`));
  expect(closed.open).toBeUndefined();
  expect(m.safeParse(TrailCard, closed).issues.map((issue) => issue.code)).toEqual([
    "entry-separator",
  ]);
});

test("what `write` gives reads back as the data, in both adapters", async () => {
  // SAFETY: `trail` is the output the tests above get for this schema; only its `body` lacks the brand.
  const data = trail as unknown as Trail;
  const expected = { success: true, output: trail, issues: [], pending: [] };

  const written = m.write(TrailCard, data);
  expect(written).toBe(m.write(TrailCard, data, { adapter: comark() }));
  expect(m.safeParse(TrailCard, first(await comark().read(written)))).toEqual(expected);

  const files = markdown({ name: "trail-card" });
  const page = m.write(TrailCard, data, { adapter: files });
  expect(
    page.startsWith("---\nhref: /routes/marmot-ridge\nvariant: outline\n---\n\n## Marmot"),
  ).toBe(true);
  expect(unlined(m.safeParse(TrailCard, first(files.read(page))))).toEqual(expected);
});

test("a prop that is not text survives a Comark round trip", async () => {
  const Guide = m.block("guide", {
    props: {
      days: m.number(),
      loop: m.boolean(),
      tags: v.array(v.string()),
      note: m.optional(m.string()),
    },
    fragments: {
      legs: m.table({ leg: m.richText(), km: m.number() }),
      steps: m.list(m.text(), { ordered: true }),
    },
  });
  const data: m.InferOutput<typeof Guide> = {
    days: 2,
    loop: false,
    tags: ["hut", "summit"],
    note: 'Say "hi"',
    legs: [{ leg: [text("Hut to "), strong("pass")], km: 4 }],
    steps: ["Walk to the hut", "Summit"],
  };
  const written = m.write(Guide, data);

  expect(written.split("\n").slice(0, 6)).toEqual([
    `::guide{:days="2" :loop="false" note='Say "hi"'}`,
    "---",
    "tags:",
    "  - hut",
    "  - summit",
    "---",
  ]);
  expect(m.safeParse(Guide, first(await comark().read(written)))).toEqual({
    success: true,
    output: data,
    issues: [],
    pending: [],
  });
});

test("an empty cell of an optional column reads as a column left out, in both adapters", async () => {
  const Gear = m.block("gear", {
    fragments: { gear: m.table({ item: m.text(), packed: m.optional(m.boolean()) }) },
  });
  const rows = ["| Item | Packed |", "| --- | --- |", "| Stove | |", "| Tent | true |"];
  const expected = {
    success: true,
    output: { gear: [{ item: "Stove" }, { item: "Tent", packed: true }] },
    issues: [],
    pending: [],
  };

  expect(
    unlined(m.safeParse(Gear, first(markdown({ name: "gear" }).read(rows.join("\n"))))),
  ).toEqual(expected);
  const fenced = m.safeParse(
    Gear,
    first(await comark().read(["::gear", ...rows, "::"].join("\n"))),
  );
  expect(fenced).toEqual(expected);
  // `write` leaves the cell of a missing key empty, so the row reads back as it was.
  expect(
    m.safeParse(Gear, first(await comark().read(m.write(Gear, { gear: [{ item: "Stove" }] }))))
      .output,
  ).toEqual({ gear: [{ item: "Stove" }] });
});

test("the label of an inline component is read as a paragraph, and written back as a fence", async () => {
  const Badge = m.block("badge", {
    props: { color: m.optional(m.string()) },
    fragments: { label: m.pipe(m.paragraph(m.text()), m.maxLength(12)) },
  });
  const source = 'The `sync` prop :badge[New]{color="green"} keeps every group on one tab.';
  const badge = (await comark().read(source)).find((block) => block.name === "badge")!;

  expect(m.safeParse(Badge, badge)).toMatchObject({
    success: true,
    output: { color: "green", label: "New" },
  });
  expect(m.write(Badge, { color: "green", label: "New" }, { adapter: comark() })).toBe(
    '::badge{color="green"}\nNew\n::',
  );
});

test("a tag inside a heading or a cell stays in its inline value", () => {
  const Legs = m.block("legs", {
    fragments: {
      title: m.heading(m.richText()),
      legs: m.table({ leg: m.richText(), km: m.number() }),
    },
  });
  const source = [
    "## Marmot<sup>2</sup>",
    "",
    "| leg | km |",
    "| --- | --- |",
    "| Hut<br>pass | 4 |",
  ];
  const result = m.safeParse(Legs, first(markdown({ name: "legs" }).read(source.join("\n"))));

  expect(unlined(result)).toEqual({
    success: true,
    output: {
      title: [text("Marmot"), html("<sup>"), text("2"), html("</sup>")],
      legs: [{ leg: [text("Hut"), html("<br>"), text("pass")], km: 4 }],
    },
    issues: [],
    pending: [],
  });
});

test("a file fills two fragments of one kind in order, and a missing one says the schema's sentence", () => {
  const Guide = m.block("guide", {
    props: {
      days: m.pipe(
        m.number(),
        m.check((_, { raw }) => raw === undefined, "Write days as a number."),
      ),
    },
    fragments: {
      title: m.heading(m.text(), { depth: 1 }),
      before: m.heading(m.text(), { depth: 2 }),
      after: m.heading(m.text(), { depth: 2 }),
      track: m.pipe(m.code(), m.missing("Add the GPX track in a code block.", { id: "no-track" })),
      body: m.richText({ blocks: [] }),
    },
  });
  const page =
    "---\ndays: 2\n---\n# Marmot Ridge\n\n## Pack\n\nTwo litres.\n\n## Walk\n\nStart early.\n";
  const result = m.safeParse(
    Guide,
    first(markdown({ name: "guide" }).read(page, { file: "ridge.md" })),
  );

  // YAML gives `days` as a number, so its check has no text to read.
  expect(result.output).toMatchObject({
    days: 2,
    title: "Marmot Ridge",
    before: "Pack",
    after: "Walk",
  });
  expect(result.output.body).toHaveLength(2);
  expect(result.issues.map(({ code, rule, message }) => [code, rule, message])).toEqual([
    [
      "fragment-missing",
      "no-track",
      'guide "Marmot Ridge", track: the code block is missing. Add the GPX track in a code block.',
    ],
  ]);
});

test("what an item holds after its paragraph is an issue in both adapters, and never lost in silence", async () => {
  const Steps = m.block("steps", { fragments: { steps: m.list(m.text(), { ordered: true }) } });
  const source = [
    "1. Fill the bottles",
    "",
    "   ```sh",
    "   fill --all",
    "   ```",
    "2. Fold the map",
    "   - the paper one",
    "3. Pack food",
    "",
    "   Enough for two days.",
  ];
  const expected = {
    success: false,
    output: { steps: ["Fill the bottles", "Fold the map", "Pack food"] },
    issues: [
      { code: "content-unexpected", path: ["steps", 0], where: "steps item 1" },
      { code: "content-unexpected", path: ["steps", 1], node: { type: "list" } },
      {
        code: "content-unexpected",
        path: ["steps", 2],
        message:
          'steps, steps item 3: the paragraph "Enough for two days." is inside the item, which takes one paragraph. Move it out of the list.',
      },
    ],
  };

  const plain = m.safeParse(Steps, first(markdown({ name: "steps" }).read(source.join("\n"))));
  const fenced = m.safeParse(
    Steps,
    first(await comark().read(["::steps", ...source, "::"].join("\n"))),
  );

  expect(plain).toMatchObject(expected);
  expect(plain.issues.map((issue) => issue.line)).toEqual([3, 7, 10]);
  expect(fenced).toMatchObject(expected);
});

test("a file name anywhere in the info string, and a tag in a heading, read the same in both adapters", async () => {
  const Sample = m.block("sample", {
    fragments: { title: m.heading(), first: m.code(), second: m.code(), third: m.code() },
  });
  const source = [
    "## Pack <small>light</small> for<br>the <kbd>Ridge</kbd>",
    "",
    "```ts {2} [src/a.ts]",
    "```",
    "",
    '```ts title="src/b.ts"',
    "```",
    "",
    '```js [[1, 4, "pack"], [2, 3, "walk"], [3, 1, "rest"]]',
    "```",
  ];
  const expected = {
    success: true,
    output: {
      title: "Pack light for the Ridge",
      first: { filename: "src/a.ts", highlights: [2] },
      second: { filename: "src/b.ts" },
      third: { lang: "js" },
    },
  };

  const plain = m.safeParse(Sample, first(markdown({ name: "sample" }).read(source.join("\n"))));
  const fenced = m.safeParse(
    Sample,
    first(await comark().read(["::sample", ...source, "::"].join("\n"))),
  );

  expect(plain).toMatchObject(expected);
  expect(plain.output.third).not.toHaveProperty("filename");
  expect(fenced).toMatchObject(expected);
  expect(fenced.output.third).not.toHaveProperty("filename");
});

test("an issue inside a validator's prop is placed under the prop, in both adapters", async () => {
  const Page = m.block("page", {
    props: {
      links: v.array(v.object({ to: v.string("Write the path as text"), label: v.string() })),
      tags: m.optional(m.string()),
    },
  });
  const expected = [
    {
      code: "prop-invalid",
      path: ["links", 1, "to"],
      message: "page, links item 2, to: 7 is not valid: Write the path as text.",
      received: 7,
    },
    {
      code: "prop-invalid",
      path: ["tags"],
      message: "page, tags: it is a list, not text. Write one line of text.",
    },
  ];
  const file = [
    "---",
    "links:",
    "  - { to: /huts, label: Huts }",
    "  - { to: 7, label: Passes }",
    "tags: [hut, pass]",
    "---",
    "",
  ];
  const links = '[{"to":"/huts","label":"Huts"},{"to":7,"label":"Passes"}]';
  const fence = [`::page{:links='${links}' :tags='["hut","pass"]'}`, "::"];

  const plain = m.safeParse(Page, first(markdown({ name: "page" }).read(file.join("\n"))));
  const fenced = m.safeParse(Page, first(await comark().read(fence.join("\n"))));

  expect(plain.issues).toMatchObject(expected);
  expect(fenced.issues).toMatchObject(expected);

  const absent = m.safeParse(Page, {
    name: "page",
    props: { links: [{ label: "Huts" }] },
    children: [],
  });
  expect(absent.issues).toMatchObject([{ path: ["links", 0, "to"], where: "links item 1, to" }]);
  expect(absent.issues[0]?.problem).not.toContain("[object Object]");
});

test("a block with no fragments gives its Markdown as the body, in both adapters", async () => {
  const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
  const Divider = m.block("divider", { fragments: {} });
  const content = ["Bring **two** litres.", "", "- One", "- Two"];
  const expected: m.InferInput<typeof Note> = {
    tone: "warn",
    body: [
      paragraph("Bring ", strong("two"), " litres."),
      ["ul", {}, ...["One", "Two"].map((item): m.Node => ["li", {}, paragraph(item)])],
    ],
  };

  const plain = markdown({ name: "note" });
  const fenced = m.safeParse(
    Note,
    first(await comark().read(['::note{tone="warn"}', ...content, "::"].join("\n"))),
  );
  const filed = m.safeParse(
    Note,
    first(plain.read(["---", "tone: warn", "---", "", ...content, ""].join("\n"))),
  );
  expect(fenced).toEqual({ success: true, output: expected, issues: [], pending: [] });
  expect(unlined(filed)).toEqual({ success: true, output: expected, issues: [], pending: [] });

  // Written from the output, it reads back as the same data.
  const fence = m.write(Note, expected);
  expect(fence).toBe(['::note{tone="warn"}', ...content, "::"].join("\n"));
  expect(m.safeParse(Note, first(await comark().read(fence))).output).toEqual(expected);
  const written = m.write(Note, expected, { adapter: plain });
  expect(unlined(m.safeParse(Note, first(plain.read(written))).output)).toEqual(expected);

  const closed = m.safeParse(Divider, first(await comark().read("::divider\nBring water.\n::")));
  expect(closed.issues.map(({ code, message }) => [code, message])).toEqual([
    ["content-unexpected", 'divider: the paragraph "Bring water." fits no fragment. Remove it.'],
  ]);
});

test("a loose block reads the props it names and leaves the others, in both adapters", async () => {
  const Post = m.block("post", { loose: true, props: { title: m.string() } });
  const Strict = m.block("post", { props: { title: m.string() } });
  const fence = '::post{title="Marmot Ridge" layout="wide" :order="3"}\nBring water.\n::';
  const file = "---\ntitle: Marmot Ridge\nlayout: wide\norder: 3\n---\n\nBring water.\n";
  const expected = { title: "Marmot Ridge", body: [paragraph("Bring water.")] };

  for (const block of [
    first(await comark().read(fence)),
    first(markdown({ name: "post" }).read(file)),
  ]) {
    expect(unlined(m.safeParse(Post, block))).toEqual({
      success: true,
      output: expected,
      issues: [],
      pending: [],
    });
    expect(m.safeParse(Strict, block).issues.map(({ code, path }) => [code, path])).toEqual([
      ["prop-unknown", ["layout"]],
      ["prop-unknown", ["order"]],
    ]);
  }
});

test("a rich text prop is parsed by an adapter that has the schema, and written back, in both adapters", async () => {
  const Card = m.block("card", { props: { title: m.richText() }, fragments: {} });
  const fence = '::card{title="Marmot **Ridge** at [dawn](/dawn)"}\n::';
  const file = "---\ntitle: Marmot **Ridge** at [dawn](/dawn)\n---\n";
  const title = [text("Marmot "), strong("Ridge"), text(" at "), link("dawn", "/dawn")];
  const plain = markdown({ name: "card" });

  for (const [read, source, adapter] of [
    [
      (source: string, blocks?: m.BlockSchema[]) => comark().read(source, { blocks }),
      fence,
      comark(),
    ],
    [(source: string, blocks?: m.BlockSchema[]) => plain.read(source, { blocks }), file, plain],
  ] as const) {
    // The core has no parser: the string an adapter leaves is one text node.
    expect(m.safeParse(Card, first(await read(source))).output).toEqual({
      title: [text("Marmot **Ridge** at [dawn](/dawn)")],
    });
    const result = m.safeParse(Card, first(await read(source, [Card])));
    expect(result).toEqual({ success: true, output: { title }, issues: [], pending: [] });

    const written = m.write(Card, { title }, { adapter });
    expect(written.trim()).toBe(source.trim());
    expect(m.safeParse(Card, first(await read(written, [Card]))).output).toEqual({ title });
  }
});

test("a fragment keeps its side of the heading, and a link its paragraph, in both adapters", async () => {
  const Intro = m.block("intro", {
    fragments: {
      eyebrow: m.optional(m.paragraph(m.text())),
      title: m.heading(),
      description: m.optional(m.paragraph(m.text())),
      action: m.optional(m.link()),
    },
  });
  const plain = markdown({ name: "intro" });
  const action = { href: "/routes/marmot-ridge", text: "See the route" };

  for (const [content, output] of [
    [
      ["## Gear list", "", "Pack light.", "", "[See the route](/routes/marmot-ridge)"],
      { title: "Gear list", description: "Pack light.", action },
    ],
    // The link's paragraph is not the eyebrow's or the description's, which are declared before it.
    [["## Gear list", "", "[See the route](/routes/marmot-ridge)"], { title: "Gear list", action }],
  ] as const) {
    const fenced = first(await comark().read(["::intro", ...content, "::"].join("\n")));
    for (const [block, adapter] of [
      [fenced, comark()],
      [first(plain.read(content.join("\n"))), plain],
    ] as const) {
      expect(unlined(m.safeParse(Intro, block))).toEqual({
        success: true,
        output,
        issues: [],
        pending: [],
      });
      const written = await adapter.read(m.write(Intro, output, { adapter }));
      expect(unlined(m.safeParse(Intro, first(written)).output)).toEqual(output);
    }
  }
});

test("a list in a prop reads from a JSON attribute, the YAML props and front matter, and is written back", async () => {
  const Post = m.block("post", {
    props: {
      tags: m.pipe(m.array(m.string()), m.minLength(1)),
      days: m.array(m.pipe(m.number(), m.integer())),
      levels: m.optional(m.array(m.picklist(["easy", "hard"]))),
    },
    fragments: {},
  });
  const data: m.InferOutput<typeof Post> = {
    tags: ["hut", "pass"],
    days: [1, 2],
    levels: ["easy"],
  };
  const expected = { success: true, output: data, issues: [], pending: [] };
  const attribute = `::post{:tags='["hut","pass"]' :days='[1,2]' :levels='["easy"]'}\n::`;
  const yaml = ["---", "tags:", "  - hut", "  - pass", "days: [1, 2]", "levels: [easy]", "---"];
  const files = markdown({ name: "post" });

  expect(m.safeParse(Post, first(await comark().read(attribute)))).toEqual(expected);
  expect(
    m.safeParse(Post, first(await comark().read(["::post", ...yaml, "::"].join("\n")))),
  ).toEqual(expected);
  expect(m.safeParse(Post, first(files.read([...yaml, ""].join("\n"))))).toEqual(expected);

  const written = m.write(Post, data);
  expect(written).toBe(
    [
      "::post",
      "---",
      "tags:",
      "  - hut",
      "  - pass",
      "days:",
      "  - 1",
      "  - 2",
      "levels:",
      "  - easy",
      "---",
      "::",
    ].join("\n"),
  );
  expect(m.safeParse(Post, first(await comark().read(written)))).toEqual(expected);
  expect(m.safeParse(Post, first(files.read(m.write(Post, data, { adapter: files }))))).toEqual(
    expected,
  );
  // A list with no item is left out, and reads back as one.
  const bare = m.write(Post, { tags: ["hut"], days: [] });
  expect(bare).not.toContain("days");
  expect(m.safeParse(Post, first(await comark().read(bare))).output).toEqual({
    tags: ["hut"],
    days: [],
  });

  const wrong = [`::post{tags="hut" :days='[1,2.5]'}`, "::"].join("\n");
  const bad = ["---", "tags: hut", "days: [1, 2.5]", "---", ""].join("\n");
  const issues = [
    {
      code: "prop-invalid",
      path: ["tags"],
      message:
        'post, tags: "hut" is not a list. Write a list: :tags=\'["a", "b"]\' on a fence, or a YAML list under tags.',
    },
    {
      code: "not-integer",
      path: ["days", 1],
      message: "post, days item 2: 2.5 is not a whole number. Write it without a fraction.",
    },
  ];
  expect(m.safeParse(Post, first(await comark().read(wrong))).issues).toMatchObject(issues);
  expect(m.safeParse(Post, first(files.read(bad))).issues).toMatchObject(issues);
});

test("a link or an image fills a list item, a table cell and an entry's piece in both adapters", async () => {
  const Gallery = m.block("gallery", {
    fragments: {
      title: m.heading(),
      photos: m.pipe(m.list(m.image()), m.minLength(1)),
      links: m.list(m.entry({ label: m.text(), to: m.link() })),
      huts: m.table({ hut: m.text(), photo: m.optional(m.image()), page: m.link() }),
    },
  });
  const body = [
    "## Marmot Ridge",
    "",
    "- ![The ridge at dawn](/img/ridge.jpg)",
    '- ![The hut](/img/hut.jpg "In June")',
    "",
    "1. Map: [the map](/maps/marmot.pdf)",
    "2. Track: [the GPX file](/maps/marmot.gpx)",
    "",
    "| Hut | Photo | Page |",
    "| --- | --- | --- |",
    "| Marmot | ![The hut](/img/hut.jpg) | [Marmot hut](/huts/marmot) |",
    "| Pass |  | [Pass hut](/huts/pass) |",
  ];
  const data: m.InferOutput<typeof Gallery> = {
    title: "Marmot Ridge",
    photos: [
      { src: "/img/ridge.jpg", alt: "The ridge at dawn" },
      { src: "/img/hut.jpg", alt: "The hut", title: "In June" },
    ],
    links: [
      { label: "Map", to: { href: "/maps/marmot.pdf", text: "the map" } },
      { label: "Track", to: { href: "/maps/marmot.gpx", text: "the GPX file" } },
    ],
    huts: [
      {
        hut: "Marmot",
        photo: { src: "/img/hut.jpg", alt: "The hut" },
        page: { href: "/huts/marmot", text: "Marmot hut" },
      },
      { hut: "Pass", page: { href: "/huts/pass", text: "Pass hut" } },
    ],
  };
  const expected = { success: true, output: data, issues: [], pending: [] };
  const files = markdown({ name: "gallery" });
  const fenced = async (source: string) => m.safeParse(Gallery, first(await comark().read(source)));
  const filed = (source: string) => unlined(m.safeParse(Gallery, first(files.read(source))));

  expect(await fenced(["::gallery", ...body, "::"].join("\n"))).toEqual(expected);
  expect(filed([...body, ""].join("\n"))).toEqual(expected);
  expect(await fenced(m.write(Gallery, data))).toEqual(expected);
  expect(filed(m.write(Gallery, data, { adapter: files }))).toEqual(expected);

  const wrong = body.map((line) =>
    line.startsWith("- ![The hut]") ? "- The hut, ![in June](/img/hut.jpg)" : line,
  );
  const issue = {
    code: "fragment-invalid",
    path: ["photos", 1],
    message:
      'gallery "Marmot Ridge", photos item 2: "The hut, in June" is not one image. Write one image and nothing else, as in ![The ridge](/ridge.jpg).',
  };
  expect((await fenced(["::gallery", ...wrong, "::"].join("\n"))).issues).toMatchObject([issue]);
  expect(m.safeParse(Gallery, first(files.read(wrong.join("\n")))).issues).toMatchObject([
    { ...issue, line: 4 },
  ]);
});

test("array of a fragment reads a code group and a row of links in both adapters", async () => {
  const Install = m.block("install", {
    fragments: {
      title: m.heading(),
      files: m.pipe(m.array(m.code()), m.minLength(2)),
      actions: m.array(m.link()),
    },
  });
  const pnpm = ["```sh [pnpm]", "pnpm add markshape", "```"];
  const npm = ["```sh [npm]", "npm install markshape", "```"];
  const links = ["[Read the guide](/guide)", "", "[See the source](/source)"];
  const body = ["## Install", "", ...pnpm, "", ...npm, "", ...links];
  const data: m.InferOutput<typeof Install> = {
    title: "Install",
    files: [
      { lang: "sh", meta: "[pnpm]", filename: "pnpm", value: "pnpm add markshape" },
      { lang: "sh", meta: "[npm]", filename: "npm", value: "npm install markshape" },
    ],
    actions: [
      { href: "/guide", text: "Read the guide" },
      { href: "/source", text: "See the source" },
    ],
  };
  const expected = { success: true, output: data, issues: [], pending: [] };
  const files = markdown({ name: "install" });
  const fenced = async (source: string) => m.safeParse(Install, first(await comark().read(source)));
  const filed = (source: string) => unlined(m.safeParse(Install, first(files.read(source))));

  expect(await fenced(["::install", ...body, "::"].join("\n"))).toEqual(expected);
  expect(filed([...body, ""].join("\n"))).toEqual(expected);
  expect(await fenced(m.write(Install, data))).toEqual(expected);
  expect(filed(m.write(Install, data, { adapter: files }))).toEqual(expected);

  const one = ["## Install", "", ...pnpm];
  const issue = {
    code: "too-short",
    path: ["files"],
    message: 'install "Install", files: it has 1 item and needs at least 2. Add 1 more.',
  };
  const short = await fenced(["::install", ...one, "::"].join("\n"));
  expect(short.output).toEqual({ title: "Install", actions: [] });
  expect(short.issues).toMatchObject([issue]);
  expect(m.safeParse(Install, first(files.read(one.join("\n")))).issues).toMatchObject([issue]);
});

const Step = m.block("step", {
  fragments: {
    text: m.paragraph(m.text()),
    code: m.optional(m.code({ lang: "ts" })),
    notes: m.optional(m.list(m.text())),
  },
});
const Guide = m.block("guide", { fragments: { steps: m.list(Step, { ordered: true }) } });
const Task = m.block("task", {
  props: { checked: m.boolean() },
  fragments: { text: m.paragraph(m.text()) },
});
const Checklist = m.block("checklist", { fragments: { tasks: m.list(Task) } });

test("a list of a block schema reads each item as that block, and is written back, in both adapters", async () => {
  const source = [
    "1. Create the config file.",
    "",
    "   ```ts",
    "   export default {};",
    "   ```",
    "",
    "2. Pass its path to the plugin.",
    "   - In dev",
    "   - In build",
  ];
  const steps = [
    { text: "Create the config file.", code: { lang: "ts", value: "export default {};" } },
    { text: "Pass its path to the plugin.", notes: ["In dev", "In build"] },
  ];
  const expected = { success: true, output: { steps }, issues: [], pending: [] };
  const files = markdown({ name: "guide" });

  expect(m.safeParse(Guide, first(files.read(source.join("\n"))))).toEqual(expected);
  expect(
    m.safeParse(Guide, first(await comark().read(["::guide", ...source, "::"].join("\n")))),
  ).toEqual(expected);

  const written = m.write(Guide, { steps });
  expect(written).toBe(["::guide", ...source.toSpliced(5, 1), "::"].join("\n"));
  expect(m.safeParse(Guide, first(await comark().read(written)))).toEqual(expected);
  expect(
    m.safeParse(Guide, first(files.read(m.write(Guide, { steps }, { adapter: files })))),
  ).toEqual(expected);
});

test("a task list item gives whether it is ticked as `checked`, in both adapters", async () => {
  const source = ["- [x] Tag the release", "- [ ] Publish the package"];
  const tasks = [
    { checked: true, text: "Tag the release" },
    { checked: false, text: "Publish the package" },
  ];
  const expected = { success: true, output: { tasks }, issues: [], pending: [] };
  const files = markdown({ name: "checklist" });

  expect(m.safeParse(Checklist, first(files.read(source.join("\n"))))).toEqual(expected);
  expect(
    m.safeParse(Checklist, first(await comark().read(["::checklist", ...source, "::"].join("\n")))),
  ).toEqual(expected);

  const written = m.write(Checklist, { tasks });
  expect(written).toBe(["::checklist", ...source, "::"].join("\n"));
  expect(m.safeParse(Checklist, first(await comark().read(written)))).toEqual(expected);
});

test("an issue inside an item is placed under the item's index, in both adapters", async () => {
  const source = [
    "1. Create the config file.",
    "",
    "   ```sh",
    "   touch config.ts",
    "   ```",
    "",
    "2. > Pass its path.",
    "3. Run the build.",
  ];
  const expected = {
    success: false,
    output: {
      steps: [{ text: "Create the config file." }, {}, { text: "Run the build." }],
    },
    issues: [
      {
        code: "content-unexpected",
        path: ["steps", 0],
        message: "guide, steps item 1: the code block fits no fragment. Remove it.",
      },
      {
        code: "fragment-missing",
        path: ["steps", 1, "text"],
        message: "guide, steps item 2, text: the paragraph is missing. Add a paragraph.",
      },
      { code: "content-unexpected", path: ["steps", 1], node: { type: "quote" } },
    ],
  };

  const read = m.safeParse(Guide, first(markdown({ name: "guide" }).read(source.join("\n"))));
  expect(read).toMatchObject(expected);
  expect(read.issues.map((issue) => issue.line)).toEqual([3, 7, 7]);
  expect(
    m.safeParse(Guide, first(await comark().read(["::guide", ...source, "::"].join("\n")))),
  ).toMatchObject(expected);

  const plain = m.safeParse(
    Checklist,
    first(markdown({ name: "checklist" }).read("- Tag the release")),
  );
  expect(plain.issues).toMatchObject([
    {
      code: "prop-missing",
      path: ["tasks", 0, "checked"],
      message:
        "checklist, tasks item 1, checked: the item has no task box. Start it with [ ] or [x].",
    },
  ]);
});

test("a list of a block schema refuses a prop an item cannot hold", () => {
  const Named = m.block("named", { props: { title: m.string() }, fragments: {} });

  expect(() => m.list(Named)).toThrow(
    new TypeError(
      'named has a prop named "title", and a list item holds no prop but `checked`, its task box. Make it a fragment.',
    ),
  );
});

const Changes = m.block("changes", {
  fragments: {
    type: m.heading(m.picklist(["Added", "Fixed"]), { depth: 3 }),
    items: m.pipe(m.list(m.text()), m.minLength(1)),
  },
});
const Version = m.block("version", {
  sections: ["groups"],
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    notes: m.optional(m.paragraph(m.text())),
    groups: m.array(Changes),
  },
});
const Changelog = m.block("changelog", {
  sections: ["versions"],
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    intro: m.paragraph(m.text()),
    versions: m.pipe(m.array(Version), m.minLength(1)),
  },
});
const changelog = [
  "# Changelog",
  "",
  "Every change to the trails.",
  "",
  "## 1.1.0",
  "",
  "A quiet release.",
  "",
  "### Added",
  "",
  "- A night route.",
  "",
  "### Fixed",
  "",
  "- The map link.",
  "- The climb of Marmot Ridge.",
  "",
  "## 1.0.0",
  "",
  "### Added",
  "",
  "- Three routes.",
  "",
];
const changes: m.InferInput<typeof Changelog> = {
  title: "Changelog",
  intro: "Every change to the trails.",
  versions: [
    {
      title: "1.1.0",
      notes: "A quiet release.",
      groups: [
        { type: "Added", items: ["A night route."] },
        { type: "Fixed", items: ["The map link.", "The climb of Marmot Ridge."] },
      ],
    },
    { title: "1.0.0", groups: [{ type: "Added", items: ["Three routes."] }] },
  ],
};

test("sections: a heading of the declared depth starts a block, at every level, in both adapters", async () => {
  const plain = markdown({ name: "changelog" });
  const file = m.safeParse(Changelog, first(plain.read(changelog.join("\n"))));

  expect(file).toMatchObject({ success: true, output: changes });
  expect(m.nodesOf(file.output, "versions").map((node) => [typeOf(node), lineOf(node)])).toEqual([
    ["heading", 5],
    ["paragraph", 7],
    ["heading", 9],
    ["list", 11],
    ["heading", 13],
    ["list", 15],
    ["heading", 18],
    ["heading", 20],
    ["list", 22],
  ]);
  expect(
    m.safeParse(
      Changelog,
      first(await comark().read(["::changelog", ...changelog, "::"].join("\n"))),
    ),
  ).toMatchObject({ success: true, output: changes });

  // Written with no fence around a section, so it reads back as the same data.
  expect(m.write(Changelog, changes, { adapter: plain })).toBe(changelog.join("\n"));
  expect(m.write(Changelog, changes)).toBe(
    ["::changelog", ...changelog.slice(0, -1), "::"].join("\n"),
  );
});

test("sections: an issue inside one is told from the parent, with the line of its node", () => {
  const source = changelog
    .join("\n")
    .replace("### Fixed", "### Fixes")
    .replace("- Three routes.", "");
  const read = m.safeParse(Changelog, first(markdown({ name: "changelog" }).read(source)));

  expect(read.issues.map(({ path, message, line }) => [path, message, line])).toEqual([
    [
      ["versions", 0, "groups", 1, "type"],
      'changelog "Changelog", version 1, changes 2, type: "Fixes" is not an option. Did you mean "Fixed"?',
      13,
    ],
    [
      ["versions", 1, "groups", 0, "items"],
      'changelog "Changelog", version 2, changes 1, items: the list is missing. Add a list after the heading.',
      20,
    ],
  ]);
  expect(read.output.versions?.[0]?.groups).toHaveLength(2);
});

test("sections: one section is found by its heading wherever it is, and the others stay rich text", () => {
  const Outcome = m.block("outcome", {
    fragments: {
      title: m.heading(m.picklist(["Decision"]), { depth: 2 }),
      choice: m.paragraph(m.text()),
      more: m.richText(),
    },
  });
  const Record = m.block("record", {
    sections: ["outcome"],
    fragments: { title: m.heading(m.text(), { depth: 1 }), outcome: Outcome, body: m.richText() },
  });
  const source = [
    "# Queue",
    "",
    "## Context",
    "",
    "Jobs are lost.",
    "",
    "## Decision",
    "",
    "SQLite.",
    "",
    "### Consequences",
    "",
    "One file.",
    "",
    "## Links",
    "",
    "None.",
    "",
  ];
  const plain = markdown({ name: "record" });
  const read = m.safeParse(Record, first(plain.read(source.join("\n"))));

  expect(read.issues).toEqual([]);
  expect(read.output.outcome).toMatchObject({ title: "Decision", choice: "SQLite." });
  expect(read.output.outcome?.more).toHaveLength(2);
  expect(read.output.body?.map(typeOf)).toEqual(["heading", "paragraph", "heading", "paragraph"]);
  // The section is written after the rest, since it runs to the next heading of its depth.
  const written = m.write(Record, read.output as m.InferInput<typeof Record>, { adapter: plain });
  expect(written.split("\n").filter((line) => line.startsWith("#"))).toEqual([
    "# Queue",
    "## Context",
    "## Links",
    "## Decision",
    "### Consequences",
  ]);
  // The sections moved, so their lines did.
  expect(unlined(m.safeParse(Record, first(plain.read(written))).output)).toEqual(
    unlined(read.output),
  );

  const none = m.safeParse(Record, first(plain.read("# Queue\n\n## Context\n\nJobs are lost.\n")));
  expect(none.issues.map(({ code, path, message }) => [code, path, message])).toEqual([
    [
      "fragment-missing",
      ["outcome"],
      'record "Queue", outcome: the outcome section is missing. Add its level 2 heading, written with ##.',
    ],
  ]);
});

test("sections: a schema that names no depth, or a key that is no block, throws when it is built", () => {
  const Loose = m.block("step", { fragments: { title: m.heading(), body: m.richText() } });

  expect(() =>
    m.block("steps", { sections: ["steps"], fragments: { steps: m.array(Loose) } }),
  ).toThrow(/step is a section of steps, so its first heading needs a depth/);
  expect(() => m.block("steps", { sections: ["steps"], fragments: { steps: m.list() } })).toThrow(
    /lists "steps" in sections, which takes the names of fragments that are a block schema/,
  );
  expect(() =>
    m.block("steps", { sections: ["steps"], fragments: { steps: undefined as never } }),
  ).toThrow(
    /lists "steps" in sections, which takes the names of fragments that are a block schema/,
  );
  expect(() => m.block("hero", { slots: ["title"], fragments: { body: m.richText() } })).toThrow(
    /lists "title" in slots/,
  );
});

const Button = m.block("u-button", {
  props: { to: m.string() },
  fragments: { label: m.paragraph(m.text()) },
});
const Hero = m.block("page-hero", {
  slots: ["title", "description", "links"],
  fragments: {
    eyebrow: m.optional(m.paragraph(m.text())),
    title: m.paragraph(m.text()),
    description: m.richText(),
    links: m.array(Button),
  },
});
const hero = [
  "::page-hero",
  "New",
  "",
  "#title",
  "Write docs in Markdown.",
  "",
  "#description",
  "Ship **fast**.",
  "",
  "Stay small.",
  "",
  "#links",
  ':::u-button{to="/start"}',
  "Get started",
  ":::",
  "",
  ':::u-button{to="/why"}',
  "Why",
  ":::",
  "::",
];

test("slots: a fragment the shape lists in `slots` reads its `#key`, in any order, and is written back as one", async () => {
  const read = m.safeParse(Hero, first(await comark().read(hero.join("\n"))));

  expect(read).toMatchObject({
    success: true,
    output: {
      eyebrow: "New",
      title: "Write docs in Markdown.",
      links: [
        { to: "/start", label: "Get started" },
        { to: "/why", label: "Why" },
      ],
    },
  });
  expect(read.output.description).toHaveLength(2);
  expect(m.nodesOf(read.output, "title").map(typeOf)).toEqual(["paragraph"]);
  expect(m.write(Hero, read.output as m.InferInput<typeof Hero>)).toBe(hero.join("\n"));

  const moved = [hero[0], hero[1], "", ...hero.slice(11, 19), "", ...hero.slice(3, 10), "::"].join(
    "\n",
  );
  expect(m.safeParse(Hero, first(await comark().read(moved))).output).toEqual(read.output);
});

test("slots: content a slot does not take and an undeclared slot are issues", async () => {
  const source = [
    "::page-hero",
    "#title",
    "Write docs.",
    "",
    "Twice.",
    "",
    "#descripton",
    "Ship.",
    "::",
  ];
  const read = m.safeParse(Hero, first(await comark().read(source.join("\n"))));

  expect(read.issues.map(({ code, path, message }) => [code, path, message])).toEqual([
    ["content-unexpected", [], "page-hero: the template block fits no fragment. Remove it."],
    [
      "content-unexpected",
      ["title"],
      'page-hero, title: the paragraph "Twice." is more than #title takes. Remove it.',
    ],
  ]);
});
