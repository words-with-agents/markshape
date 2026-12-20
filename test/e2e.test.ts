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
