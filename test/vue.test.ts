import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import { checkRenderer } from "./render.ts";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import {
  createRenderer,
  createSSRApp,
  defineComponent,
  h,
  inject,
  nextTick,
  provide,
  reactive,
  ref,
  shallowRef,
  type Component,
  type Ref,
} from "vue";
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

// A page without a DOM: what Vue's own renderer does with old and new vnodes, on plain objects.
interface Host {
  tag: string;
  text: string;
  parent: Host | undefined;
  inside: Host[];
}
const host = (tag: string, text = ""): Host => ({ tag, text, parent: undefined, inside: [] });
const remove = (node: Host) => {
  node.parent?.inside.splice(node.parent.inside.indexOf(node), 1);
  node.parent = undefined;
};
const { createApp } = createRenderer<Host, Host>({
  createElement: (tag) => host(tag),
  createText: (text) => host("", text),
  createComment: () => host(""),
  setText: (node, text) => void (node.text = text),
  setElementText: (node, text) => void (node.inside = [host("", text)]),
  patchProp: () => {},
  parentNode: (node) => node.parent ?? null,
  nextSibling: (node) => node.parent?.inside[node.parent.inside.indexOf(node) + 1] ?? null,
  remove,
  insert(node, parent, anchor) {
    remove(node);
    parent.inside.splice(anchor ? parent.inside.indexOf(anchor) : parent.inside.length, 0, node);
    node.parent = parent;
  },
});
const htmlOf = ({ tag, text, inside }: Host): string => {
  const content = text + inside.map(htmlOf).join("");
  return tag ? `<${tag}>${content}</${tag}>` : content;
};
function mount(root: Component): () => string {
  const page = host("");
  createApp(root).mount(page);
  return () => htmlOf(page);
}

test("a list of nodes that changes shows what a new page would", async () => {
  const [a, b, c, d]: Node[] = [
    ["p", {}, "a"],
    ["p", {}, "b"],
    ["p", {}, "c"],
    ["trail-card", {}, ["p", {}, "d"]],
  ];
  const list: Node = ["ul", {}, ["li", {}, "e"]];
  const components = { "trail-card": TrailCard };
  const of = shallowRef<Node[]>([]);
  const page = mount(() => [
    h(Nodes, { of: of.value, components: { ...components } }),
    h(Nodes, { of: of.value }),
  ]);
  for (const next of [
    [a!, b!, c!],
    // `b` and `c` keep their place behind a node of another type, and the list grows.
    [list, b!, c!, d!],
    [d!, list, a!, a!, "text", b!],
    [c!, b!],
    [],
    [b!, d!, c!],
  ]) {
    of.value = next;
    await nextTick();
    expect(page()).toBe(
      mount(() => [h(Nodes, { of: next, components }), h(Nodes, { of: next })])(),
    );
  }
});

test("a node Vue keeps still shows a change of component, of injected value and of state", async () => {
  let clicks!: Ref<number>;
  const Card = defineComponent((_, { slots }) => {
    const theme = inject<Ref<string>>("theme");
    clicks = ref(0);
    return () => h("article", [`${theme?.value} ${clicks.value} `, slots.default?.()]);
  });
  const theme = ref("light");
  const card = shallowRef<Component>(Card);
  const of: Node[] = [["trail-card", {}, "Marmot Ridge"]];
  const page = mount({
    setup() {
      provide("theme", theme);
      return () => h(Nodes, { of, components: { "trail-card": card.value } });
    },
  });
  expect(page()).toBe("<article>light 0 Marmot Ridge</article>");
  theme.value = "dark";
  clicks.value++;
  await nextTick();
  expect(page()).toBe("<article>dark 1 Marmot Ridge</article>");
  card.value = () => h("aside");
  await nextTick();
  expect(page()).toBe("<aside></aside>");
});

test("a change deep inside a node of a deep ref is shown, each time", async () => {
  // SAFETY: a deep ref reads as what it holds. Vue's own type for one of a recursive tuple never ends.
  const of = ref<unknown>([["ul", {}, ["li", {}, ["p", {}, "a"]]]]) as { value: Node[] };
  const page = mount(() => h(Nodes, { of: of.value }));
  for (const text of ["b", "c"]) {
    // SAFETY: the list above holds these three levels.
    ((of.value[0]![2] as Node[])[2] as unknown as string[])[2] = text;
    await nextTick();
    expect(page()).toBe(`<ul><li>${text}</li></ul>`);
  }
});

test("reactive attributes update inside a plain node", async () => {
  const attrs = reactive({ as: undefined as string | undefined });
  const of: Node[] = [["blockquote", attrs, "Trail"]];
  const page = mount(() => h(Nodes, { of, components: { note: () => h("aside") } }));
  expect(page()).toBe("<blockquote>Trail</blockquote>");
  attrs.as = "note";
  await nextTick();
  expect(page()).toBe("<aside></aside>");
});

test("a kept slot uses the current components after its parent updates", async () => {
  const count = ref(0);
  const Card = defineComponent(
    (_, { slots }) =>
      () =>
        h("article", [String(count.value), slots.default?.()]),
  );
  const original = { "trail-card": Card, badge: () => h("strong") };
  const components = shallowRef(original);
  const of: Node[] = [["trail-card", {}, ["badge", {}]]];
  const page = mount(() => h(Nodes, { of, components: components.value }));
  components.value = { ...original };
  await nextTick();
  original.badge = () => h("aside");
  count.value++;
  await nextTick();
  expect(page()).toBe("<article>1<strong></strong></article>");
});
