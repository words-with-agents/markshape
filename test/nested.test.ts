// Addition 8 of SPEC.md's nested blocks: `child` and `children`, read through the Comark adapter,
// then written, described and drawn from the same schema.
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { render as renderSvelte } from "svelte/server";
import { expect, test } from "vite-plus/test";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { Nodes as ReactNodes } from "../src/react.ts";
import type { Props as ReactProps } from "../src/react.ts";
import { Nodes as VueNodes, propsOf } from "../src/vue.ts";
import { plain } from "./fixtures/nodes.ts";
import SvelteTabs from "./fixtures/RouteTabs.svelte";
import { paragraph, strong } from "./fixtures/trail-card.ts";

const tab = {
  description: "One route: its name, then what to expect.",
  props: { label: m.string() },
  fragments: { body: m.rest() },
};
const Tab = m.block("tab", tab);
const Tabs = m.block("tabs", {
  description: "Routes to pick from.",
  fragments: {
    title: m.heading(),
    lead: m.optional(m.child(Tab)),
    tabs: m.pipe(m.children(m.block("route", tab)), m.minLength(2)),
  },
  example: {
    title: "Routes",
    tabs: [
      { label: "Short", body: [paragraph("Two hours.")] },
      { label: "Long", body: [paragraph("Six hours.")] },
    ],
  },
});
type Routes = m.InferOutput<typeof Tabs>;

const adapter = comark();
const source = [
  "::tabs",
  "## Routes",
  "",
  ':::tab{label="Start here"}',
  "Park at the hut.",
  ":::",
  "",
  ':::route{label="Short"}',
  "Two **hours**.",
  ":::",
  "",
  ':::route{label="Long"}',
  "Six hours.",
  ":::",
  "::",
].join("\n");
const routes = {
  title: "Routes",
  lead: { label: "Start here", body: [paragraph("Park at the hut.")] },
  tabs: [
    { label: "Short", body: [paragraph("Two ", strong("hours"), ".")] },
    { label: "Long", body: [paragraph("Six hours.")] },
  ],
};

async function parse(markdown: string): Promise<m.Result<Routes>> {
  const [block] = await adapter.read(markdown);
  return m.safeParse(Tabs, block ?? { name: "tabs", props: {}, children: [] });
}

test("reads one nested block with `child` and every one with `children`", async () => {
  expect(await parse(source)).toEqual({ success: true, output: routes, issues: [], pending: [] });
});

test("tells a nested block's issue from its parent, with the path into the output", async () => {
  const wrong = source.replace('route{label="Long"}', 'route{labl="Long"}');
  const { issues, output } = await parse(wrong);

  expect(issues.map(({ code, path, message }) => [code, path, message])).toEqual([
    [
      "prop-missing",
      ["tabs", 1, "label"],
      'tabs "Routes", route 2, label: the prop is missing. Add it to the block.',
    ],
    [
      "prop-unknown",
      ["tabs", 1, "labl"],
      'tabs "Routes", route 2, labl: the block has no such prop. Did you mean `label`?',
    ],
  ]);
  // The valid ones stay, and the limit waits for a list that is whole.
  expect(output.tabs).toEqual([routes.tabs[0]]);
});

test("counts the nested blocks, and says what a missing one is and where it goes", async () => {
  const one = await parse('::tabs\n## Routes\n\n:::route{label="Short"}\nTwo hours.\n:::\n::');
  const Hero = m.block("hero", { fragments: { title: m.heading(), lead: m.child(Tab) } });
  const [hero] = await adapter.read("::hero\n## Marmot Ridge\n::");
  const [broken] = await adapter.read("::hero\n## Marmot Ridge\n\n:::tab\nGo early.\n:::\n::");

  expect(one.issues.map((issue) => issue.message)).toEqual([
    'tabs "Routes", tabs: it has 1 item and needs at least 2. Add 1 more.',
  ]);
  expect(m.safeParse(Hero, hero!).issues.map((issue) => issue.message)).toEqual([
    'hero "Marmot Ridge", lead: the tab block is missing. Add a nested tab block after the heading.',
  ]);
  const result = m.safeParse(Hero, broken!);
  expect(result.issues.map((issue) => issue.message)).toEqual([
    'hero "Marmot Ridge", tab, label: the prop is missing. Add it to the block.',
  ]);
  expect(result.output).toEqual({ title: "Marmot Ridge" });
});

