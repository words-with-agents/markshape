// The corpus: Markdown as real sites write it, in `corpus/`. Each sample keeps the structure
// of its source (ViteHub and Nuxt docs, a landing site, Starlight, Mintlify, Fumadocs, GitHub Docs,
// Keep a Changelog, MADR, a skill file, json-render and OpenUI) with the prose cut short.
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
function sample(name: string): string {
  return readFileSync(new URL(`corpus/${name}`, import.meta.url), "utf8");
}

// Each row checks the part that makes this sample different. A successful parse
// also checks every required fragment, including the ones outside that path.
function sampleCase(
  file: string,
  schema: m.BlockSchema,
  path: string | string[],
  value: unknown,
  mode: "fence" | "page" | "markdown" = "fence",
) {
  test(file, async () => {
    const source = sample(file + ".md");
    const blocks =
      mode === "markdown"
        ? markdown({ name: schema.name }).read(source)
        : await comark().read(source, mode === "page" ? { whole: schema } : {});
    const block = blocks.find((b) => b.name === schema.name);
    expect(block).toBeDefined();
    const result = m.safeParse(schema, block!);
    expect(result.issues).toEqual([]);
    expect(result.output).toHaveProperty(path, value);
  });
}
const title = m.heading();
const line = m.paragraph(m.text());
const body = m.richText();
const code = m.code();
const label = m.string();
const step = m.block("step", { fragments: { title: m.heading(m.text(), { depth: 3 }), body } });
const steps = m.block("steps", {
  loose: true,
  sections: ["items"],
  fragments: { items: m.array(step) },
});
sampleCase("vitehub-steps", steps, "items.1.title", "Configure");
sampleCase(
  "vitehub-tutorial-step",
  m.block("tutorial-step", { loose: true, fragments: { code, body } }),
  "code.filename",
  "commands/install",
);
sampleCase(
  "vitehub-hero-slots",
  m.block("markshape-hero", {
    slots: ["humans", "agents"],
    fragments: { humans: code, agents: code, body },
  }),
  "humans.lang",
  "sh",
);
sampleCase(
  "vitehub-frontmatter",
  m.frontmatter({ "navigation.order": m.number(), description: body }, { loose: true }),
  ["navigation.order"],
  1,
  "markdown",
);
sampleCase(
  "nuxt-code-group",
  m.block("code-group", { props: { sync: label }, fragments: { files: m.array(code) } }),
  "files.2.filename",
  "npm",
);
sampleCase(
  "nuxt-component-code",
  m.block("component-code", {
    loose: true,
    props: { ignore: m.array(label), props: z.record(z.string(), z.unknown()) },
  }),
  "ignore.1",
  "ui.content",
);
sampleCase(
  "nuxt-inline-badge",
  m.block("badge", { props: { color: label }, fragments: { label: line } }),
  "label",
  "New",
);
const button = m.block("u-button", { props: { to: label, color: label } });
sampleCase(
  "nuxt-page-hero",
  m.block("u-page-hero", {
    slots: ["title", "description", "links"],
    fragments: { title: line, description: line, links: button },
  }),
  "links.color",
  "neutral",
);
const Operate = m.block("operate", {
  fragments: {
    eyebrow: m.optional(m.paragraph(m.text())),
    title: m.heading(m.text(), { depth: 2 }),
    description: m.optional(m.paragraph(m.text())),
    figures: m.list(m.richText()),
  },
});

for (const suffix of ["eyebrow", "no-eyebrow"])
  sampleCase("landing-section-" + suffix, Operate, "description", "One or two sentences.");
