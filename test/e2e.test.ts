// Source to typed output through both real adapters.
import { readFileSync } from "node:fs";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import { lineOf, typeOf } from "../src/nodes.ts";
import { TrailCard, link, paragraph, strong, text } from "./fixtures/trail-card.ts";

type Trail = m.InferOutput<typeof TrailCard>;

const bodyLines =
  "## Marmot Ridge\n\nDownload [the map](/maps/marmot.pdf) before you lose signal.\n\n- Distance: **8** km\n- Climb: 320 m";
const fence = `::trail-card{variant="outline" href="/routes/marmot-ridge"}\n${bodyLines}\n::`;
const file = `---\nvariant: outline\nhref: /routes/marmot-ridge\n---\n${bodyLines}\n`;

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
const noColonIssue = {
  code: "entry-separator",
  message:
    'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".',
  path: ["stats", 1],
  block: "trail-card",
  label: "Marmot Ridge",
  where: "stats item 2",
  problem: '"Climb 320 m" has no colon.',
  fix: 'Write it as "Climb: 320 m".',
  received: "Climb 320 m",
};

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const html = (value: string): m.Node => [null, { $: { html: 1 } }, value];
const first = (blocks: m.Block[]): m.Block => blocks[0] ?? { name: "", props: {}, children: [] };
const ok = (output: unknown) => ({ success: true, output, issues: [], pending: [] });

function unlined(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, inner: unknown) => {
      if (key !== "$" || typeof inner !== "object" || inner === null) return inner;
      const { start: _, ...notes } = inner as Record<string, unknown>;
      return Object.keys(notes).length > 0 ? notes : undefined;
    }),
  );
}

async function roundTrip<S extends m.BlockSchema>(
  schema: S,
  fenceSrc: string,
  fileSrc: string,
  expected: m.InferInput<S>,
) {
  const plain = markdown({ name: schema.name });
  expect(m.safeParse(schema, first(await comark().read(fenceSrc)))).toEqual(ok(expected));
  expect(unlined(m.safeParse(schema, first(plain.read(fileSrc))))).toEqual(ok(expected));
  const writtenFence = m.write(schema, expected);
  expect(m.safeParse(schema, first(await comark().read(writtenFence)))).toEqual(ok(expected));
  const writtenFile = m.write(schema, expected, { adapter: plain });
  expect(unlined(m.safeParse(schema, first(plain.read(writtenFile))))).toEqual(ok(expected));
  return { writtenFence, writtenFile };
}

test("trail card: fence, file, line-numbered issue, partial streaming, and `write` round-trip", async () => {
  const plain = markdown({ name: "trail-card" });
  const { writtenFence, writtenFile } = await roundTrip(
    TrailCard,
    fence,
    file,
    trail as unknown as Trail,
  );
  expect(writtenFence).toBe(m.write(TrailCard, trail as unknown as Trail, { adapter: comark() }));
  expect(
    writtenFile.startsWith("---\nhref: /routes/marmot-ridge\nvariant: outline\n---\n\n## Marmot"),
  ).toBe(true);

  const badFence = m.safeParse(
    TrailCard,
    first(await comark().read(fence.replace("Climb: 320 m", "Climb 320 m"))),
  );
  expect(badFence.issues).toEqual([noColonIssue]);
  expect(badFence.output).toEqual({ ...trail, stats: [trail.stats[0]] });

  const badFile = m.safeParse(
    TrailCard,
    first(
      plain.read(file.replace("Climb: 320 m", "Climb 320 m"), { file: "trails/marmot-ridge.md" }),
    ),
  );
  expect(badFile.issues).toEqual([{ ...noColonIssue, file: "trails/marmot-ridge.md", line: 10 }]);

  const openLine = '::trail-card{variant="outline" href="/routes/marmot-ridge"}';
  const early = first(await comark().read(`${openLine}\n## Marmot Rid`, { partial: true }));
  expect(early.open).toBe(true);
  expect(m.safeParse(TrailCard, early, { partial: true })).toEqual({
    success: false,
    output: { href: "/routes/marmot-ridge", variant: "outline", title: "Marmot Rid", body: [] },
    issues: [],
    pending: ["stats"],
  });
  const mid = `${openLine}\n${bodyLines.replace("- Climb: 320 m", "- Climb")}`;
  const late = first(await comark().read(mid, { partial: true }));
  expect(late.open).toBe(true);
  expect(m.safeParse(TrailCard, late, { partial: true })).toMatchObject({
    issues: [],
    output: { ...trail, stats: [trail.stats[0]] },
  });
  const closed = first(await comark().read(`${mid}\n::`));
  expect(closed.open).toBeUndefined();
  expect(m.safeParse(TrailCard, closed).issues.map((i) => i.code)).toEqual(["entry-separator"]);
});

