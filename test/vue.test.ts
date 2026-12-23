import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import { checkRenderer } from "./render.ts";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { createSSRApp, defineComponent, h } from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import { renderToString } from "vue/server-renderer";
import { z } from "zod";
import * as m from "../src/index.ts";
import type { Node } from "../src/types.ts";
import { Nodes, propsOf } from "../src/vue.ts";
import { plain } from "./fixtures/nodes.ts";
import { TrailCard as TrailCardSchema } from "./fixtures/trail-card.ts";

const TrailCard = defineComponent(
  (props: { variant?: string }, { slots }) =>
    () =>
      h("article", { "data-variant": props.variant }, slots.default?.()),
  { name: "TrailCard", props: ["variant"] },
);
const render = async (of: readonly Node[]) =>
  plain(await renderToString(createSSRApp(Nodes, { of, components: { "trail-card": TrailCard } })));

checkRenderer(render);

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

test("propsOf maps atoms, Standard Schema, variants and defaults", () => {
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
});

test("propsOf merges runtime types across variant shapes without Vue prop warnings", async () => {
  const Metric = m.block(
    "metric",
    m.variant("kind", [
      { props: { kind: m.picklist(["text"]), value: m.string(), raw: m.bound() } },
      { props: { kind: m.picklist(["count"]), value: m.number(), raw: m.string() } },
    ]),
  );
  expect(propsOf(Metric)).toEqual({
    kind: { type: String, required: false },
    value: { type: [String, Number], required: false },
    raw: { type: null, required: false },
  });

  const warnings: string[] = [];
  const Comp = defineComponent({
    props: propsOf(Metric),
    setup(props) {
      return () => h("span", `${String(props.kind)}:${String(props.value)}`);
    },
  });
  for (const props of [
    { kind: "text", value: "hello", raw: 123 },
    { kind: "count", value: 42, raw: "ok" },
  ]) {
    const app = createSSRApp(Comp, props);
    app.config.warnHandler = (msg) => warnings.push(msg);
    await renderToString(app);
  }
  expect(warnings).toEqual([]);
});

test("variant strings survive Boolean casting in either shape order", async () => {
  const toggle = { props: { kind: m.picklist(["toggle"]), value: m.boolean() } };
  const text = { props: { kind: m.picklist(["text"]), value: m.string() } };
  for (const shapes of [
    [toggle, text],
    [text, toggle],
  ] as const) {
    const schema = m.block("field", m.variant("kind", [...shapes]));
    const Field = defineComponent({
      props: propsOf(schema),
      setup(props) {
        return () => h("span", String(props.value));
      },
    });
    for (const value of ["", "value"]) {
      const app = createSSRApp(Field, { kind: "text", value });
      expect(await renderToString(app)).toBe(`<span>${value}</span>`);
    }
  }
  expect(propsOf(m.block("flag", { props: { value: m.flag(m.string()) } })).value.type).toEqual([
    Boolean,
    String,
  ]);
});

test("variant props retain only agreed defaults", () => {
  const shape = (kind: string) => ({
    props: {
      kind: m.picklist([kind]),
      size: m.optional(m.string(), "compact"),
      label: m.optional(m.string(), kind),
    },
  });
  const schema = m.block("card", m.variant("kind", [shape("a"), shape("b")]));
  const options = propsOf(schema);
  expect(options.size).toHaveProperty("default", "compact");
  expect(options.label).not.toHaveProperty("default");
});