const card = m.block("impact-card", { fragments: { value: line, label: line } });
sampleCase(
  "landing-impact",
  m.block("impact", { fragments: { intro: line, title, cards: m.array(card), note: line } }),
  "note",
  "Figures from a sample of teams.",
);
const feature = m.block("feature", {
  props: { planned: m.optional(m.boolean()) },
  fragments: { title, list: m.list(m.text()), body },
});
sampleCase("landing-feature", feature, "list.0", "Week and month views");
sampleCase(
  "landing-product-area",
  m.block("area", { loose: true, fragments: { features: m.array(feature), body } }),
  "features.1.planned",
  true,
  "page",
);
const sections = ["hero", "logos", "problem", "cta"].map((name) => m.block(name, {}));
sampleCase(
  "landing-page",
  m.block("page", { loose: true, fragments: { sections: m.array(sections) } }),
  "sections.2.block",
  "problem",
  "page",
);
sampleCase(
  "landing-logos",
  m.block("works-with", { fragments: { line, logos: m.list(m.image()) } }),
  "logos.1.alt",
  "Sheets",
);
sampleCase(
  "landing-hero-buttons",
  m.block("hero", { fragments: { title, line, buttons: m.array(m.link()) } }),
  "buttons.1.href",
  "#how",
);
sampleCase(
  "landing-prompt",
  m.block("prompt", { fragments: { title, quote: m.quote(), tools: m.list(m.text()), body } }),
  "tools.0",
  "tasks.search",
);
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

sampleCase("landing-skills-groups", Skills, "groups.1.cards.0.title", "Weekly summary");
const listStep = m.block("step", { fragments: { line, code: m.optional(code) } });
sampleCase(
  "starlight-steps",
  m.block("steps", { fragments: { items: m.list(listStep) } }),
  "items.0.code.lang",
  "ts",
);
const Entry = m.block("entry", {
  fragments: { label: m.paragraph(), children: m.optional(m.list("entry")) },
});
const FileTree = m.block("file-tree", { fragments: { tree: m.list(Entry) } });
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

sampleCase("starlight-file-tree", FileTree, "tree.0.children.0.label.0", "components");
sampleCase(
  "mintlify-response-field",
  ResponseField,
  "properties.fields.1.properties.fields.0.name",
  "city",
);
const item = m.block("step", {
  props: { title: label },
  fragments: { code: m.optional(code), body },
});
sampleCase(
  "mintlify-steps",
  m.block("steps", { fragments: { steps: m.array(item) } }),
  "steps.0.code.lang",
  "bash",
);
sampleCase(
  "fumadocs-callout",
  m.block("callout", { loose: true, fragments: { code, body } }),
  "code.filename",
  "lib/source.ts",
);
const version = m.block("version", {
  fragments: { title: m.heading(m.text(), { depth: 2 }), body },
});
sampleCase(
  "keep-a-changelog",
  m.block("changelog", { sections: ["versions"], fragments: { versions: m.array(version), body } }),
  "versions.1.title",
  expect.stringContaining("1.1.0"),
  "markdown",
);
const adrProps = {
  status: m.picklist(["proposed", "accepted", "rejected", "deprecated", "superseded"]),
  date: m.pipe(m.string(), m.regex(/^\d{4}-\d{2}-\d{2}$/, "Write the date as YYYY-MM-DD.")),
  "decision-makers": z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
};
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

sampleCase("madr", Adr, "outcome.choice", expect.stringContaining("SQLite"), "markdown");
const Task = m.block("task", {
  props: { checked: m.boolean() },
  fragments: { text: m.paragraph(m.text()) },
});
const Tasks = m.block("checklist", {
  fragments: { title: m.heading(m.text(), { depth: 2 }), tasks: m.list(Task) },
});

sampleCase("task-list", Tasks, "tasks.2.checked", false, "markdown");
const article = m.block("article", { fragments: { title, body } });
sampleCase("vite-changelog", article, "title", "8.4.4 (2026-12-15)", "markdown");
sampleCase(
  "vue-docs-heading-id",
  m.block("guide", { fragments: { title, code, body } }),
  "title",
  "Reactivity Fundamentals",
  "markdown",
);
const tabs = m.block("tabs", {
  props: { sync: label },
  fragments: { items: m.array(m.block("tabs-item", { loose: true, props: { label } })) },
});
sampleCase(
  "comark-page",
  m.block("page", { loose: true, fragments: { tabs, body } }),
  "tabs.items.1.label",
  "npm",
  "page",
);
function file(name: string, block: string): m.Block {
  const [read] = markdown({ name: block }).read(sample(name));
  return read ?? { name: "", props: {}, children: [] };
}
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
const skillProps = {
  name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lower case letters, digits and hyphens.")),
  description: m.pipe(m.string(), m.maxLength(1024)),
  license: m.optional(m.string()),
  metadata: z.record(z.string(), z.string()).optional(),
};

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
