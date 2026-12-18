import { readFileSync } from "node:fs";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { comark } from "../src/comark.ts";
import { fromDescription, toDescription, type BlockDescription } from "../src/description.ts";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import { TrailCard, marmotRidge } from "./fixtures/trail-card.ts";

const spec = JSON.parse(
  readFileSync(new URL("../spec/block-description.schema.json", import.meta.url), "utf8"),
) as Record<string, unknown>;
const valid = z.fromJSONSchema(spec as never);

function sample(name: string): string {
  return readFileSync(new URL(`corpus/${name}`, import.meta.url), "utf8");
}

/** The description as a tool that is not in this process gets it: JSON text. */
function wire(schema: m.BlockSchema): BlockDescription {
  return JSON.parse(JSON.stringify(toDescription(schema))) as BlockDescription;
}

function reads(schema: m.BlockSchema, block: m.Block): void {
  const rebuilt = fromDescription(wire(schema));
  const { success, output, issues } = m.safeParse(schema, block);
  const again = m.safeParse(rebuilt, block);

  expect(again.success).toBe(success);
  expect(again.issues.map((issue) => issue.message)).toEqual(issues.map((issue) => issue.message));
  expect(again.output).toEqual(output);
}

const Details = m.block("details", {
  props: { summary: m.string() },
  fragments: { body: m.richText() },
});
const Item = m.block("item", { fragments: { body: m.richText() } });
const TutorialStep = m.block("tutorial-step", {
  props: { title: m.string() },
  fragments: {
    heading: m.heading(m.text(), { depth: 2 }),
    install: m.code({ lang: "bash" }),
    details: m.optional(Details),
    body: m.richText(),
  },
});
const HeadingStep = m.block("step", {
  fragments: { title: m.heading(m.text(), { depth: 3 }), body: m.richText() },
});
const HeadingSteps = m.block("steps", {
  sections: ["steps"],
  props: { level: m.optional(m.number()) },
  fragments: { steps: m.array(HeadingStep) },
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
const Hero = m.block("hero", {
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    lead: m.optional(m.paragraph(m.text())),
    action: m.link(),
  },
});
const Logos = m.block("logos", { fragments: { line: m.paragraph(m.text()) } });
const Cta = m.block("cta", {
  fragments: { title: m.heading(m.text(), { depth: 2 }), action: m.link() },
});
const Page = m.block("page", {
  props: { title: m.string(), description: m.string() },
  fragments: { sections: m.array([Hero, Logos, Cta]) },
});
const Impact = m.block("impact", {
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    cards: m.pipe(
      m.array(
        m.block("impact-card", {
          fragments: { value: m.paragraph(m.text()), label: m.paragraph(m.text()) },
        }),
      ),
      m.minLength(1),
    ),
    note: m.optional(m.paragraph(m.text())),
  },
});
const DocsFrontMatter = m.frontmatter({
  title: m.string(),
  description: m.pipe(m.string(), m.maxLength(160)),
  layout: m.optional(m.picklist(["docs", "landing"])),
  "navigation.order": m.optional(m.number()),
});

test("a rebuilt schema reads the trail card and the corpus as the original does", async () => {
  reads(TrailCard, marmotRidge());
  const fence = async (file: string, name: string): Promise<m.Block> =>
    (await comark().read(sample(file))).find((block) => block.name === name) as m.Block;

  reads(TutorialStep, await fence("vitehub-tutorial-step.md", "tutorial-step"));
  reads(HeadingSteps, await fence("vitehub-steps.md", "steps"));
  reads(SlotHero, await fence("vitehub-hero-slots.md", "markshape-hero"));
  reads(Impact, await fence("landing-impact.md", "impact"));
  const [whole] = await comark().read(sample("landing-page.md"), { whole: Page });
  reads(Page, whole as m.Block);
  const [file] = markdown({ name: "frontmatter" }).read(sample("vitehub-frontmatter.md"));
  reads(DocsFrontMatter, file as m.Block);
});

