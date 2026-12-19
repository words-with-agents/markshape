// The corpus: Markdown as real sites write it, in `corpus/`. Each sample keeps the structure
// of its source (ViteHub and Nuxt docs, a landing site, Starlight, Mintlify, Fumadocs, GitHub Docs,
// Keep a Changelog, MADR, a skill file, json-render and OpenUI) with the prose cut short.
//
// A plain `test` is a sample today's API reads, and guards it. A `test.fails` is a gap: it asserts
// what a user needs from the sample, fails today for the reason its name gives, and names the gap
// (G1 to G25, or a numbered fix) and the unit that closes it. That unit removes the marker, and
// rewrites the schema when the gap is closed by a new way to write it.
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { jsonRender, toCatalog } from "../src/json-render.ts";
import { markdown } from "../src/markdown.ts";
import { openui } from "../src/openui.ts";
import { TrailCard, strong, text } from "./fixtures/trail-card.ts";

function sample(name: string): string {
  return readFileSync(new URL(`corpus/${name}`, import.meta.url), "utf8");
}

/** Every fence of a sample, as the Comark adapter reads them. */
function fences(name: string): Promise<m.Block[]> {
  return comark().read(sample(name));
}

/** The first fence of a sample with that name; a sample that has none fails on the name. */
async function fence(file: string, name: string): Promise<m.Block> {
  const blocks = await fences(file);
  return blocks.find((block) => block.name === name) ?? { name: "", props: {}, children: [] };
}

/** A sample read as one file by the plain Markdown adapter. */
function file(name: string, block: string): m.Block {
  const [read] = markdown({ name: block }).read(sample(name));
  return read ?? { name: "", props: {}, children: [] };
}

/** A sample read as one file by the Comark adapter: the page first, then its fences. */
async function page(name: string, schema: m.BlockSchema): Promise<m.Block> {
  const [read] = await comark().read(sample(name), { whole: schema });
  return read ?? { name: "", props: {}, children: [] };
}

const inlineCode = (value: string): m.Node => ({ type: "inlineCode", value });

// ViteHub docs

const Details = m.block("details", {
  props: { summary: m.string() },
  fragments: { body: m.richText() },
});
const TutorialStep = m.block("tutorial-step", {
  props: { title: m.string() },
  fragments: {
    heading: m.heading(m.text(), { depth: 2 }),
    install: m.code({ lang: "bash" }),
    details: m.optional(Details),
    body: m.richText(),
  },
});

test("vitehub tutorial step: a heading, prose, a command and a nested details block", async () => {
  const result = m.safeParse(
    TutorialStep,
    await fence("vitehub-tutorial-step.md", "tutorial-step"),
  );

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    title: "Install and enable Channels",
    heading: "Install and enable Channels",
    install: { lang: "bash", meta: "pm [commands/install]", value: "pnpm add @vite-hub/channels" },
    details: { summary: "How ViteHub finds Channel files" },
  });
  expect(result.output.body).toHaveLength(1);
});

test("fix 4 vitehub tutorial step: a file name after a word of the code meta (U2)", async () => {
  const result = m.safeParse(
    TutorialStep,
    await fence("vitehub-tutorial-step.md", "tutorial-step"),
  );

  expect(result.output.install?.filename).toBe("commands/install");
});

const HeadingStep = m.block("step", {
  fragments: { title: m.heading(m.text(), { depth: 3 }), body: m.richText() },
});
const HeadingSteps = m.block("steps", {
  sections: ["steps"],
  props: { level: m.optional(m.number()) },
  fragments: { steps: m.array(HeadingStep) },
});

test("G5 vitehub steps: one step per ### heading inside a fence (U10)", async () => {
  const result = m.safeParse(HeadingSteps, await fence("vitehub-steps.md", "steps"));

  expect(result.issues).toEqual([]);
  expect(result.output.steps?.map((step) => step.title)).toEqual(["Install", "Configure"]);
});

const SlotHero = m.block("markshape-hero", {
  // The page writes `#agents` first. A slot is found by its name, so the order here is free.
  slots: ["humans", "agents"],
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    lead: m.paragraph(m.text()),
    humans: m.code(),
    agents: m.code(),
  },
});

test("G7 vitehub hero: a named slot is read by its name, in any order (U10)", async () => {
  const result = m.safeParse(SlotHero, await fence("vitehub-hero-slots.md", "markshape-hero"));

  expect(result.issues).toEqual([]);
  expect(result.output.humans?.value).toBe("pnpm add markshape");
  expect(result.output.agents?.lang).toBe("text");
});

const DocsFrontMatter = m.frontmatter({
  title: m.string(),
  description: m.pipe(m.string(), m.maxLength(160)),
  layout: m.optional(m.picklist(["docs", "landing"])),
  landingTemplate: m.optional(m.picklist(["v1", "v2"])),
  "navigation.title": m.optional(m.string()),
  "navigation.order": m.optional(m.number()),
  icon: m.optional(m.string()),
});

test("vitehub front matter: dotted keys are prop names, and a YAML number is a number", () => {
  const result = m.safeParse(DocsFrontMatter, file("vitehub-frontmatter.md", "frontmatter"));

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    title: "AI Gateways",
    layout: "landing",
    "navigation.title": "Overview",
    "navigation.order": 1,
  });
});

