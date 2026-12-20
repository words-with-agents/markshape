import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import { createMarkdownParser } from "comark";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { createSSRApp, defineComponent, h } from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import { renderToString } from "vue/server-renderer";
import { z } from "zod";
import * as m from "../src/index.ts";
import type { Node } from "../src/types.ts";
import { Nodes, propsOf } from "../src/vue.ts";
import { nodes, plain } from "./fixtures/nodes.ts";
import { TrailCard as TrailCardSchema } from "./fixtures/trail-card.ts";

const TrailCard = defineComponent(
  (props: { variant?: string }, { slots }) =>
    () =>
      h("article", { "data-variant": props.variant }, slots.default?.()),
  { name: "TrailCard", props: ["variant"] },
);
const render = async (of: readonly Node[]) =>
  plain(await renderToString(createSSRApp(Nodes, { of, components: { "trail-card": TrailCard } })));

test.each(Object.entries(nodes))("renders %s", async (_, { of, html }) => {
  expect(await render(of)).toBe(html);
});

test("SFC compiler rejects defineProps<InferOutput> and accepts defineProps(propsOf(...))", () => {
  const fixtures = join(import.meta.dirname, "fixtures");
  const types = join(fixtures, "trail.ts");
  const typesSource = `import type { InferOutput } from "../../src/index.ts";\nimport type { TrailCard } from "./trail-card.ts";\nexport type Trail = InferOutput<typeof TrailCard>;`;
  const compile = (setup: string) =>
    compileScript(
      parse(
        `<script setup lang="ts">\n${setup}\n</script>\n<template><h2>{{ title }}</h2></template>`,
        { filename: join(fixtures, "Card.vue") },
      ).descriptor,
      {
        id: "card",
        inlineTemplate: true,
        fs: {
          fileExists: (f) => f === types || existsSync(f),
          readFile: (f) => (f === types ? typesSource : readFileSync(f, "utf8")),
        },
      },
    ).content;

  expect(() => compile('import type { Trail } from "./trail.ts";\ndefineProps<Trail>();')).toThrow(
    "Unresolvable type: TSConditionalType",
  );
  expect(
    compile(
      'import { propsOf } from "../../src/vue.ts";\nimport { TrailCard } from "./trail-card.ts";\ndefineProps(propsOf(TrailCard));',
    ),
  ).toContain("props: propsOf(TrailCard),");
});

test("propsOf maps atoms, Standard Schema, variants, defaults, and escapes raw HTML", async () => {
  expect(propsOf(TrailCardSchema)).toEqual({
    href: { type: String, required: false },
    variant: { type: String, required: false, default: "plain" },
    title: { type: String, required: true },
    stats: { type: Array, required: true },
  });
  const Hut = m.block("hut", {
    props: {
      beds: m.number(),
      tags: v.array(v.string()),
      links: z.array(z.object({ label: z.string() })),
      note: toStandardJsonSchema(v.optional(v.string())),
    },
    fragments: { steps: m.optional(m.list(m.text()), []) },
  });
  const { steps, ...rest } = propsOf(Hut) as Record<string, { default?: () => unknown }>;
  expect(rest).toEqual({
    beds: { type: Number, required: true },
    tags: { type: null },
    links: { type: Array },
    note: { type: String },
  });
  expect(steps?.default?.()).toEqual([]);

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

  const { nodes: of } = await createMarkdownParser()(
    "<div>raw</div>\n\n<!-- hidden -->\n\nHi <b>there</b>",
  );
  expect(await render(of)).toContain("&lt;div>raw&lt;/div>");
});
