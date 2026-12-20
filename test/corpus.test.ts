// Real-world Markdown corpus (ViteHub, Nuxt, landing sites, Starlight, Mintlify, Fumadocs,
// GitHub Docs, Keep a Changelog, MADR, skill files, json-render and OpenUI).
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { jsonRender, toCatalog } from "../src/json-render.ts";
import { markdown } from "../src/markdown.ts";
import { checkedOf, childrenOf, typeOf } from "../src/nodes.ts";
import { openui } from "../src/openui.ts";
import { TrailCard, strong, text } from "./fixtures/trail-card.ts";

const sample = (name: string): string =>
  readFileSync(new URL(`corpus/${name}`, import.meta.url), "utf8");
const fences = (name: string): Promise<m.Block[]> => comark().read(sample(name));
const empty: m.Block = { name: "", props: {}, children: [] };

async function fence(name: string, block: string): Promise<m.Block> {
  return (await fences(name)).find((one) => one.name === block) ?? empty;
}

function file(name: string, block: string): m.Block {
  return markdown({ name: block }).read(sample(name))[0] ?? empty;
}

async function page(name: string, schema: m.BlockSchema): Promise<m.Block> {
  return (await comark().read(sample(name), { whole: schema }))[0] ?? empty;
}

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

test("vitehub tutorial step: heading, prose, command with filename, and nested details", async () => {
  const result = m.safeParse(
    TutorialStep,
    await fence("vitehub-tutorial-step.md", "tutorial-step"),
  );

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    title: "Install and enable Channels",
    heading: "Install and enable Channels",
    install: {
      lang: "bash",
      meta: "pm [commands/install]",
      filename: "commands/install",
      value: "pnpm add @vite-hub/channels",
    },
    details: { summary: "How ViteHub finds Channel files" },
  });
  expect(result.output.body).toHaveLength(1);
});

const HeadingStep = m.block("step", {
  fragments: { title: m.heading(m.text(), { depth: 3 }), body: m.richText() },
});
const HeadingSteps = m.block("steps", {
  sections: ["steps"],
  props: { level: m.optional(m.number()) },
  fragments: { steps: m.array(HeadingStep) },
});

test("vitehub steps: one step per ### heading inside a fence", async () => {
  const result = m.safeParse(HeadingSteps, await fence("vitehub-steps.md", "steps"));

  expect(result.issues).toEqual([]);
  expect(result.output.steps?.map((step) => step.title)).toEqual(["Install", "Configure"]);
});

const SlotHero = m.block("markshape-hero", {
  slots: ["humans", "agents"],
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    lead: m.paragraph(m.text()),
    humans: m.code(),
    agents: m.code(),
  },
});

test("vitehub hero: named slots read in any order", async () => {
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

test("vitehub front matter: dotted keys and YAML numbers", () => {
  const result = m.safeParse(DocsFrontMatter, file("vitehub-frontmatter.md", "frontmatter"));

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    title: "AI Gateways",
    layout: "landing",
    "navigation.title": "Overview",
    "navigation.order": 1,
  });
});

// Nuxt docs (MDC)

const UButton = m.block("u-button", {
  props: { color: m.optional(m.string()), to: m.pipe(m.string(), m.url()) },
  fragments: { label: m.paragraph(m.text()) },
});

test("nuxt page hero: nested button inside slot and slot round-trip", async () => {
  const adapter = comark();
  const blocks = await adapter.read(sample("nuxt-page-hero.md"));
  const result = m.safeParse(UButton, blocks.find((b) => b.name === "u-button") ?? empty);

  expect(blocks[0]?.children).toHaveLength(3);
  expect(result).toMatchObject({
    success: true,
    output: { color: "neutral", to: "/en/getting-started/installation", label: "Get started" },
  });
  expect(adapter.write(blocks[0] ?? empty)).toContain("\n#title\n");
});