test("G11 vitehub front matter: a schema may let unknown keys through (U6)", () => {
  const Loose = m.frontmatter({ title: m.string(), description: m.string() }, { loose: true });
  const result = m.safeParse(Loose, file("vitehub-frontmatter.md", "frontmatter"));

  expect(result.issues).toEqual([]);
});

test("G9 vitehub front matter: a description that holds Markdown is read as nodes (U6)", () => {
  const Described = m.frontmatter({ description: m.richText() }, { loose: true });
  const [read] = markdown({ name: "frontmatter" }).read(sample("vitehub-frontmatter.md"), {
    blocks: [Described],
  });
  const result = m.safeParse(Described, read ?? { name: "", props: {}, children: [] });

  expect(result.output.description).toEqual([
    text("Route every model call through "),
    inlineCode("gateway()"),
    text(" and keep one key."),
  ]);
});

// Nuxt docs (MDC)

const UButton = m.block("u-button", {
  props: { color: m.optional(m.string()), to: m.pipe(m.string(), m.url()) },
  fragments: { label: m.paragraph(m.text()) },
});

test("nuxt page hero: the button inside a slot is read with its YAML props", async () => {
  const blocks = await fences("nuxt-page-hero.md");
  const result = m.safeParse(UButton, await fence("nuxt-page-hero.md", "u-button"));

  expect(blocks[0]?.children).toHaveLength(3);
  expect(result).toMatchObject({
    success: true,
    output: { color: "neutral", to: "/en/getting-started/installation", label: "Get started" },
  });
});

test("G7 nuxt page hero: a slot is written back as #title (U10)", async () => {
  const adapter = comark();
  const [hero] = await adapter.read(sample("nuxt-page-hero.md"));

  expect(adapter.write(hero ?? { name: "", props: {}, children: [] })).toContain("\n#title\n");
});

test("nuxt code group: today the files are raw nodes behind a closed rest", async () => {
  const CodeGroup = m.block("code-group", {
    props: { sync: m.optional(m.string()) },
    fragments: { files: m.richText({ blocks: [] }) },
  });
  const result = m.safeParse(CodeGroup, await fence("nuxt-code-group.md", "code-group"));

  expect(result.issues).toEqual([]);
  expect(result.output.files?.map((node) => [node.type, node.attrs?.meta])).toEqual([
    ["code", "[pnpm]"],
    ["code", "[yarn]"],
    ["code", "[npm]"],
  ]);
});

test("G4 nuxt code group: every code block of a group (U7)", async () => {
  const CodeGroup = m.block("code-group", {
    props: { sync: m.optional(m.string()) },
    fragments: { files: m.array(m.code({ lang: "bash" })) },
  });
  const result = m.safeParse(CodeGroup, await fence("nuxt-code-group.md", "code-group"));

  expect(result.issues).toEqual([]);
  expect(result.output.files).toMatchObject([
    { filename: "pnpm", value: "pnpm add @nuxt/ui" },
    { filename: "yarn", value: "yarn add @nuxt/ui" },
    { filename: "npm", value: "npm install @nuxt/ui" },
  ]);
});

const ComponentCode = m.block("component-code", {
  props: {
    collapse: m.optional(m.boolean()),
    ignore: z.array(z.string()).optional(),
    external: z.array(z.string()).optional(),
    externalTypes: z.array(z.string()).optional(),
    props: z.record(z.string(), z.unknown()).optional(),
  },
  fragments: {},
});

test("nuxt component code: lists and objects of a YAML props block", async () => {
  const result = m.safeParse(
    ComponentCode,
    await fence("nuxt-component-code.md", "component-code"),
  );

  expect(result).toEqual({
    success: true,
    output: {
      collapse: true,
      ignore: ["items", "ui.content"],
      external: ["items"],
      externalTypes: ["DropdownMenuItem[][]"],
      props: { items: [[{ label: "Benjamin" }]] },
    },
    issues: [],
    pending: [],
  });
});

test("G2 nuxt component code: a validator's prop is described by its JSON Schema (U1)", () => {
  expect(m.toJsonSchema(ComponentCode).properties).toMatchObject({
    ignore: { type: "array", items: { type: "string" } },
    props: { type: "object" },
  });
});

test("nuxt component code: a prop its validator makes optional is not required", () => {
  expect(m.toJsonSchema(ComponentCode).required).toEqual([]);
});

test("G18 nuxt component code: a list prop is written back in the YAML block (U3)", async () => {
  const adapter = comark();

  expect(adapter.write(await fence("nuxt-component-code.md", "component-code"))).toContain(
    "ignore:\n  - items\n  - ui.content\n",
  );
});

test("nuxt inline badge: the label is loose text, which only a rest takes", async () => {
  const Badge = m.block("badge", {
    props: { color: m.optional(m.string()) },
    fragments: { label: m.richText() },
  });
  const result = m.safeParse(Badge, await fence("nuxt-inline-badge.md", "badge"));

  expect(result).toMatchObject({ success: true, output: { color: "green", label: [text("New")] } });
});

