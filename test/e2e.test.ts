// End-to-end tests through the real Comark and Markdown adapters.
import { readFileSync } from "node:fs";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import { lineOf, typeOf } from "../src/nodes.ts";
import { TrailCard, link, paragraph, strong, text } from "./fixtures/trail-card.ts";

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
  variant: "outline" as const,
  title: "Marmot Ridge",
  stats: [
    { label: "Distance", value: [strong("8"), text(" km")] },
    { label: "Climb", value: [text("320 m")] },
  ],
  body: [paragraph("Download ", link("the map", "/maps/marmot.pdf"), " before you lose signal.")],
};

const fixture = (name: string): string =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const unlined = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (key, inner: unknown) => {
      if (key !== "$" || typeof inner !== "object" || inner === null) return inner;
      const { start: _, ...notes } = inner as Record<string, unknown>;
      return Object.keys(notes).length > 0 ? notes : undefined;
    }),
  );

test("reads and round-trips trail card across Comark and Markdown adapters", async () => {
  const [fenced] = await comark().read(fence.join("\n"));
  expect(m.safeParse(TrailCard, fenced!)).toEqual({
    success: true,
    output: trail,
    issues: [],
    pending: [],
  });

  const md = markdown({ name: "trail-card" });
  const [plain] = md.read(file.join("\n"), { file: "trails/marmot-ridge.md" });
  expect(unlined(m.safeParse(TrailCard, plain!).output)).toEqual(trail);

  const broken = file.join("\n").replace("Climb: 320 m", "Climb 320 m");
  expect(
    m.safeParse(TrailCard, md.read(broken, { file: "trails/marmot-ridge.md" })[0]!).issues,
  ).toMatchObject([
    { code: "entry-separator", path: ["stats", 1], file: "trails/marmot-ridge.md", line: 10 },
  ]);

  const writtenFence = m.write(TrailCard, trail);
  expect(m.safeParse(TrailCard, (await comark().read(writtenFence))[0]!).output).toEqual(trail);
  const writtenFile = m.write(TrailCard, trail, { adapter: md });
  expect(unlined(m.safeParse(TrailCard, md.read(writtenFile)[0]!).output)).toEqual(trail);
});

test("reads sections, frontmatter, and streaming partial fences", async () => {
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
  const [faq] = markdown({ name: "faq" }).read(fixture("faq.md"), { file: "faq.md" });
  const faqRes = m.safeParse(Faq, faq!);
  expect(faqRes.issues).toEqual([]);
  expect(faqRes.output.questions?.map((q) => q.title)).toEqual([
    "Do I need a map?",
    "How long is the ridge?",
  ]);
  expect(faqRes.output.questions?.[1]?.answer?.map(typeOf)).toEqual([
    "list",
    "heading",
    "paragraph",
  ]);
  expect(lineOf(m.nodesOf(faqRes.output, "questions")[0]!)).toBe(5);

  const Skill = m.frontmatter({
    name: m.pipe(m.string(), m.regex(/^[a-z-]+$/, "Use lowercase words.")),
    description: m.pipe(m.string(), m.maxWords(40)),
    tags: v.optional(v.array(v.string())),
    draft: m.optional(m.boolean(), false),
  });
  expect(
    m.safeParse(Skill, markdown({ name: "frontmatter" }).read(fixture("skill.md"))[0]!).success,
  ).toBe(true);

  const [partial] = await comark().read(`${fence.slice(0, 6).join("\n")}\n- Climb`, {
    partial: true,
  });
  expect(partial?.open).toBe(true);
  expect(m.safeParse(TrailCard, partial!, { partial: true }).issues).toEqual([]);
});

test("reads slots, inline component labels, richText props, and array props in both adapters", async () => {
  const Hero = m.block("hero", {
    slots: ["actions"],
    props: { lead: m.richText(), tags: m.array(m.string()) },
    fragments: { title: m.heading(m.text(), { depth: 1 }), actions: m.array(m.link()) },
  });
  const src = [
    '::hero{lead="Use **bold**."}',
    "---",
    "tags:",
    "  - one",
    "  - two",
    "---",
    "# Plan",
    "",
    "#actions",
    "[Start](/start)",
    "::",
  ].join("\n");
  const [hero] = await comark().read(src, { blocks: [Hero] });
  const parsed = m.safeParse(Hero, hero!);
  expect(parsed).toMatchObject({
    success: true,
    output: {
      lead: [text("Use "), strong("bold"), text(".")],
      tags: ["one", "two"],
      title: "Plan",
      actions: [{ href: "/start", text: "Start" }],
    },
  });
  expect(m.write(Hero, parsed.output as m.InferInput<typeof Hero>)).toBe(src);

  const Badge = m.block("badge", {
    props: { color: m.optional(m.string()) },
    fragments: { label: m.paragraph(m.text()) },
  });
  const badge = (await comark().read('See :badge[New]{color="green"} here.')).find(
    (b) => b.name === "badge",
  )!;
  expect(m.safeParse(Badge, badge).output).toEqual({ color: "green", label: "New" });
});