test("nuxt code group: every code block of a group", async () => {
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

test("nuxt component code: YAML list/object props, JSON Schema, and round-trip", async () => {
  const adapter = comark();
  const block = (await adapter.read(sample("nuxt-component-code.md"))).find(
    (b) => b.name === "component-code",
  );
  const result = m.safeParse(ComponentCode, block ?? empty);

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
  expect(m.toJsonSchema(ComponentCode)).toMatchObject({
    required: [],
    properties: {
      ignore: { type: "array", items: { type: "string" } },
      props: { type: "object" },
    },
  });
  expect(adapter.write(block ?? empty)).toContain("ignore:\n  - items\n  - ui.content\n");
});

test("nuxt inline badge: inline component label as text", async () => {
  const Badge = m.block("badge", {
    props: { color: m.optional(m.string()) },
    fragments: { label: m.pipe(m.paragraph(m.text()), m.maxLength(12)) },
  });
  const result = m.safeParse(Badge, await fence("nuxt-inline-badge.md", "badge"));

  expect(result.issues).toEqual([]);
  expect(result.output).toEqual({ color: "green", label: "New" });
});

test("nuxt front matter: nested Standard Schema issue path", () => {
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

// Landing site

const Operate = m.block("operate", {
  fragments: {
    eyebrow: m.optional(m.paragraph(m.text())),
    title: m.heading(m.text(), { depth: 2 }),
    description: m.optional(m.paragraph(m.text())),
    figures: m.list(m.richText()),
  },
});

test("landing section: eyebrow, title, description, and figures with or without eyebrow", async () => {
  const withEyebrow = m.safeParse(Operate, await fence("landing-section-eyebrow.md", "operate"));
  expect(withEyebrow).toEqual({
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

  const withoutEyebrow = m.safeParse(
    Operate,
    await fence("landing-section-no-eyebrow.md", "operate"),
  );
  expect(withoutEyebrow.issues).toEqual([]);
  expect(withoutEyebrow.output.description).toBe("One or two sentences.");
  expect(withoutEyebrow.output.eyebrow).toBeUndefined();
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

test("landing impact: nested cards and trailing note after cards", async () => {
  const result = m.safeParse(Impact, await fence("landing-impact.md", "impact"));

  expect(result.issues).toEqual([]);
  expect(result.output.cards).toEqual([
    { value: "40%", label: "Less time on each task." },
    { value: "3x", label: "More plans a week." },
  ]);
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

test("landing page: typed sections in order with link claimed before optional paragraph", async () => {
  const Page = m.block("page", {
    props: { title: m.string(), description: m.string() },
    fragments: { sections: m.array([Hero, Logos, Problem, Cta]) },
  });
  const result = m.safeParse(Page, await page("landing-page.md", Page));

  expect(result.issues).toEqual([]);
  expect(result.output.sections).toMatchObject([
    {
      block: "hero",
      title: "Plan work in one place",
      action: { href: "/contact", text: "Book a demo" },
    },
    { block: "logos", line: "Used by teams in 24 countries" },
    {
      block: "problem",
      eyebrow: "The problem",
      title: "Plans live in five tools",
      cards: [{ title: "No shared view" }],
    },
    {
      block: "cta",
      title: "See it with your own data",
      action: { href: "/contact", text: "Book a demo" },
    },
  ]);
  expect((result.output.sections?.[0] as { lead?: string } | undefined)?.lead).toBeUndefined();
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

test("landing feature: own list and nested block list", async () => {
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

test("landing product area: front matter, heading, and nested feature blocks", async () => {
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

test("landing logos: list of images as data", async () => {
  const WorksWith = m.block("works-with", {
    fragments: { title: m.paragraph(m.text()), logos: m.list(m.image()) },
  });
  const result = m.safeParse(WorksWith, await fence("landing-logos.md", "works-with"));

  expect(result.issues).toEqual([]);
  expect(result.output.logos).toEqual([
    { src: "/media/calendar.svg", alt: "Calendar" },
    { src: "/media/sheets.svg", alt: "Sheets" },
    { src: "/media/chat.svg", alt: "Chat" },
  ]);
});

test("landing hero buttons: array of link fragments", async () => {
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

test("landing skills: sub-headings grouping nested cards", async () => {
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

test("landing prompt: quote, tool list, free table, and closed rich text", async () => {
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

// MDX sites, written as Comark

const ListStep = m.block("step", {
  fragments: { text: m.paragraph(), code: m.optional(m.code()) },
});
const ListSteps = m.block("steps", {
  fragments: { steps: m.list(ListStep, { ordered: true }) },
});

test("starlight steps: code block inside ordered list step", async () => {
  const result = m.safeParse(ListSteps, await fence("starlight-steps.md", "steps"));

  expect(result.issues).toEqual([]);
  expect(result.output.steps).toHaveLength(2);
  expect(result.output.steps?.[0]?.code).toMatchObject({ lang: "ts" });
  expect(JSON.stringify(result.output)).toContain("YOUR_APP_ID");
});

test("starlight file tree: recursive list items", async () => {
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

test("mintlify response field: recursive nested fields at every depth", async () => {
  const result = m.safeParse(
    ResponseField,
    await fence("mintlify-response-field.md", "response-field"),
  );

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    name: "user",
    required: true,
    properties: {
      fields: [
        { name: "id" },
        { name: "address", properties: { fields: [{ name: "city", type: "string" }] } },
      ],
    },
  });
  expect(JSON.stringify(result.output)).not.toContain('"type":"block"');
});

test("mintlify steps: nested step blocks", async () => {
  const Step = m.block("step", { props: { title: m.string() }, fragments: { body: m.richText() } });
  const Steps = m.block("steps", {
    fragments: { steps: m.pipe(m.array(Step), m.minLength(1)) },
  });
  const result = m.safeParse(Steps, await fence("mintlify-steps.md", "steps"));

  expect(result.issues).toEqual([]);
  expect(
    result.output.steps?.map((step) => [step.title, step.body?.[0] && typeOf(step.body[0])]),
  ).toEqual([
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

test("fumadocs callout: props, prose, and code filename from title", async () => {
  const result = m.safeParse(Callout, await fence("fumadocs-callout.md", "callout"));

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    type: "warn",
    title: "Upgrading from v10?",
    code: { lang: "ts", meta: 'title="lib/source.ts"', filename: "lib/source.ts" },
  });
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

test("keep a changelog: nested heading sections for versions and change groups", () => {
  const Group = m.block("changes", {
    fragments: {
      type: m.heading(
        m.picklist(["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"]),
        { depth: 3 },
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

test("madr: front matter, title, and named Decision Outcome section", () => {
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
  expect(result.output).toMatchObject({
    status: "accepted",
    date: "2023-11-02",
    "decision-makers": ["Ada", "Lin"],
    tags: ["storage"],
    title: "Use SQLite for the job queue",
    outcome: { choice: 'Chosen option: "SQLite", because it needs no second service.' },
  });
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

test("github docs procedure: versions map, step text, and unexpected nested content", () => {
  const result = m.safeParse(Procedure, file("github-docs-procedure.md", "procedure"));

  expect(result.output).toMatchObject({
    versions: { fpt: "*", ghes: "*" },
    heading: "Creating a variable",
  });
  expect(result.output.steps).toHaveLength(4);
  expect(result.output.steps?.[0]).toContain("{% data variables.product.prodname_dotcom %}");
  expect(result.issues.map((issue) => [issue.code, issue.path])).toEqual([
    ["content-unexpected", ["steps", 2]],
    ["content-unexpected", ["steps", 3]],
  ]);
});

test("github docs alert: round-trip plain write and alert parsed as block", () => {
  const adapter = markdown({ name: "article" });
  const source = sample("github-docs-alert.md");
  const doc = file("github-docs-alert.md", "article");
  expect(adapter.write(doc)).toBe(source);

  const Note = m.block("note", { fragments: { body: m.richText() } });
  const Article = m.block("article", {
    fragments: {
      title: m.heading(m.text(), { depth: 2 }),
      note: Note,
      body: m.richText({ blocks: [] }),
    },
  });
  const result = m.safeParse(Article, doc);
  expect(result.issues).toEqual([]);
  expect(result.output.note?.body).toHaveLength(1);
});

const Task = m.block("task", {
  props: { checked: m.boolean() },
  fragments: { text: m.paragraph(m.text()) },
});
const Checklist = m.block("checklist", {
  fragments: { title: m.heading(m.text(), { depth: 2 }), tasks: m.list(Task) },
});

test("task list: checked state in output and through nodes", () => {
  const result = m.safeParse(Checklist, file("task-list.md", "checklist"));
  const [list] = result.success ? m.nodesOf(result.output, "tasks") : [];

  expect(result.issues).toEqual([]);
  expect(result.output.tasks).toEqual([
    { checked: true, text: "Update the changelog" },
    { checked: true, text: "Tag the release" },
    { checked: false, text: "Publish the package" },
  ]);
  expect(list && childrenOf(list).map(checkedOf)).toEqual([true, true, false]);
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

test("vite changelog: heading without HTML tags and list of scoped changes", () => {
  const result = m.safeParse(Release, file("vite-changelog.md", "release"));

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    title: "8.4.4 (2026-12-15)",
    group: "Bug Fixes",
    changes: [
      "css: keep the order of imported files (#21001)",
      "deps: update all non-major dependencies",
    ],
  });
});

const Guide = m.block("guide", {
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    lead: m.paragraph(),
    code: m.code({ lang: "js" }),
  },
});

test("vue docs: heading without {#id} and code filename/highlights", () => {
  const result = m.safeParse(Guide, file("vue-docs-heading-id.md", "guide"));

  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    title: "Reactivity Fundamentals",
    code: { lang: "js", meta: "[main.js] {1}", filename: "main.js", highlights: [1] },
  });
});

const skillProps = {
  name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lower case letters, digits and hyphens.")),
  description: m.pipe(m.string(), m.maxLength(1024)),
  license: m.optional(m.string()),
  metadata: z.record(z.string(), z.string()).optional(),
};

test("skill file: front matter metadata and folder-name file check", () => {
  const Skill = m.pipe(
    m.frontmatter(skillProps),
    m.check(
      (skill, { file: path }) => path?.split("/").at(-2) === skill.name,
      "Give the skill the name of its folder.",
    ),
  );
  const [block] = markdown({ name: "frontmatter" }).read(sample("skill.md"), {
    file: "skills/trail-notes/SKILL.md",
  });
  const result = m.safeParse(Skill, block ?? empty);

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

// Whole Comark page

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

test("comark page: front matter, prose, and nested components as one block", async () => {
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
  expect(result.output.tabs).toMatchObject({
    sync: "pm",
    items: [{ label: "pnpm", code: { lang: "bash" } }, { label: "npm" }],
  });
});

// Generative UI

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

test("json-render spec: every element prop is in the catalog", () => {
  const spec = JSON.parse(sample("json-render-spec.json")) as JsonRenderSpec;
  const described = Object.keys(toCatalog([TrailCard]).TrailCard?.props.properties ?? {});

  expect(described).toEqual(expect.arrayContaining(Object.keys(spec.elements.card?.props ?? {})));
  expect(jsonRender({ blocks: [TrailCard] }).errors(sample("json-render-spec.json"))).toEqual([]);
});

test("openui program: reads as the block and writes back as the fence", () => {
  const { program } = JSON.parse(sample("openui-program.json")) as { program: string[] };
  const [block] = openui({ blocks: [TrailCard] }).read(program.join("\n"));
  const result = m.safeParse(TrailCard, block ?? empty);

  expect(result.issues).toEqual([]);
  expect(result.success && m.write(TrailCard, result.output)).toBe(trailFence);
});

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
    const snippet = /```+md\n([\s\S]*?)\n```+$/.exec(m.prompt([schema]))?.[1] ?? "";
    const [block] = await comark().read(snippet);
    const result = m.safeParse(schema, block ?? empty);
    expect(
      result.issues.map((issue) => issue.message),
      name,
    ).toEqual([]);
  }
});