test.fails("G15 nuxt inline badge: the label of an inline component as text (U2)", async () => {
  const Badge = m.block("badge", {
    props: { color: m.optional(m.string()) },
    fragments: { label: m.pipe(m.paragraph(m.text()), m.maxLength(12)) },
  });
  const result = m.safeParse(Badge, await fence("nuxt-inline-badge.md", "badge"));

  expect(result.issues).toEqual([]);
  expect(result.output.label).toBe("New");
});

test("fix 5 nuxt front matter: an issue inside a list of links is at its own path (U2)", () => {
  const Page = m.frontmatter({
    title: m.string(),
    description: m.string(),
    category: m.optional(m.string()),
    "navigation.icon": m.optional(m.string()),
    links: z
      .array(z.object({ label: z.string(), to: z.string(), icon: z.string().optional() }))
      .optional(),
  });
  const result = m.safeParse(Page, file("nuxt-frontmatter-links.md", "frontmatter"));

  expect(result.issues.map((issue) => issue.path)).toEqual([["links", 1, "to"]]);
  expect(result.issues[0]?.message).not.toContain("[object Object]");
});

// A landing site. The copy is invented; the structure is the site's.

const Operate = m.block("operate", {
  fragments: {
    eyebrow: m.optional(m.paragraph(m.text())),
    title: m.heading(m.text(), { depth: 2 }),
    description: m.optional(m.paragraph(m.text())),
    figures: m.list(m.richText()),
  },
});

test("landing section: an eyebrow, a title, a description and figures led by bold", async () => {
  const result = m.safeParse(Operate, await fence("landing-section-eyebrow.md", "operate"));

  expect(result).toEqual({
    success: true,
    output: {
      eyebrow: "Where we work",
      title: "A title for this part",
      description: "One or two sentences.",
      figures: [
        [strong("150+"), text(" Things planned")],
        [strong("24"), text(" Countries")],
      ],
    },
    issues: [],
    pending: [],
  });
});

test("G12 landing section: with no eyebrow, the paragraph under the title is the description (U8)", async () => {
  const result = m.safeParse(Operate, await fence("landing-section-no-eyebrow.md", "operate"));

  expect(result.issues).toEqual([]);
  expect(result.output.description).toBe("One or two sentences.");
  expect(result.output.eyebrow).toBeUndefined();
});

const ImpactCard = m.block("impact-card", {
  fragments: { value: m.paragraph(m.text()), label: m.paragraph(m.text()) },
});
const Impact = m.block("impact", {
  fragments: {
    eyebrow: m.optional(m.paragraph(m.text())),
    title: m.heading(m.text(), { depth: 2 }),
    description: m.optional(m.paragraph(m.text())),
    cards: m.pipe(m.array(ImpactCard), m.minLength(1)),
    note: m.optional(m.paragraph(m.text())),
  },
});

test("landing impact: the cards, each a value and its label", async () => {
  const result = m.safeParse(Impact, await fence("landing-impact.md", "impact"));

  expect(result.issues).toEqual([]);
  expect(result.output.cards).toEqual([
    { value: "40%", label: "Less time on each task." },
    { value: "3x", label: "More plans a week." },
  ]);
});

test("G12 landing impact: the paragraph under the last card is the note (U8)", async () => {
  const result = m.safeParse(Impact, await fence("landing-impact.md", "impact"));

  expect(result.output.note).toBe("Figures from a sample of teams.");
  expect(result.output.description).toBeUndefined();
});

const Hero = m.block("hero", {
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    lead: m.optional(m.paragraph(m.text())),
    action: m.link(),
  },
});
const Logos = m.block("logos", { fragments: { line: m.paragraph(m.text()) } });
const ProblemCard = m.block("problem-card", {
  fragments: { title: m.heading(m.text(), { depth: 3 }), description: m.paragraph(m.text()) },
});
const Problem = m.block("problem", {
  fragments: {
    eyebrow: m.paragraph(m.text()),
    title: m.heading(m.text(), { depth: 2 }),
    cards: m.array(ProblemCard),
  },
});
const Cta = m.block("cta", {
  fragments: { title: m.heading(m.text(), { depth: 2 }), action: m.link() },
});

test("landing page: today each section is a fence read on its own", async () => {
  const blocks = await fences("landing-page.md");

  expect(blocks.map((block) => block.name)).toEqual([
    "hero",
    "logos",
    "problem",
    "problem-card",
    "cta",
  ]);
  expect(m.safeParse(Logos, blocks[1] ?? { name: "", props: {}, children: [] }).success).toBe(true);
  expect(m.safeParse(Problem, blocks[2] ?? { name: "", props: {}, children: [] })).toMatchObject({
    success: true,
    output: { eyebrow: "The problem", cards: [{ title: "No shared view" }] },
  });
  expect(m.safeParse(Cta, blocks[4] ?? { name: "", props: {}, children: [] })).toMatchObject({
    success: true,
    output: { action: { href: "/contact", text: "Book a demo" } },
  });
});

test("G12 landing page: a link is claimed before a paragraph declared above it (U8)", async () => {
  const result = m.safeParse(Hero, await fence("landing-page.md", "hero"));

  expect(result.issues).toEqual([]);
  expect(result.output.action).toEqual({ href: "/contact", text: "Book a demo" });
  expect(result.output.lead).toBeUndefined();
});