test("sections (`faq.md`) and front matter (`skill.md`) via Markdown adapter", () => {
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
  const faqPlain = markdown({ name: "faq" });
  const faqRes = m.safeParse(Faq, first(faqPlain.read(fixture("faq.md"), { file: "faq.md" })));
  expect(faqRes.issues).toEqual([]);
  expect(faqRes.output.questions?.map((q) => [q.title, q.answer?.map(typeOf)])).toEqual([
    ["Do I need a map?", ["paragraph"]],
    ["How long is the ridge?", ["list", "heading", "paragraph"]],
  ]);
  expect(
    m.safeParse(
      Faq,
      first(faqPlain.read("# Questions\n\nNone.\n\n## Do I need a map?\n", { file: "faq.md" })),
    ).issues,
  ).toMatchObject([
    { code: "too-short", path: ["questions", 0, "answer"], file: "faq.md", line: 5 },
  ]);

  const Skill = m.frontmatter({
    name: m.pipe(m.string(), m.regex(/^[a-z-]+$/, "Use lowercase words joined by hyphens.")),
    description: m.pipe(m.string(), m.maxWords(40)),
    tags: v.optional(v.array(v.string())),
    draft: m.optional(m.boolean(), false),
  });
  const fm = markdown({ name: "frontmatter" });
  const src = fixture("skill.md");
  expect(m.safeParse(Skill, first(fm.read(src)))).toEqual(
    ok({
      name: "trail-notes",
      description: "Use when writing a trail card.",
      tags: ["hiking", "maps"],
      draft: false,
    }),
  );
  const broken = src
    .replace("name: trail-notes", "name: Trail Notes")
    .replace(/^description.*\n/m, "");
  expect(
    m
      .safeParse(Skill, first(fm.read(broken, { file: "SKILL.md" })))
      .issues.map(({ code, path, file: where }) => ({ code, path, where })),
  ).toEqual([
    { code: "regex", path: ["name"], where: "SKILL.md" },
    { code: "prop-missing", path: ["description"], where: "SKILL.md" },
  ]);
});

