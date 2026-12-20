// Real-world Markdown samples in `test/corpus/` exercised against markshape schemas.
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { jsonRender, toCatalog } from "../src/json-render.ts";
import { markdown } from "../src/markdown.ts";
import { checkedOf, childrenOf } from "../src/nodes.ts";
import { openui } from "../src/openui.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

const sample = (name: string): string =>
  readFileSync(new URL(`corpus/${name}`, import.meta.url), "utf8");
const fence = async (file: string, name: string): Promise<m.Block> =>
  (await comark().read(sample(file))).find((b) => b.name === name)!;

test("vitehub and nuxt corpus fences: steps, slots, code groups, yaml props, and inline badges", async () => {
  const Details = m.block("details", { props: { summary: m.string() } });
  const TutorialStep = m.block("tutorial-step", {
    props: { title: m.string() },
    fragments: {
      heading: m.heading(m.text(), { depth: 2 }),
      install: m.code({ lang: "bash" }),
      details: m.optional(Details),
      body: m.richText(),
    },
  });
  const step = m.safeParse(TutorialStep, await fence("vitehub-tutorial-step.md", "tutorial-step"));
  expect(step.issues).toEqual([]);
  expect(step.output.install?.filename).toBe("commands/install");

  const HeadingSteps = m.block("steps", {
    sections: ["steps"],
    props: { level: m.optional(m.number()) },
    fragments: {
      steps: m.array(
        m.block("step", {
          fragments: { title: m.heading(m.text(), { depth: 3 }), body: m.richText() },
        }),
      ),
    },
  });
  expect(
    m
      .safeParse(HeadingSteps, await fence("vitehub-steps.md", "steps"))
      .output.steps?.map((s) => s.title),
  ).toEqual(["Install", "Configure"]);

  const SlotHero = m.block("markshape-hero", {
    slots: ["humans", "agents"],
    fragments: {
      title: m.heading(m.text(), { depth: 1 }),
      lead: m.paragraph(m.text()),
      humans: m.code(),
      agents: m.code(),
    },
  });
  expect(
    m.safeParse(SlotHero, await fence("vitehub-hero-slots.md", "markshape-hero")).output.humans
      ?.value,
  ).toBe("pnpm add markshape");

  const CodeGroup = m.block("code-group", {
    props: { sync: m.optional(m.string()) },
    fragments: { files: m.array(m.code({ lang: "bash" })) },
  });
  expect(
    m.safeParse(CodeGroup, await fence("nuxt-code-group.md", "code-group")).output.files,
  ).toHaveLength(3);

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
  expect(
    m.safeParse(ComponentCode, await fence("nuxt-component-code.md", "component-code")).success,
  ).toBe(true);
});

test("landing page, recursive response fields, changelog sections, and alert procedures", async () => {
  const Operate = m.block("operate", {
    fragments: {
      eyebrow: m.optional(m.paragraph(m.text())),
      title: m.heading(m.text(), { depth: 2 }),
      description: m.optional(m.paragraph(m.text())),
      figures: m.list(m.richText()),
    },
  });
  const noEyebrow = m.safeParse(Operate, await fence("landing-section-no-eyebrow.md", "operate"));
  expect(noEyebrow.output.eyebrow).toBeUndefined();
  expect(noEyebrow.output).toMatchObject({ description: "One or two sentences." });

  interface Field {
    name: string;
    type: string;
    body: m.RichText;
    children?: Field[];
  }
  const Expandable = m.block("expandable", {
    props: { title: m.string() },
    fragments: { fields: m.array<Field>("response-field") },
  });
  const ResponseField = m.block("response-field", {
    props: { name: m.string(), type: m.string(), required: m.optional(m.boolean()) },
    fragments: { children: m.optional(Expandable), body: m.richText() },
  });
  const rf = m.safeParse(
    ResponseField,
    await fence("mintlify-response-field.md", "response-field"),
  );
  expect(rf.issues).toEqual([]);
  expect(rf.output.children?.fields?.[0]?.name).toBe("id");

  const Group = m.block("group", {
    fragments: { kind: m.heading(m.text(), { depth: 3 }), items: m.list(m.richText()) },
  });
  const Version = m.block("version", {
    sections: ["groups"],
    fragments: { title: m.heading(m.text(), { depth: 2 }), groups: m.array(Group) },
  });
  const Changelog = m.block("changelog", {
    sections: ["versions"],
    fragments: {
      title: m.heading(m.text(), { depth: 1 }),
      versions: m.array(Version),
      body: m.richText(),
    },
  });
  const [cl] = markdown({ name: "changelog" }).read(sample("keep-a-changelog.md"));
  expect(m.safeParse(Changelog, cl!).output.versions?.length).toBeGreaterThan(0);

  const Note = m.block("note", { fragments: { body: m.richText() } });
  const Step = m.block("step", {
    fragments: { title: m.paragraph(m.text()), note: m.optional(Note), body: m.richText() },
  });
  const Procedure = m.block("procedure", {
    loose: true,
    fragments: { title: m.heading(m.text(), { depth: 2 }), steps: m.list(Step, { ordered: true }) },
  });
  const [proc] = markdown({ name: "procedure" }).read(sample("github-docs-procedure.md"));
  const procRes = m.safeParse(Procedure, proc!);
  expect(procRes.issues).toEqual([]);
  expect(procRes.output.steps?.some((s) => s.note !== undefined)).toBe(true);
});

test("corpus json-render spec and openui program read cleanly through adapters", () => {
  const jr = jsonRender({ blocks: [TrailCard] });
  expect(Object.keys(toCatalog([TrailCard]))).toContain("TrailCard");
  expect(m.safeParse(TrailCard, jr.read(sample("json-render-spec.json"))[0]!).success).toBe(true);

  const { program } = JSON.parse(sample("openui-program.json")) as { program: string[] };
  const oui = openui({ blocks: [TrailCard] });
  expect(m.safeParse(TrailCard, oui.read(program.join("\n"))[0]!).success).toBe(true);
});

const Task = m.block("task", {
  props: { checked: m.boolean() },
  fragments: { text: m.paragraph(m.text()) },
});
const Checklist = m.block("checklist", {
  fragments: { title: m.heading(m.text(), { depth: 2 }), tasks: m.list(Task) },
});

test("task list: checked state in output and through nodes", () => {
  const result = m.safeParse(
    Checklist,
    markdown({ name: "checklist" }).read(sample("task-list.md"))[0]!,
  );
  const [list] = result.success ? m.nodesOf(result.output, "tasks") : [];

  expect(result.issues).toEqual([]);
  expect(result.output.tasks).toEqual([
    { checked: true, text: "Update the changelog" },
    { checked: true, text: "Tag the release" },
    { checked: false, text: "Publish the package" },
  ]);
  expect(list && childrenOf(list).map(checkedOf)).toEqual([true, true, false]);
});