test("G1 G13 landing page: the page as typed sections in the order written (U13, U7)", async () => {
  const Page = m.block("page", {
    props: { title: m.string(), description: m.string() },
    fragments: { sections: m.array([Hero, Logos, Problem, Cta]) },
  });
  const result = m.safeParse(Page, await page("landing-page.md", Page));

  expect(result.issues).toEqual([]);
  expect(result.output.sections).toMatchObject([
    { block: "hero", title: "Plan work in one place" },
    { block: "logos", line: "Used by teams in 24 countries" },
    { block: "problem", title: "Plans live in five tools" },
    { block: "cta", title: "See it with your own data" },
  ]);
});

const Benefits = m.block("benefits", { fragments: { items: m.list(m.text()) } });
const Feature = m.block("feature", {
  props: { planned: m.optional(m.boolean(), false) },
  fragments: {
    name: m.heading(m.text(), { depth: 3 }),
    summary: m.paragraph(m.text()),
    benefits: m.optional(Benefits),
    capabilities: m.list(m.text()),
  },
});

test("landing feature: its own list, and the list of a nested block", async () => {
  const result = m.safeParse(Feature, await fence("landing-feature.md", "feature"));

  expect(result).toEqual({
    success: true,
    output: {
      planned: true,
      name: "Shared calendar",
      summary: "Every team sees the same week.",
      benefits: { items: ["Fewer status meetings", "One source for dates"] },
      capabilities: ["Week and month views", "Filters by team"],
    },
    issues: [],
    pending: [],
  });
});

test("G1 landing product area: front matter, a heading and Comark blocks as one block (U13)", async () => {
  const ProductArea = m.block("product-area", {
    props: {
      title: m.string(),
      description: m.string(),
      order: m.number(),
      short: m.string(),
      icon: m.string(),
    },
    fragments: {
      tagline: m.heading(m.text(), { depth: 1 }),
      summary: m.paragraph(m.text()),
      features: m.pipe(m.array(Feature), m.minLength(2)),
    },
  });
  const result = m.safeParse(ProductArea, await page("landing-product-area.md", ProductArea));

  expect(result.issues).toEqual([]);
  expect(result.output.features?.map((feature) => [feature.name, feature.planned])).toEqual([
    ["Shared calendar", false],
    ["Team load", true],
  ]);
});

test("landing logos: today each logo is the nodes of its item", async () => {
  const WorksWith = m.block("works-with", {
    fragments: { title: m.paragraph(m.text()), logos: m.list(m.richText()) },
  });
  const result = m.safeParse(WorksWith, await fence("landing-logos.md", "works-with"));

  expect(result.issues).toEqual([]);
  expect(result.output.logos?.map(([image]) => image?.attrs)).toEqual([
    { src: "/media/calendar.svg", alt: "Calendar" },
    { src: "/media/sheets.svg", alt: "Sheets" },
    { src: "/media/chat.svg", alt: "Chat" },
  ]);
});

test("G14 landing logos: a list of images as data (U7)", async () => {
  const WorksWith = m.block("works-with", {
    fragments: { title: m.paragraph(m.text()), logos: m.list(m.image()) },
  });
  const result = m.safeParse(WorksWith, await fence("landing-logos.md", "works-with"));

  expect(result.output.logos).toEqual([
    { src: "/media/calendar.svg", alt: "Calendar" },
    { src: "/media/sheets.svg", alt: "Sheets" },
    { src: "/media/chat.svg", alt: "Chat" },
  ]);
});

test("landing hero buttons: two links as two keys, declared in the order written", async () => {
  const Buttons = m.block("hero", {
    fragments: {
      title: m.heading(m.text(), { depth: 1 }),
      lead: m.paragraph(m.text()),
      primary: m.link(),
      secondary: m.optional(m.link()),
    },
  });
  const result = m.safeParse(Buttons, await fence("landing-hero-buttons.md", "hero"));

  expect(result).toMatchObject({
    success: true,
    output: {
      lead: "One or two sentences.",
      primary: { href: "/contact", text: "Book a demo" },
      secondary: { href: "#how", text: "See how it works" },
    },
  });
});

test("G4 landing hero buttons: every link as one list of actions (U7)", async () => {
  const Buttons = m.block("hero", {
    fragments: {
      title: m.heading(m.text(), { depth: 1 }),
      lead: m.paragraph(m.text()),
      actions: m.array(m.link()),
    },
  });
  const result = m.safeParse(Buttons, await fence("landing-hero-buttons.md", "hero"));

  expect(result.issues).toEqual([]);
  expect(result.output.actions).toEqual([
    { href: "/contact", text: "Book a demo" },
    { href: "#how", text: "See how it works" },
  ]);
});