test("reads list items as blocks with task boxes and reports extra content in scalar lists", async () => {
  const Task = m.block("task", {
    props: { checked: m.boolean() },
    fragments: { text: m.paragraph(m.text()), code: m.optional(m.code()) },
  });
  const Checklist = m.block("checklist", { fragments: { tasks: m.list(Task) } });
  const src = "::checklist\n- [x] Build\n\n  ```sh\n  pnpm build\n  ```\n- [ ] Ship\n::";
  const [block] = await comark().read(src);
  const parsed = m.safeParse(Checklist, block!);
  expect(parsed).toMatchObject({
    success: true,
    output: {
      tasks: [
        { checked: true, text: "Build", code: { lang: "sh", value: "pnpm build" } },
        { checked: false, text: "Ship" },
      ],
    },
  });
  const [noBox] = await comark().read("::checklist\n- Missing box\n::");
  expect(m.safeParse(Checklist, noBox!).issues[0]).toMatchObject({
    code: "prop-missing",
    message:
      "checklist, tasks item 1, checked: the item has no task box. Start it with [ ] or [x].",
  });

  const Steps = m.block("steps", { fragments: { steps: m.list(m.text(), { ordered: true }) } });
  const extra = "1. Fill\n\n   ```sh\n   go\n   ```\n";
  expect(m.safeParse(Steps, markdown({ name: "steps" }).read(extra)[0]!).issues[0]).toMatchObject({
    code: "content-unexpected",
    path: ["steps", 0],
  });
});

test("keeps side order for repeated fragments and preserves validator error paths", async () => {
  const Section = m.block("section", {
    fragments: {
      eyebrow: m.optional(m.paragraph(m.text())),
      title: m.heading(m.text()),
      description: m.optional(m.paragraph(m.text())),
    },
  });
  const [sec] = await comark().read("::section\n## Heading\n\nUnder heading.\n::");
  expect(m.safeParse(Section, sec!).output).toEqual({
    title: "Heading",
    description: "Under heading.",
  });

  const Page = m.frontmatter({
    links: v.array(v.object({ label: v.string(), to: v.string() })),
  });
  const [page] = markdown({ name: "frontmatter" }).read(
    "---\nlinks:\n  - label: A\n    to: /a\n  - label: B\n    to: 42\n---\n",
  );
  expect(m.safeParse(Page, page!).issues[0]).toMatchObject({
    code: "prop-invalid",
    path: ["links", 1, "to"],
    received: 42,
  });
});

test("rejects an undefined section fragment", () => {
  expect(() =>
    m.block("steps", { sections: ["steps"], fragments: { steps: undefined as never } }),
  ).toThrow(
    /lists "steps" in sections, which takes the names of fragments that are a block schema/,
  );
});

const first = (blocks: m.Block[]): m.Block => blocks[0] ?? { name: "", props: {}, children: [] };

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

test("nested fences keep the outer label and report written props before missing ones", async () => {
  const leaf = m.block("leaf", { props: { name: m.string() } });
  const group = m.block("group", { fragments: { entries: m.array(leaf) } });
  const page = m.block("page", {
    props: { title: m.string() },
    fragments: { groups: m.array(group) },
  });
  const [input] = await comark().read(
    '::page{title="Routes"}\n:::group\n::::leaf{nme="lost"}\n::::\n:::\n::',
  );
  expect(m.safeParse(page, { ...input!, file: "routes.md" }).issues).toEqual([
    {
      code: "prop-unknown",
      path: ["groups", 0, "entries", 0, "nme"],
      block: "page",
      label: "Routes",
      where: "group 1, leaf 1, nme",
      problem: "the block has no such prop.",
      fix: "Did you mean `name`?",
      message:
        'page "Routes", group 1, leaf 1, nme: the block has no such prop. Did you mean `name`?',
      file: "routes.md",
    },
    {
      code: "prop-missing",
      path: ["groups", 0, "entries", 0, "name"],
      block: "page",
      label: "Routes",
      where: "group 1, leaf 1, name",
      problem: "the prop is missing.",
      fix: "Add it to the block.",
      message: 'page "Routes", group 1, leaf 1, name: the prop is missing. Add it to the block.',
      file: "routes.md",
    },
  ]);
});

test("code fragments keep highlights only for blocks in the requested language", () => {
  const Examples = m.block("examples", {
    fragments: { snippets: m.array(m.code({ lang: "ts" })) },
  });
  const [page] = markdown({ name: "examples" }).read(
    [
      "```ts {1-2}",
      "let a=1",
      "let b=2",
      "```",
      "",
      "```js {1-1000}",
      "let c=3",
      "```",
      "",
      "```",
      "plain",
      "```",
    ].join("\n"),
  );
  expect(m.safeParse(Examples, page!)).toMatchObject({
    output: {
      snippets: [{ lang: "ts", meta: "{1-2}", highlights: [1, 2], value: "let a=1\nlet b=2" }],
    },
    issues: [
      { code: "content-unexpected", line: 6 },
      { code: "content-unexpected", line: 10 },
    ],
  });
});