// Every atom, a variant, labels and limits: the rebuilt schema describes itself as the original did.
const Everything = m.block("everything", {
  title: "Everything",
  description: "One of each.",
  props: {
    name: m.pipe(
      m.string(),
      m.meta({ title: "Name", placeholder: "Ada" }),
      m.minLength(2),
      m.regex(/^[A-Z]/, "Start with a capital.", { id: "capital" }),
    ),
    count: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1), m.maxValue(9)), 3),
    on: m.optional(m.boolean()),
    kind: m.picklist(["a", "b"]),
    log: m.optional(m.flag(m.picklist(["x", "y"]))),
    author: m.optional(m.bound(m.string())),
    tags: m.optional(m.array(m.string())),
    to: m.optional(m.pipe(m.string(), m.url())),
    note: m.optional(m.richText()),
  },
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    intro: m.paragraph(),
    stats: m.pipe(
      m.list(m.entry({ label: m.text(), value: m.richText() }, { separator: "=" })),
      m.maxLength(4),
    ),
    steps: m.list(Item, { ordered: true }),
    grid: m.table({ name: m.text() }, { rest: m.text() }),
    snippet: m.optional(m.code({ lang: ["ts", "js"] })),
    cover: m.optional(m.image()),
    more: m.optional(m.quote()),
    items: m.array(Details),
    free: m.pipe(
      m.richText({ blocks: ["details"] }),
      m.maxWords(50),
      m.missing("Write more.", { id: "more" }),
    ),
  },
  example: {
    name: "Ada",
    kind: "a",
    title: "Hi",
    intro: [],
    stats: [],
    steps: [],
    grid: { headers: [], rows: [] },
    items: [],
    free: [],
  },
});
test("a description of every atom survives JSON and rebuilds the same schema", () => {
  const description = wire(Everything);

  expect(description.markshape).toBe(0);
  expect(description.partial).toBeUndefined();
  expect(Object.keys(description.blocks ?? {}).sort()).toEqual(["details", "item"]);
  expect(wire(fromDescription(description))).toEqual(description);
});

test("a variant and its shapes are described by shape", () => {
  const Alert = m.block(
    "alert",
    m.variant("type", [
      { props: { type: m.picklist(["note"]) }, fragments: { body: m.richText() } },
      m.pipe(
        { props: { type: m.picklist(["warn"]), code: m.number() }, fragments: {} },
        m.check(() => true, "Fix it.", { id: "ok" }),
      ),
    ]),
  );
  const description = wire(Alert);

  expect(description.variant?.shapes).toHaveLength(2);
  expect(description.partial).toBe(true);
  // The check is not data, so the rebuilt shape has none.
  const { partial: _, ...rest } = description;
  const [first, second] = rest.variant?.shapes ?? [];
  const { pipe: __, ...plain } = second ?? {};
  expect(wire(fromDescription(description))).toEqual({
    ...rest,
    variant: { key: "type", shapes: [first, plain] },
  });
});

test("a check is named and not rebuilt, and a validator of another library is partial", () => {
  const Page = m.pipe(
    m.block("page", {
      props: {
        id: z.string(),
        tags: toStandardJsonSchema(v.optional(v.array(v.string()))),
        since: z.date(),
      },
    }),
    m.check(() => false, "Never.", { id: "never" }),
  );
  const description = wire(Page);

  expect(description.partial).toBe(true);
  expect(description.pipe).toEqual([{ type: "check", fix: "Never.", id: "never" }]);
  expect(description.props).toMatchObject({
    id: { type: "standard", required: true, jsonSchema: { type: "string" } },
    tags: { type: "standard", required: false },
    since: { type: "standard", required: true },
  });
  const rebuilt = fromDescription(description);
  expect(rebuilt.pipe).toBeUndefined();
  expect(
    m.safeParse(rebuilt, { name: "page", props: { id: "a", since: 1 }, children: [] }).success,
  ).toBe(true);
  expect(m.safeParse(rebuilt, { name: "page", props: {}, children: [] }).success).toBe(false);
});

test("a block that holds itself is described by the name of the block", async () => {
  const Entry = m.block("entry", {
    fragments: {
      label: m.paragraph(),
      children: m.optional(m.list("entry")),
      more: m.array("entry"),
    },
  });
  const description = wire(Entry);

  expect(description.fragments?.children).toMatchObject({ part: { type: "block", ref: "entry" } });
  expect(description.fragments?.more).toMatchObject({ type: "array", ref: "entry" });
  expect(description.blocks).toBeUndefined();
  expect(wire(fromDescription(description))).toEqual(description);
  const source = "::entry\nsrc\n\n- components\n  - Header\n::";
  const [read] = await comark().read(source);
  reads(Entry, read as m.Block);
});

test("a nested block the description does not hold is a TypeError that names the fix", () => {
  const description = wire(Impact);
  delete description.blocks;

  expect(() => fromDescription(description)).toThrow(/nested block "impact-card".*Add it/);
});

test("every description above validates against the shipped JSON Schema", () => {
  for (const schema of [
    TrailCard,
    TutorialStep,
    HeadingSteps,
    SlotHero,
    Page,
    Impact,
    DocsFrontMatter,
    Everything,
  ]) {
    expect(valid.safeParse(wire(schema)).success, schema.name).toBe(true);
  }
  expect(valid.safeParse({ markshape: 0 }).success).toBe(false);
  expect(valid.safeParse({ markshape: 1, name: "a" }).success).toBe(false);
});