test("G5 landing skills: sub-headings that group the cards under them (U10)", async () => {
  const Card = m.block("card", {
    props: { icon: m.optional(m.string()) },
    fragments: { title: m.heading(m.text(), { depth: 4 }), description: m.paragraph(m.text()) },
  });
  const Group = m.block("group", {
    fragments: { title: m.heading(m.text(), { depth: 3 }), cards: m.array(Card) },
  });
  const Skills = m.block("skills", {
    sections: ["groups"],
    fragments: {
      eyebrow: m.paragraph(m.text()),
      title: m.heading(m.text(), { depth: 2 }),
      description: m.paragraph(m.text()),
      groups: m.array(Group),
    },
  });
  const result = m.safeParse(Skills, await fence("landing-skills-groups.md", "skills"));

  expect(result.issues).toEqual([]);
  expect(
    result.output.groups?.map((group) => [group.title, group.cards?.map((card) => card.title)]),
  ).toEqual([
    ["Planning", ["Week plans", "Team load"]],
    ["Reporting", ["Weekly summary"]],
  ]);
});

test("landing prompt: a quote, a list of tools, an optional table and free prose", async () => {
  const Prompt = m.block("prompt", {
    fragments: {
      label: m.heading(m.text(), { depth: 3 }),
      question: m.quote(),
      tools: m.list(m.text()),
      table: m.optional(m.table({}, { rest: m.text() })),
      answer: m.richText({ blocks: [] }),
    },
  });
  const result = m.safeParse(Prompt, await fence("landing-prompt.md", "prompt"));

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    label: "Ask about the week",
    tools: ["tasks.search", "calendar.read"],
    table: {
      headers: ["Task", "Days late"],
      rows: [
        { rest: { Task: "Draft the plan", "Days late": "2" } },
        { rest: { Task: "Review the budget", "Days late": "1" } },
      ],
    },
  });
  expect(result.output.answer).toHaveLength(2);
});

// MDX sites, written as the Comark a migration gives

const ListStep = m.block("step", {
  fragments: { text: m.paragraph(), code: m.optional(m.code()) },
});
const ListSteps = m.block("steps", {
  fragments: { steps: m.list(ListStep, { ordered: true }) },
});

test("starlight steps: the code block inside a step is in the output", async () => {
  const result = m.safeParse(ListSteps, await fence("starlight-steps.md", "steps"));

  expect(result.issues).toEqual([]);
  expect(result.output.steps).toHaveLength(2);
  expect(result.output.steps?.[0]?.code).toMatchObject({ lang: "ts" });
  expect(JSON.stringify(result.output)).toContain("YOUR_APP_ID");
});

test("G6 G16 starlight file tree: the entries of every level", async () => {
  const Entry = m.block("entry", {
    fragments: { label: m.paragraph(), children: m.optional(m.list("entry")) },
  });
  const FileTree = m.block("file-tree", { fragments: { tree: m.list(Entry) } });
  const result = m.safeParse(FileTree, await fence("starlight-file-tree.md", "file-tree"));

  expect(result.issues).toEqual([]);
  expect(result.output.tree).toHaveLength(2);
  expect(JSON.stringify(result.output)).toContain("Header.astro");
});

const fieldProps = {
  name: m.string(),
  type: m.string(),
  required: m.optional(m.boolean(), false),
};
interface Field {
  name: string;
  type: string;
  required: boolean;
  properties?: { title?: string; fields: Field[] };
  body: m.Nodes;
}
const Expandable = m.block("expandable", {
  props: { title: m.optional(m.string()) },
  fragments: { fields: m.array<Field>("response-field") },
});
const ResponseField = m.block("response-field", {
  props: fieldProps,
  fragments: { properties: m.optional(Expandable), body: m.richText() },
});

test("mintlify response field: every nested field is a fence its own schema checks", async () => {
  const blocks = await fences("mintlify-response-field.md");
  const fields = blocks.filter((block) => block.name === "response-field");

  expect(fields.map((field) => field.props.name)).toEqual(["user", "id", "address", "city"]);
  expect(fields.map((field) => m.safeParse(ResponseField, field).issues)).toEqual([[], [], [], []]);
  expect(
    m.safeParse(ResponseField, blocks[0] ?? { name: "", props: {}, children: [] }),
  ).toMatchObject({
    output: {
      name: "user",
      required: true,
      properties: { fields: [{ name: "id" }, { name: "address" }] },
    },
  });
});

test("G16 mintlify response field: a field inside a field is typed at every depth", async () => {
  const result = m.safeParse(
    ResponseField,
    await fence("mintlify-response-field.md", "response-field"),
  );

  expect(result.issues).toEqual([]);
  expect(result.output.properties?.fields?.[1]?.properties?.fields?.[0]).toMatchObject({
    name: "city",
    type: "string",
  });
  expect(JSON.stringify(result.output)).not.toContain('"type":"block"');
});

test("mintlify steps: one nested block per step, with its title and its code", async () => {
  const Step = m.block("step", { props: { title: m.string() }, fragments: { body: m.richText() } });
  const Steps = m.block("steps", {
    fragments: { steps: m.pipe(m.array(Step), m.minLength(1)) },
  });
  const result = m.safeParse(Steps, await fence("mintlify-steps.md", "steps"));

  expect(result.issues).toEqual([]);
  expect(result.output.steps?.map((step) => [step.title, step.body?.[0]?.type])).toEqual([
    ["Install the CLI", "code"],
    ["Preview the docs", "paragraph"],
  ]);
});