test("holds a nested block a model is still writing as pending", async () => {
  const [block] = await adapter.read('::tabs\n## Routes\n\n:::route{label="Short"}\nTwo', {
    partial: true,
  });
  const result = m.safeParse(Tabs, block!, { partial: true });

  expect(result.issues).toEqual([]);
  expect(result.pending).toEqual(["tabs"]);
});

test("writes nested blocks back as fences one level deeper", async () => {
  const written = m.write(Tabs, routes);

  expect(written).toBe(source);
  expect((await parse(written)).output).toEqual(routes);
});

test("describes a nested block under its parent", () => {
  expect(m.library([Tabs]).prompt()).toBe(
    [
      "### `::tabs`",
      "Routes to pick from.",
      "Fragments: heading (`title`), optional nested `tab` block (`lead`), at least 2 nested `route` blocks (`tabs`).",
      "Inside it, each `::tab`:",
      "One route: its name, then what to expect.",
      "Props: `label` (text).",
      "Fragments: optional body (`body`).",
      "Inside it, each `::route`:",
      "One route: its name, then what to expect.",
      "Props: `label` (text).",
      "Fragments: optional body (`body`).",
      "```md",
      "::tabs",
      "## Routes",
      "",
      ':::route{label="Short"}',
      "Two hours.",
      ":::",
      "",
      ':::route{label="Long"}',
      "Six hours.",
      ":::",
      "::",
      "```",
    ].join("\n"),
  );
});

test("lists the props of each nested block under `$defs`", () => {
  const props = {
    description: "One route: its name, then what to expect.",
    type: "object",
    properties: { label: { type: "string" } },
    required: ["label"],
  };

  expect(m.toJsonSchema(Tabs)).toEqual({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "tabs",
    description: "Routes to pick from.",
    type: "object",
    properties: {},
    required: [],
    $defs: { tab: { title: "tab", ...props }, route: { title: "route", ...props } },
  });
});

const html =
  '<section><h2>Routes</h2><p>Start here</p><div data-label="Short"><p>Two <strong>hours</strong>.</p></div><div data-label="Long"><p>Six hours.</p></div></section>';

test("vue takes a nested block as an object prop and a list of them as an array", async () => {
  expect(propsOf(Tabs)).toEqual({
    title: { type: String, required: true },
    lead: { type: Object, required: false },
    tabs: { type: Array, required: true },
  });
  const Component = defineComponent({
    props: propsOf(Tabs),
    setup: (props) => () =>
      h("section", [
        h("h2", props.title),
        props.lead && h("p", props.lead.label),
        props.tabs.map((tab) =>
          h("div", { "data-label": tab.label }, h(VueNodes, { of: tab.body })),
        ),
      ]),
  });

  expect(plain(await renderToString(createSSRApp(Component, routes)))).toBe(html);
});

test("react draws the body of each nested block with `Nodes`", async () => {
  function Component({ title, lead, tabs }: ReactProps<Routes>): ReactNode {
    return createElement(
      "section",
      null,
      createElement("h2", null, title),
      lead && createElement("p", null, lead.label),
      ...tabs.map((tab) =>
        createElement(
          "div",
          { "data-label": tab.label },
          createElement(ReactNodes, { of: tab.body }),
        ),
      ),
    );
  }
  const result = await parse(source);

  expect(
    result.success && plain(renderToStaticMarkup(createElement(Component, result.output))),
  ).toBe(html);
});

test("svelte draws the body of each nested block with `Nodes`", () => {
  expect(plain(renderSvelte(SvelteTabs, { props: routes }).body)).toBe(html);
});
