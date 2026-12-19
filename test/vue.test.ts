import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { createSSRApp, defineComponent, h } from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import { renderToString } from "vue/server-renderer";
import { z } from "zod";
import * as m from "../src/index.ts";
import type { Node } from "../src/types.ts";
import { createMarkdownParser } from "comark";
import { Nodes, propsOf } from "../src/vue.ts";
import { nodes, plain } from "./fixtures/nodes.ts";
import { TrailCard as TrailCardSchema } from "./fixtures/trail-card.ts";

const TrailCard = defineComponent(
  (props: { variant?: string }, { slots }) =>
    () =>
      h("article", { "data-variant": props.variant }, slots.default?.()),
  { name: "TrailCard", props: ["variant"] },
);

async function render(of: readonly Node[]): Promise<string> {
  const app = createSSRApp(Nodes, { of, components: { "trail-card": TrailCard } });
  return plain(await renderToString(app));
}

for (const [name, { of, html }] of Object.entries(nodes)) {
  test(`renders ${name}`, async () => {
    expect(await render(of)).toBe(html);
  });
}

const fixtures = join(import.meta.dirname, "fixtures");
// The file a project keeps its inferred type in. It is not on disk, so the compiler reads it from here.
const types = join(fixtures, "trail.ts");
const typesSource = `import type { InferOutput } from "../../src/index.ts";
import type { TrailCard } from "./trail-card.ts";
export type Trail = InferOutput<typeof TrailCard>;`;

/** The script Vue's compiler writes for a single-file component that sits in `test/fixtures`. */
function compile(setup: string): string {
  const { descriptor } = parse(
    `<script setup lang="ts">\n${setup}\n</script>\n<template><h2>{{ title }}</h2></template>`,
    { filename: join(fixtures, "Card.vue") },
  );
  return compileScript(descriptor, {
    id: "card",
    inlineTemplate: true,
    fs: {
      fileExists: (file) => file === types || existsSync(file),
      readFile: (file) => (file === types ? typesSource : readFileSync(file, "utf8")),
    },
  }).content;
}

test("a single-file component cannot take an inferred type in defineProps", () => {
  // The compiler builds the runtime props from the type's syntax. It follows `Trail` to
  // `InferOutput`, a conditional type over `typeof TrailCard`, which only the type checker can work out.
  expect(() => compile('import type { Trail } from "./trail.ts";\ndefineProps<Trail>();')).toThrow(
    "Unresolvable type: TSConditionalType",
  );
  // A wrapper compiles, because the compiler does not look inside the type of one prop.
  expect(
    compile('import type { Trail } from "./trail.ts";\ndefineProps<{ trail: Trail }>();'),
  ).toMatch(/props: \{\s+trail: \{ type: null, required: true \}\s+\}/);
});

test("a single-file component takes its props from the schema with propsOf", () => {
  const script = compile(
    'import { propsOf } from "../../src/vue.ts";\nimport { TrailCard } from "./trail-card.ts";\ndefineProps(propsOf(TrailCard));',
  );

  expect(script).toContain("props: propsOf(TrailCard),");
  expect(script).toContain("_toDisplayString(_ctx.title)");
});

test("propsOf declares every prop and fragment but the rich text", () => {
  // Rich text is the slot as a fragment, and a list of nodes as a prop.
  expect(
    propsOf(m.block("card", { props: { title: m.richText(), note: m.optional(m.richText()) } })),
  ).toEqual({ title: { type: Array, required: true }, note: { type: Array, required: false } });
  expect(propsOf(m.block("post", { props: { tags: m.array(m.string()) }, fragments: {} }))).toEqual(
    {
      tags: { type: Array, required: true },
    },
  );
  expect(propsOf(TrailCardSchema)).toEqual({
    href: { type: String, required: false },
    variant: { type: String, required: false, default: "plain" },
    title: { type: String, required: true },
    stats: { type: Array, required: true },
  });

  const Hut = m.block("hut", {
    props: {
      beds: m.number(),
      open: m.optional(m.boolean(), false),
      tags: v.array(v.string()),
      links: z.array(z.object({ label: z.string() })),
      note: toStandardJsonSchema(v.optional(v.string())),
      // The component gets what the validator outputs, here a number.
      day: z.string().transform(Number).pipe(z.number()),
      until: z.string().nullable(),
    },
    fragments: {
      intro: m.paragraph(),
      photo: m.optional(m.image()),
      steps: m.optional(m.list(m.text()), []),
    },
  });
  const { steps, ...options } = propsOf(Hut) as Record<string, { default?: () => unknown }>;
  expect(options).toEqual({
    beds: { type: Number, required: true },
    open: { type: Boolean, required: false, default: false },
    tags: { type: null },
    links: { type: Array },
    note: { type: String },
    day: { type: Number },
    until: { type: null },
    intro: { type: Array, required: true },
    photo: { type: Object, required: false },
  });
  expect(steps?.default?.()).toEqual([]);
});

test("propsOf declares the keys of every variant, none of them required", () => {
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]), until: m.string() } },
      { props: { type: m.picklist(["tip"]) }, fragments: { title: m.heading() } },
    ]),
  );

  expect(propsOf(Notice)).toEqual({
    type: { type: String, required: false },
    until: { type: String, required: false },
    title: { type: String, required: false },
  });
});

test("shows raw HTML from a parsed page as text", async () => {
  const { nodes: of } = await createMarkdownParser()(
    "<div>raw</div>\n\n<!-- hidden -->\n\nHi <b>there</b>",
  );
  const html = await render(of);

  expect(html).toContain("&lt;div>raw&lt;/div>");
  expect(html).toContain("&lt;b>there&lt;/b>");
  expect(html).not.toMatch(/<(div|b)>|hidden/);
});