const Callout = m.block("callout", {
  props: {
    type: m.optional(m.picklist(["info", "warn", "error"]), "info"),
    title: m.optional(m.string()),
  },
  fragments: { text: m.paragraph(), code: m.optional(m.code()) },
});

test("fumadocs callout: a type, a title, prose and a code block", async () => {
  const result = m.safeParse(Callout, await fence("fumadocs-callout.md", "callout"));

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    type: "warn",
    title: "Upgrading from v10?",
    code: { lang: "ts", meta: 'title="lib/source.ts"' },
  });
});

test('fix 4 fumadocs callout: the file name of a code block from title="…" (U2)', async () => {
  const result = m.safeParse(Callout, await fence("fumadocs-callout.md", "callout"));

  expect(result.output.code?.filename).toBe("lib/source.ts");
});

// Plain Markdown whose structure is the schema

const VersionTitle = m.heading(
  m.entry(
    {
      version: m.text(),
      date: m.optional(
        m.pipe(m.text(), m.regex(/^\d{4}-\d{2}-\d{2}$/, "Write the date as YYYY-MM-DD.")),
      ),
    },
    { separator: " - " },
  ),
  { depth: 2 },
);

test("keep a changelog: today each ## section is a version, and its groups are free content", () => {
  const Version = m.block("version", { fragments: { title: VersionTitle, body: m.richText() } });
  const versions = markdown({ name: "version", split: "h2" })
    .read(sample("keep-a-changelog.md"))
    .map((block) => m.safeParse(Version, block));

  expect(versions.map((result) => result.issues)).toEqual([[], [], []]);
  expect(versions.map((result) => result.output.title)).toEqual([
    { version: "Unreleased" },
    { version: "1.1.0", date: "2019-02-15" },
    { version: "1.0.0", date: "2017-06-20" },
  ]);
});

test("G5 keep a changelog: versions that hold their groups of changes (U10)", () => {
  const Group = m.block("changes", {
    fragments: {
      type: m.heading(
        m.picklist(["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"]),
        {
          depth: 3,
        },
      ),
      items: m.pipe(m.list(m.text()), m.minLength(1)),
    },
  });
  const Version = m.block("version", {
    sections: ["groups"],
    fragments: { title: VersionTitle, groups: m.array(Group) },
  });
  const Changelog = m.block("changelog", {
    sections: ["versions"],
    fragments: {
      title: m.heading(m.picklist(["Changelog"]), { depth: 1 }),
      intro: m.paragraph(m.text()),
      versions: m.pipe(m.array(Version), m.minLength(1)),
    },
  });
  const result = m.safeParse(Changelog, file("keep-a-changelog.md", "changelog"));

  expect(result.issues).toEqual([]);
  expect(
    result.output.versions?.map((version) => [
      version.title?.version,
      version.groups?.map((group) => [group.type, group.items?.length]),
    ]),
  ).toEqual([
    ["Unreleased", [["Added", 1]]],
    [
      "1.1.0",
      [
        ["Added", 2],
        ["Fixed", 1],
      ],
    ],
    ["1.0.0", [["Changed", 1]]],
  ]);
});

const adrProps = {
  status: m.picklist(["proposed", "accepted", "rejected", "deprecated", "superseded"]),
  date: m.pipe(m.string(), m.regex(/^\d{4}-\d{2}-\d{2}$/, "Write the date as YYYY-MM-DD.")),
  "decision-makers": z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
};

test("madr: the front matter and the title, with the sections as free content", () => {
  const Adr = m.block("adr", {
    props: adrProps,
    fragments: { title: m.heading(m.text(), { depth: 1 }), body: m.richText() },
  });
  const result = m.safeParse(Adr, file("madr.md", "adr"));

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    status: "accepted",
    date: "2023-11-02",
    "decision-makers": ["Ada", "Lin"],
    tags: ["storage"],
    title: "Use SQLite for the job queue",
  });
});

test("G5 madr: the section named Decision Outcome, wherever it is (U10)", () => {
  const Outcome = m.block("decision-outcome", {
    fragments: {
      title: m.heading(m.picklist(["Decision Outcome"]), { depth: 2 }),
      choice: m.paragraph(m.text()),
      more: m.richText(),
    },
  });
  const Adr = m.block("adr", {
    sections: ["outcome"],
    props: adrProps,
    fragments: {
      title: m.heading(m.text(), { depth: 1 }),
      outcome: Outcome,
      body: m.richText(),
    },
  });
  const result = m.safeParse(Adr, file("madr.md", "adr"));

  expect(result.issues).toEqual([]);
  expect(result.output.outcome?.choice).toBe(
    'Chosen option: "SQLite", because it needs no second service.',
  );
});

const Procedure = m.block("procedure", {
  props: {
    title: m.string(),
    shortTitle: m.optional(m.string()),
    versions: z.record(z.string(), z.string()),
  },
  fragments: {
    heading: m.heading(m.text(), { depth: 2 }),
    steps: m.list(m.text(), { ordered: true }),
  },
});

test("github docs procedure: the versions map and the first line of each step", () => {
  const result = m.safeParse(Procedure, file("github-docs-procedure.md", "procedure"));

  expect(result.output).toMatchObject({
    versions: { fpt: "*", ghes: "*" },
    heading: "Creating a variable",
  });
  expect(result.output.steps).toHaveLength(4);
  expect(result.output.steps?.[0]).toContain("{% data variables.product.prodname_dotcom %}");
});

