import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { render as renderSvelte } from "svelte/server";
import { expect, test } from "vite-plus/test";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { Nodes as ReactNodes, type Props as ReactProps } from "../src/react.ts";
import { Nodes as VueNodes, propsOf } from "../src/vue.ts";
import { plain } from "./fixtures/nodes.ts";
import SvelteTabs from "./fixtures/RouteTabs.svelte";
import { paragraph, strong } from "./fixtures/trail-card.ts";

const tab = {
  description: "One route.",
  props: { label: m.string() },
  fragments: { body: m.richText() },
};
const Tab = m.block("tab", tab);
const Tabs = m.block("tabs", {
  description: "Routes.",
  fragments: {
    title: m.heading(),
    lead: m.optional(Tab),
    tabs: m.pipe(m.array(m.block("route", tab)), m.minLength(2)),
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

test("nested blocks parse, report parent paths, stream partial, write, prompt, and expose $defs", async () => {
  const [block] = await adapter.read(source);
  expect(m.safeParse(Tabs, block!)).toEqual({
    success: true,
    output: routes,
    issues: [],
    pending: [],
  });
  expect(m.write(Tabs, routes)).toBe(source);
  expect(m.prompt([Tabs])).toContain("Inside it, each `::route`:");
  expect(Object.keys(m.toJsonSchema(Tabs).$defs ?? {})).toEqual(["tab", "route"]);

  const [wrong] = await adapter.read(source.replace('route{label="Long"}', 'route{labl="Long"}'));
  const failed = m.safeParse(Tabs, wrong!);
  expect(failed.issues.map(({ code, path }) => [code, path])).toEqual([
    ["prop-unknown", ["tabs", 1, "labl"]],
    ["prop-missing", ["tabs", 1, "label"]],
  ]);

  const [open] = await adapter.read('::tabs\n## Routes\n\n:::route{label="Short"}\nTwo', {
    partial: true,
  });
  expect(m.safeParse(Tabs, open!, { partial: true })).toMatchObject({
    issues: [],
    pending: ["tabs"],
  });
});

test("a check gets the same list each time it reads it, and still stops at a key with an issue", async () => {
  const seen: string[] = [];
  const Leg = m.pipe(
    m.block("leg", {
      props: { km: m.number(), hut: m.string() },
      fragments: { body: m.richText() },
    }),
    m.check((leg) => leg.km < 20, "Split it.", { path: ["km"] }),
  );
  const Trip = m.pipe(
    m.block("trip", { props: { unit: m.string() }, fragments: { legs: m.array(Leg) } }),
    m.check((trip) => {
      seen.push(`same ${trip.legs === trip.legs} ${trip.legs.indexOf(trip.legs[1]!)}`);
      return trip.legs.flatMap((leg, i) =>
        i > 0 && trip.legs[i - 1]!.km > leg.km ? [{ path: ["legs", i, "km"] }] : [],
      );
    }, "Sort."),
    m.check((trip) => {
      for (const leg of trip.legs) seen.push(leg.hut);
      seen.push("not reached");
      return false;
    }, "Never."),
  );
  const [block] = await adapter.read(
    [
      '::trip{colour="red"}',
      ':::leg{km="30" hut="Refuge"}\nUp.\n:::',
      ':::leg{km="8"}\nDown.\n:::',
      ':::leg{km="9" hut="Cabane"}\nHome.\n:::',
      "::",
    ].join("\n"),
  );
  expect(m.safeParse(Trip, block!).issues.map(({ code, path }) => [code, ...path])).toEqual([
    ["prop-unknown", "colour"],
    ["prop-missing", "unit"],
    ["check", "legs", 0, "km"],
    ["prop-missing", "legs", 1, "hut"],
    ["check", "legs", 1, "km"],
  ]);
  expect(seen).toEqual(["same true 1", "Refuge"]);
});

test("Vue, React, and Svelte render nested blocks identically", async () => {
  const expected =
    '<section><h2>Routes</h2><p>Start here</p><div data-label="Short"><p>Two <strong>hours</strong>.</p></div><div data-label="Long"><p>Six hours.</p></div></section>';

  const VueComp = defineComponent({
    props: propsOf(Tabs),
    setup: (props) => () =>
      h("section", [
        h("h2", props.title),
        props.lead && h("p", props.lead.label),
        props.tabs.map((t) => h("div", { "data-label": t.label }, h(VueNodes, { of: t.body }))),
      ]),
  });
  expect(plain(await renderToString(createSSRApp(VueComp, routes)))).toBe(expected);

  const ReactComp = ({ title, lead, tabs }: ReactProps<Routes>): ReactNode =>
    createElement(
      "section",
      null,
      createElement("h2", null, title),
      lead && createElement("p", null, lead.label),
      ...tabs.map((t) =>
        createElement("div", { "data-label": t.label }, createElement(ReactNodes, { of: t.body })),
      ),
    );
  expect(plain(renderToStaticMarkup(createElement(ReactComp, routes as unknown as Routes)))).toBe(
    expected,
  );
  expect(plain(renderSvelte(SvelteTabs, { props: routes }).body)).toBe(expected);
});

test("heterogeneous array([Hero, Cta]) tags each item and recursive blocks resolve enclosing names", async () => {
  const Hero = m.block("hero", { fragments: { title: m.heading() } });
  const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
  const Page = m.block("page", { fragments: { sections: m.array([Hero, Cta]) } });
  const [page] = await adapter.read('::page\n:::hero\n# Hi\n:::\n\n:::cta{to="/go"}\n:::\n::');
  const parsed = m.safeParse(Page, page!);
  expect(parsed.output).toEqual({
    sections: [
      { block: "hero", title: "Hi" },
      { block: "cta", to: "/go" },
    ],
  });
  expect(m.write(Page, parsed.output as m.InferInput<typeof Page>)).toContain(":::cta");

  interface Entry {
    label: m.Nodes;
    children?: Entry[];
  }
  const Entry = m.block("entry", {
    fragments: { label: m.paragraph(), children: m.optional(m.list<Entry>("entry")) },
  });
  const [tree] = await adapter.read("::entry\nsrc\n\n- components\n  - Header\n::");
  expect(m.safeParse(Entry, tree!).output).toEqual({
    label: ["src"],
    children: [{ label: ["components"], children: [{ label: ["Header"] }] }],
  });
  const Bad = m.block("bad", { fragments: { kids: m.array("missing") } });
  expect(() => m.prompt([Bad])).toThrow(TypeError);
});

test("prompt describes array([Hero, Logos, Cta]) in any order and each nested block under the parent", () => {
  const Hero = m.block("hero", { fragments: { title: m.heading() } });
  const Logos = m.block("logos", { fragments: { items: m.list(m.text()) } });
  const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
  const Page = m.block("page", { fragments: { sections: m.array([Hero, Logos, Cta]) } });
  const out = m.prompt([Page]);
  expect(out).toContain("nested `hero`, `logos` or `cta` blocks, in any order");
  expect(out).toContain("Inside it, each `::hero`:");
  expect(out).toContain("Inside it, each `::logos`:");
  expect(out).toContain("Inside it, each `::cta`:");
});