test("non-text props, empty optional table cells, inline component labels, HTML tags, `raw`, and `missing` rule", async () => {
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
  const guideData: m.InferOutput<typeof Guide> = {
    days: 2,
    loop: false,
    tags: ["hut", "summit"],
    note: 'Say "hi"',
    legs: [{ leg: [text("Hut to "), strong("pass")], km: 4 }],
    steps: ["Walk to the hut", "Summit"],
  };
  const writtenGuide = m.write(Guide, guideData);
  expect(writtenGuide.split("\n").slice(0, 6)).toEqual([
    `::guide{:days="2" :loop="false" note='Say "hi"'}`,
    "---",
    "tags:",
    "  - hut",
    "  - summit",
    "---",
  ]);
  expect(m.safeParse(Guide, first(await comark().read(writtenGuide)))).toEqual(ok(guideData));

  const Gear = m.block("gear", {
    fragments: { gear: m.table({ item: m.text(), packed: m.optional(m.boolean()) }) },
  });
  const tableSrc = "| Item | Packed |\n| --- | --- |\n| Stove | |\n| Tent | true |";
  await roundTrip(Gear, `::gear\n${tableSrc}\n::`, tableSrc, {
    gear: [{ item: "Stove" }, { item: "Tent", packed: true }],
  });

  const Badge = m.block("badge", {
    props: { color: m.optional(m.string()) },
    fragments: { label: m.pipe(m.paragraph(m.text()), m.maxLength(12)) },
  });
  const badge = (
    await comark().read('The `sync` prop :badge[New]{color="green"} keeps every group on one tab.')
  ).find((b) => b.name === "badge")!;
  expect(m.safeParse(Badge, badge)).toMatchObject({
    success: true,
    output: { color: "green", label: "New" },
  });
  expect(m.write(Badge, { color: "green", label: "New" }, { adapter: comark() })).toBe(
    '::badge{color="green"}\nNew\n::',
  );

  const Legs = m.block("legs", {
    fragments: {
      title: m.heading(m.richText()),
      legs: m.table({ leg: m.richText(), km: m.number() }),
    },
  });
  expect(
    unlined(
      m.safeParse(
        Legs,
        first(
          markdown({ name: "legs" }).read(
            "## Marmot<sup>2</sup>\n\n| leg | km |\n| --- | --- |\n| Hut<br>pass | 4 |",
          ),
        ),
      ),
    ),
  ).toEqual(
    ok({
      title: [text("Marmot"), html("<sup>"), text("2"), html("</sup>")],
      legs: [{ leg: [text("Hut"), html("<br>"), text("pass")], km: 4 }],
    }),
  );

  const Track = m.block("guide", {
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
  const trackRes = m.safeParse(
    Track,
    first(
      markdown({ name: "guide" }).read(
        "---\ndays: 2\n---\n# Marmot Ridge\n\n## Pack\n\nTwo litres.\n\n## Walk\n\nStart early.\n",
        { file: "ridge.md" },
      ),
    ),
  );
  expect(trackRes.output).toMatchObject({
    days: 2,
    title: "Marmot Ridge",
    before: "Pack",
    after: "Walk",
  });
  expect(trackRes.output.body).toHaveLength(2);
  expect(trackRes.issues.map(({ code, rule, message }) => [code, rule, message])).toEqual([
    [
      "fragment-missing",
      "no-track",
      'guide "Marmot Ridge", track: the code block is missing. Add the GPX track in a code block.',
    ],
  ]);
});

test("item extra content, code info strings, and nested validator paths in both adapters", async () => {
  const Steps = m.block("steps", { fragments: { steps: m.list(m.text(), { ordered: true }) } });
  const stepsSrc =
    "1. Fill the bottles\n\n   ```sh\n   fill --all\n   ```\n2. Fold the map\n   - the paper one\n3. Pack food\n\n   Enough for two days.";
  const stepsExpected = {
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
  const plainSteps = m.safeParse(Steps, first(markdown({ name: "steps" }).read(stepsSrc)));
  expect(plainSteps).toMatchObject(stepsExpected);
  expect(plainSteps.issues.map((i) => i.line)).toEqual([3, 7, 10]);
  expect(m.safeParse(Steps, first(await comark().read(`::steps\n${stepsSrc}\n::`)))).toMatchObject(
    stepsExpected,
  );

  const Sample = m.block("sample", {
    fragments: { title: m.heading(), first: m.code(), second: m.code(), third: m.code() },
  });
  const sampleSrc =
    '## Pack <small>light</small> for<br>the <kbd>Ridge</kbd>\n\n```ts {2} [src/a.ts]\n```\n\n```ts title="src/b.ts"\n```\n\n```js [[1, 4, "pack"], [2, 3, "walk"], [3, 1, "rest"]]\n```';
  for (const res of [
    m.safeParse(Sample, first(markdown({ name: "sample" }).read(sampleSrc))),
    m.safeParse(Sample, first(await comark().read(`::sample\n${sampleSrc}\n::`))),
  ]) {
    expect(res).toMatchObject({
      success: true,
      output: {
        title: "Pack light for the Ridge",
        first: { filename: "src/a.ts", highlights: [2] },
        second: { filename: "src/b.ts" },
        third: { lang: "js" },
      },
    });
    expect(res.output.third).not.toHaveProperty("filename");
  }

  const Page = m.block("page", {
    props: {
      links: v.array(v.object({ to: v.string("Write the path as text"), label: v.string() })),
      tags: m.optional(m.string()),
    },
  });
  const validatorIssues = [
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
  expect(
    m.safeParse(
      Page,
      first(
        markdown({ name: "page" }).read(
          "---\nlinks:\n  - { to: /huts, label: Huts }\n  - { to: 7, label: Passes }\ntags: [hut, pass]\n---\n",
        ),
      ),
    ).issues,
  ).toMatchObject(validatorIssues);
  expect(
    m.safeParse(
      Page,
      first(
        await comark().read(
          `::page{:links='[{"to":"/huts","label":"Huts"},{"to":7,"label":"Passes"}]' :tags='["hut","pass"]'}\n::`,
        ),
      ),
    ).issues,
  ).toMatchObject(validatorIssues);
  const absent = m.safeParse(Page, {
    name: "page",
    props: { links: [{ label: "Huts" }] },
    children: [],
  });
  expect(absent.issues).toMatchObject([{ path: ["links", 0, "to"], where: "links item 1, to" }]);
  expect(absent.issues[0]?.problem).not.toContain("[object Object]");
});

test("default body, loose props, richText props, and side-of-heading claiming in both adapters", async () => {
  const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
  const content = "Bring **two** litres.\n\n- One\n- Two";
  await roundTrip(
    Note,
    `::note{tone="warn"}\n${content}\n::`,
    `---\ntone: warn\n---\n\n${content}\n`,
    {
      tone: "warn",
      body: [
        paragraph("Bring ", strong("two"), " litres."),
        ["ul", {}, ["li", {}, paragraph("One")], ["li", {}, paragraph("Two")]],
      ],
    },
  );
  expect(
    m.safeParse(
      m.block("divider", { fragments: {} }),
      first(await comark().read("::divider\nBring water.\n::")),
    ).issues[0]?.code,
  ).toBe("content-unexpected");

  const Post = m.block("post", { loose: true, props: { title: m.string() } });
  const Strict = m.block("post", { props: { title: m.string() } });
  for (const b of [
    first(
      await comark().read(
        '::post{title="Marmot Ridge" layout="wide" :order="3"}\nBring water.\n::',
      ),
    ),
    first(
      markdown({ name: "post" }).read(
        "---\ntitle: Marmot Ridge\nlayout: wide\norder: 3\n---\n\nBring water.\n",
      ),
    ),
  ]) {
    expect(unlined(m.safeParse(Post, b))).toEqual(
      ok({ title: "Marmot Ridge", body: [paragraph("Bring water.")] }),
    );
    expect(m.safeParse(Strict, b).issues.map(({ code, path }) => [code, path])).toEqual([
      ["prop-unknown", ["layout"]],
      ["prop-unknown", ["order"]],
    ]);
  }

  const Card = m.block("card", { props: { title: m.richText() }, fragments: {} });
  const titleNodes = [text("Marmot "), strong("Ridge"), text(" at "), link("dawn", "/dawn")];
  const plainCard = markdown({ name: "card" });
  for (const [read, source, adapter] of [
    [
      (s: string, blocks?: m.BlockSchema[]) => comark().read(s, { blocks }),
      '::card{title="Marmot **Ridge** at [dawn](/dawn)"}\n::',
      comark(),
    ],
    [
      (s: string, blocks?: m.BlockSchema[]) => plainCard.read(s, { blocks }),
      "---\ntitle: Marmot **Ridge** at [dawn](/dawn)\n---\n",
      plainCard,
    ],
  ] as const) {
    expect(m.safeParse(Card, first(await read(source))).output).toEqual({
      title: [text("Marmot **Ridge** at [dawn](/dawn)")],
    });
    expect(m.safeParse(Card, first(await read(source, [Card])))).toEqual(ok({ title: titleNodes }));
    const w = m.write(Card, { title: titleNodes }, { adapter });
    expect(w.trim()).toBe(source.trim());
    expect(m.safeParse(Card, first(await read(w, [Card]))).output).toEqual({ title: titleNodes });
  }

  const Intro = m.block("intro", {
    fragments: {
      eyebrow: m.optional(m.paragraph(m.text())),
      title: m.heading(),
      description: m.optional(m.paragraph(m.text())),
      action: m.optional(m.link()),
    },
  });
  const action = { href: "/routes/marmot-ridge", text: "See the route" };
  await roundTrip(
    Intro,
    "::intro\n## Gear list\n\nPack light.\n\n[See the route](/routes/marmot-ridge)\n::",
    "## Gear list\n\nPack light.\n\n[See the route](/routes/marmot-ridge)",
    { title: "Gear list", description: "Pack light.", action },
  );
  await roundTrip(
    Intro,
    "::intro\n## Gear list\n\n[See the route](/routes/marmot-ridge)\n::",
    "## Gear list\n\n[See the route](/routes/marmot-ridge)",
    { title: "Gear list", action },
  );
});

test("array props, link/image parts, and array fragments in both adapters", async () => {
  const Post = m.block("post", {
    props: {
      tags: m.pipe(m.array(m.string()), m.minLength(1)),
      days: m.array(m.pipe(m.number(), m.integer())),
      levels: m.optional(m.array(m.picklist(["easy", "hard"]))),
    },
    fragments: {},
  });
  const postData: m.InferOutput<typeof Post> = {
    tags: ["hut", "pass"],
    days: [1, 2],
    levels: ["easy"],
  };
  const yamlProps = "---\ntags:\n  - hut\n  - pass\ndays: [1, 2]\nlevels: [easy]\n---";
  await roundTrip(Post, `::post\n${yamlProps}\n::`, `${yamlProps}\n`, postData);
  expect(
    m.safeParse(
      Post,
      first(
        await comark().read(`::post{:tags='["hut","pass"]' :days='[1,2]' :levels='["easy"]'}\n::`),
      ),
    ),
  ).toEqual(ok(postData));
  const bare = m.write(Post, { tags: ["hut"], days: [] });
  expect(bare).not.toContain("days");
  expect(m.safeParse(Post, first(await comark().read(bare))).output).toEqual({
    tags: ["hut"],
    days: [],
  });
  const postIssues = [
    { code: "prop-invalid", path: ["tags"] },
    { code: "not-integer", path: ["days", 1] },
  ];
  expect(
    m.safeParse(Post, first(await comark().read(`::post{tags="hut" :days='[1,2.5]'}\n::`))).issues,
  ).toMatchObject(postIssues);
  expect(
    m.safeParse(
      Post,
      first(markdown({ name: "post" }).read("---\ntags: hut\ndays: [1, 2.5]\n---\n")),
    ).issues,
  ).toMatchObject(postIssues);

  const Gallery = m.block("gallery", {
    fragments: {
      title: m.heading(),
      photos: m.pipe(m.list(m.image()), m.minLength(1)),
      links: m.list(m.entry({ label: m.text(), to: m.link() })),
      huts: m.table({ hut: m.text(), photo: m.optional(m.image()), page: m.link() }),
    },
  });
  const galleryBody =
    '## Marmot Ridge\n\n- ![The ridge at dawn](/img/ridge.jpg)\n- ![The hut](/img/hut.jpg "In June")\n\n1. Map: [the map](/maps/marmot.pdf)\n2. Track: [the GPX file](/maps/marmot.gpx)\n\n| Hut | Photo | Page |\n| --- | --- | --- |\n| Marmot | ![The hut](/img/hut.jpg) | [Marmot hut](/huts/marmot) |\n| Pass |  | [Pass hut](/huts/pass) |';
  await roundTrip(Gallery, `::gallery\n${galleryBody}\n::`, `${galleryBody}\n`, {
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
  });
  const wrongGallery = galleryBody.replace(
    '- ![The hut](/img/hut.jpg "In June")',
    "- The hut, ![in June](/img/hut.jpg)",
  );
  expect(
    m.safeParse(Gallery, first(markdown({ name: "gallery" }).read(wrongGallery))).issues,
  ).toMatchObject([{ code: "fragment-invalid", path: ["photos", 1], line: 4 }]);

  const Install = m.block("install", {
    fragments: {
      title: m.heading(),
      files: m.pipe(m.array(m.code()), m.minLength(2)),
      actions: m.array(m.link()),
    },
  });
  const pnpm = "```sh [pnpm]\npnpm add markshape\n```";
  const installBody = `## Install\n\n${pnpm}\n\n\`\`\`sh [npm]\nnpm install markshape\n\`\`\`\n\n[Read the guide](/guide)\n\n[See the source](/source)`;
  await roundTrip(Install, `::install\n${installBody}\n::`, `${installBody}\n`, {
    title: "Install",
    files: [
      { lang: "sh", meta: "[pnpm]", filename: "pnpm", value: "pnpm add markshape" },
      { lang: "sh", meta: "[npm]", filename: "npm", value: "npm install markshape" },
    ],
    actions: [
      { href: "/guide", text: "Read the guide" },
      { href: "/source", text: "See the source" },
    ],
  });
  const short = m.safeParse(
    Install,
    first(await comark().read(`::install\n## Install\n\n${pnpm}\n::`)),
  );
  expect(short.output).toEqual({ title: "Install", actions: [] });
  expect(short.issues).toMatchObject([{ code: "too-short", path: ["files"] }]);
});

test("list of a block schema: items, task boxes, issues with lines, and prop rejection", async () => {
  const Step = m.block("step", {
    fragments: {
      text: m.paragraph(m.text()),
      code: m.optional(m.code({ lang: "ts" })),
      notes: m.optional(m.list(m.text())),
    },
  });
  const Guide = m.block("guide", { fragments: { steps: m.list(Step, { ordered: true }) } });
  const guideSrc =
    "1. Create the config file.\n\n   ```ts\n   export default {};\n   ```\n\n2. Pass its path to the plugin.\n   - In dev\n   - In build";
  await roundTrip(Guide, `::guide\n${guideSrc}\n::`, guideSrc, {
    steps: [
      { text: "Create the config file.", code: { lang: "ts", value: "export default {};" } },
      { text: "Pass its path to the plugin.", notes: ["In dev", "In build"] },
    ],
  });

  const Task = m.block("task", {
    props: { checked: m.boolean() },
    fragments: { text: m.paragraph(m.text()) },
  });
  const Checklist = m.block("checklist", { fragments: { tasks: m.list(Task) } });
  const taskSrc = "- [x] Tag the release\n- [ ] Publish the package";
  await roundTrip(Checklist, `::checklist\n${taskSrc}\n::`, taskSrc, {
    tasks: [
      { checked: true, text: "Tag the release" },
      { checked: false, text: "Publish the package" },
    ],
  });

  const badSrc =
    "1. Create the config file.\n\n   ```sh\n   touch config.ts\n   ```\n\n2. > Pass its path.\n3. Run the build.";
  const readBad = m.safeParse(Guide, first(markdown({ name: "guide" }).read(badSrc)));
  expect(readBad.issues.map(({ code, path, line }) => [code, path, line])).toEqual([
    ["content-unexpected", ["steps", 0], 3],
    ["fragment-missing", ["steps", 1, "text"], 7],
    ["content-unexpected", ["steps", 1], 7],
  ]);
  expect(readBad.output.steps).toEqual([
    { text: "Create the config file." },
    {},
    { text: "Run the build." },
  ]);
  expect(
    m.safeParse(Checklist, first(markdown({ name: "checklist" }).read("- Tag the release"))).issues,
  ).toMatchObject([{ code: "prop-missing", path: ["tasks", 0, "checked"] }]);
  expect(() => m.list(m.block("named", { props: { title: m.string() }, fragments: {} }))).toThrow(
    TypeError,
  );
});

test("sections and slots: nested headings, single section, `#key` slots, and invalid declarations", async () => {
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
  const changelog =
    "# Changelog\n\nEvery change to the trails.\n\n## 1.1.0\n\nA quiet release.\n\n### Added\n\n- A night route.\n\n### Fixed\n\n- The map link.\n- The climb of Marmot Ridge.\n\n## 1.0.0\n\n### Added\n\n- Three routes.\n";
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
  const plain = markdown({ name: "changelog" });
  const parsed = m.safeParse(Changelog, first(plain.read(changelog)));
  expect(parsed).toMatchObject({ success: true, output: changes });
  expect(m.nodesOf(parsed.output, "versions").map((n) => [typeOf(n), lineOf(n)])).toEqual([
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
    m.safeParse(Changelog, first(await comark().read(`::changelog\n${changelog}\n::`))),
  ).toMatchObject({
    success: true,
    output: changes,
  });
  expect(m.write(Changelog, changes, { adapter: plain })).toBe(changelog);
  expect(m.write(Changelog, changes)).toBe(`::changelog\n${changelog.slice(0, -1)}\n::`);

  const badRead = m.safeParse(
    Changelog,
    first(plain.read(changelog.replace("### Fixed", "### Fixes").replace("- Three routes.", ""))),
  );
  expect(badRead.issues.map(({ path, line }) => [path, line])).toEqual([
    [["versions", 0, "groups", 1, "type"], 13],
    [["versions", 1, "groups", 0, "items"], 20],
  ]);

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
  const recPlain = markdown({ name: "record" });
  const recRead = m.safeParse(
    Record,
    first(
      recPlain.read(
        "# Queue\n\n## Context\n\nJobs are lost.\n\n## Decision\n\nSQLite.\n\n### Consequences\n\nOne file.\n\n## Links\n\nNone.\n",
      ),
    ),
  );
  expect(recRead.issues).toEqual([]);
  expect(recRead.output.outcome).toMatchObject({ title: "Decision", choice: "SQLite." });
  const writtenRec = m.write(Record, recRead.output as m.InferInput<typeof Record>, {
    adapter: recPlain,
  });
  expect(unlined(m.safeParse(Record, first(recPlain.read(writtenRec))).output)).toEqual(
    unlined(recRead.output),
  );
  expect(
    m.safeParse(Record, first(recPlain.read("# Queue\n\n## Context\n\nJobs are lost.\n"))).issues,
  ).toMatchObject([{ code: "fragment-missing", path: ["outcome"] }]);

  const Loose = m.block("step", { fragments: { title: m.heading(), body: m.richText() } });
  expect(() =>
    m.block("steps", { sections: ["steps"], fragments: { steps: m.array(Loose) } }),
  ).toThrow(/first heading needs a depth/);
  expect(() => m.block("steps", { sections: ["steps"], fragments: { steps: m.list() } })).toThrow(
    /lists "steps" in sections/,
  );
  expect(() =>
    m.block("steps", { sections: ["steps"], fragments: { steps: undefined as never } }),
  ).toThrow(
    /lists "steps" in sections, which takes the names of fragments that are a block schema/,
  );
  expect(() => m.block("hero", { slots: ["title"], fragments: { body: m.richText() } })).toThrow(
    /lists "title" in slots/,
  );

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
  const titleSlot =
    "#title\nWrite docs in Markdown.\n\n#description\nShip **fast**.\n\nStay small.";
  const linksSlot =
    '#links\n:::u-button{to="/start"}\nGet started\n:::\n\n:::u-button{to="/why"}\nWhy\n:::';
  const hero = `::page-hero\nNew\n\n${titleSlot}\n\n${linksSlot}\n::`;
  const heroRead = m.safeParse(Hero, first(await comark().read(hero)));
  expect(heroRead).toMatchObject({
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
  expect(m.write(Hero, heroRead.output as m.InferInput<typeof Hero>)).toBe(hero);
  expect(
    m.safeParse(
      Hero,
      first(await comark().read(`::page-hero\nNew\n\n${linksSlot}\n\n${titleSlot}\n::`)),
    ).output,
  ).toEqual(heroRead.output);
  expect(
    m
      .safeParse(
        Hero,
        first(
          await comark().read(
            "::page-hero\n#title\nWrite docs.\n\nTwice.\n\n#descripton\nShip.\n::",
          ),
        ),
      )
      .issues.map(({ code, path }) => [code, path]),
  ).toEqual([
    ["content-unexpected", []],
    ["content-unexpected", ["title"]],
  ]);
});