test("fix 2 github docs procedure: an alert or a code block a step would lose is an issue (U2)", () => {
  const result = m.safeParse(Procedure, file("github-docs-procedure.md", "procedure"));

  expect(result.issues.map((issue) => [issue.code, issue.path])).toEqual([
    ["content-unexpected", ["steps", 2]],
    ["content-unexpected", ["steps", 3]],
  ]);
});

test("fix 3 github docs alert: an alert, a footnote and a Liquid tag are written back as read (U3)", () => {
  const adapter = markdown({ name: "article" });
  const source = sample("github-docs-alert.md");

  expect(adapter.write(file("github-docs-alert.md", "article"))).toBe(source);
});

test.fails("G10 github docs alert: an alert is a block named by its kind (U3)", () => {
  const Note = m.block("note", { fragments: { body: m.richText() } });
  const Article = m.block("article", {
    fragments: {
      title: m.heading(m.text(), { depth: 2 }),
      note: Note,
      body: m.richText({ blocks: [] }),
    },
  });
  const result = m.safeParse(Article, file("github-docs-alert.md", "article"));

  expect(result.issues).toEqual([]);
  expect(result.output.note?.body).toHaveLength(1);
});

const Checklist = m.block("checklist", {
  fragments: { title: m.heading(m.text(), { depth: 2 }), tasks: m.list(m.text()) },
});

test("task list: the text of each task, and its box through the nodes", () => {
  const result = m.safeParse(Checklist, file("task-list.md", "checklist"));
  const [list] = result.success ? m.nodesOf(result.output, "tasks") : [];

  expect(result.output.tasks).toEqual([
    "Update the changelog",
    "Tag the release",
    "Publish the package",
  ]);
  expect(list?.children?.map((item) => item.attrs?.checked)).toEqual([true, true, false]);
});

test("task list: whether a task is ticked is in the output", () => {
  const Task = m.block("task", {
    props: { checked: m.boolean() },
    fragments: { text: m.paragraph(m.text()) },
  });
  const Tasks = m.block("checklist", {
    fragments: { title: m.heading(m.text(), { depth: 2 }), tasks: m.list(Task) },
  });
  const result = m.safeParse(Tasks, file("task-list.md", "checklist"));

  expect(result.issues).toEqual([]);

  expect(result.output.tasks).toEqual([
    { checked: true, text: "Update the changelog" },
    { checked: true, text: "Tag the release" },
    { checked: false, text: "Publish the package" },
  ]);
});

const Release = m.block("release", {
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    group: m.heading(m.picklist(["Features", "Bug Fixes", "Performance Improvements"]), {
      depth: 3,
    }),
    changes: m.list(m.text()),
  },
});

test("vite changelog: a group of changes, each led by its scope in bold", () => {
  const result = m.safeParse(Release, file("vite-changelog.md", "release"));

  expect(result.issues).toEqual([]);
  expect(result.output.group).toBe("Bug Fixes");
  expect(result.output.changes).toEqual([
    "css: keep the order of imported files (#21001)",
    "deps: update all non-major dependencies",
  ]);
});

test("fix 7 vite changelog: the text of a heading leaves out its HTML tags (U2)", () => {
  const result = m.safeParse(Release, file("vite-changelog.md", "release"));

  expect(result.output.title).toBe("8.4.4 (2026-12-15)");
});

const Guide = m.block("guide", {
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    lead: m.paragraph(),
    code: m.code({ lang: "js" }),
  },
});

test("vue docs: a title, a paragraph and a code block with its meta", () => {
  const result = m.safeParse(Guide, file("vue-docs-heading-id.md", "guide"));

  expect(result.issues).toEqual([]);
  expect(result.output.code).toMatchObject({ lang: "js", meta: "{1} [main.js]" });
});

test("fix 7 vue docs: the {#id} of a heading is not part of its text (U3)", () => {
  const result = m.safeParse(Guide, file("vue-docs-heading-id.md", "guide"));

  expect(result.output.title).toBe("Reactivity Fundamentals");
});

test("fix 4 vue docs: a file name after the highlighted lines of the code meta (U2)", () => {
  const result = m.safeParse(Guide, file("vue-docs-heading-id.md", "guide"));

  expect(result.output.code).toMatchObject({ filename: "main.js", highlights: [1] });
});

const skillProps = {
  name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lower case letters, digits and hyphens.")),
  description: m.pipe(m.string(), m.maxLength(1024)),
  license: m.optional(m.string()),
  metadata: z.record(z.string(), z.string()).optional(),
};

test("skill file: the front matter of a SKILL.md, with its metadata map", () => {
  const result = m.safeParse(m.frontmatter(skillProps), file("skill.md", "frontmatter"));

  expect(result).toEqual({
    success: true,
    output: {
      name: "trail-notes",
      description: "Use when writing a trail card for the hiking guide.",
      license: "MIT",
      metadata: { author: "example-org", version: "1.0" },
    },
    issues: [],
    pending: [],
  });
});

test("G20 skill file: a check that compares the name with the folder of the file (U13)", () => {
  const Skill = m.pipe(
    m.frontmatter(skillProps),
    m.check(
      (skill, { file }) => file?.split("/").at(-2) === skill.name,
      "Give the skill the name of its folder.",
    ),
  );
  const [block] = markdown({ name: "frontmatter" }).read(sample("skill.md"), {
    file: "skills/trail-notes/SKILL.md",
  });

  expect(m.safeParse(Skill, block ?? { name: "", props: {}, children: [] }).issues).toEqual([]);
});

// A whole Comark page

const Note = m.block("note", {
  props: { to: m.optional(m.pipe(m.string(), m.url())) },
  fragments: { body: m.richText() },
});
const TabsItem = m.block("tabs-item", {
  props: { label: m.string(), icon: m.optional(m.string()) },
  fragments: { code: m.code() },
});
const Tabs = m.block("tabs", {
  props: { sync: m.optional(m.string()) },
  fragments: { items: m.pipe(m.array(TabsItem), m.minLength(1)) },
});

test("comark page: today its fences are read one by one, and the page around them is not", async () => {
  const blocks = await fences("comark-page.md");

  expect(blocks.map((block) => block.name)).toEqual(["note", "tabs", "tabs-item", "tabs-item"]);
  expect(m.safeParse(Note, blocks[0] ?? { name: "", props: {}, children: [] }).issues).toEqual([]);
  expect(m.safeParse(Tabs, blocks[1] ?? { name: "", props: {}, children: [] })).toMatchObject({
    success: true,
    output: { sync: "pm", items: [{ label: "pnpm", code: { lang: "bash" } }, { label: "npm" }] },
  });
});

test("G1 comark page: front matter, prose and nested components as one block (U13)", async () => {
  const Page = m.block("page", {
    props: {
      title: m.string(),
      description: m.string(),
      "navigation.icon": m.optional(m.string()),
    },
    fragments: {
      heading: m.heading(m.text(), { depth: 1 }),
      lead: m.paragraph(m.text()),
      note: m.optional(Note),
      tabs: Tabs,
    },
  });
  const result = m.safeParse(Page, await page("comark-page.md", Page));

  expect(result.issues).toEqual([]);
  expect(result.output.tabs?.items?.map((item) => item.label)).toEqual(["pnpm", "npm"]);
});

// Generative UI: both samples hold the trail card of SPEC.md as data, with Markdown in strings.

const trailFence = [
  '::trail-card{href="/routes/marmot-ridge" variant="outline"}',
  "## Marmot Ridge",
  "",
  "- Distance: **8** km",
  "",
  "Bring water.",
  "::",
].join("\n");

interface JsonRenderSpec {
  root: string;
  elements: Record<string, { type: string; props: Record<string, unknown>; children: string[] }>;
}

test("json-render spec: the fence it stands for reads, and writes back as the same fence", async () => {
  const [block] = await comark().read(trailFence);
  const result = m.safeParse(TrailCard, block ?? { name: "", props: {}, children: [] });

  expect(result.issues).toEqual([]);
  expect(result.success && m.write(TrailCard, result.output)).toBe(trailFence);
});

test("G3 json-render spec: every prop of the element is in the catalog entry of the block (U14)", () => {
  const spec = JSON.parse(sample("json-render-spec.json")) as JsonRenderSpec;
  const described = Object.keys(toCatalog([TrailCard]).TrailCard?.props.properties ?? {});

  expect(described).toEqual(expect.arrayContaining(Object.keys(spec.elements.card?.props ?? {})));
  expect(jsonRender({ blocks: [TrailCard] }).errors(sample("json-render-spec.json"))).toEqual([]);
});

test("G3 openui program: the program reads as the block, and the fence prints from it (U14)", () => {
  const { program } = JSON.parse(sample("openui-program.json")) as { program: string[] };
  const [block] = openui({ blocks: [TrailCard] }).read(program.join("\n"));
  const result = m.safeParse(TrailCard, block ?? { name: "", props: {}, children: [] });

  expect(result.issues).toEqual([]);
  expect(result.success && m.write(TrailCard, result.output)).toBe(trailFence);
});

// G25: the placeholder `prompt` prints for a block with no `example` reads back with no issue.
test("a placeholder example reads back for the corpus blocks that have no check", async () => {
  const blocks = {
    Details,
    TutorialStep,
    HeadingStep,
    HeadingSteps,
    SlotHero,
    UButton,
    ComponentCode,
    Operate,
    ImpactCard,
    Impact,
    Hero,
    Logos,
    ProblemCard,
    Problem,
    Cta,
    Benefits,
    Feature,
    ListStep,
    ListSteps,
    Callout,
    Checklist,
    Release,
    Guide,
    Note,
    TabsItem,
    Tabs,
    TrailCard,
  };
  for (const [name, schema] of Object.entries(blocks)) {
    const fence = /```+md\n([\s\S]*?)\n```+$/.exec(m.prompt([schema]))?.[1] ?? "";
    const [block] = await comark().read(fence);
    const result = m.safeParse(schema, block ?? { name: "", props: {}, children: [] });
    expect(
      result.issues.map((issue) => issue.message),
      name,
    ).toEqual([]);
  }
});
