// `markshape/json-render`: block schemas as catalog entries, and a spec read as the block its
// Markdown would give. The spec is the plain JSON json-render documents, so no package of theirs is loaded.
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import { jsonRender, toCatalog } from "../src/json-render.ts";
import { TrailCard, paragraph } from "./fixtures/trail-card.ts";
interface Spec {
  root: string;
  elements: Record<
    string,
    {
      type: string;
      props: Record<string, unknown>;
      children: string[];
      slots?: Record<string, string[]>;
    }
  >;
  state?: Record<string, unknown>;
}

function trailSpec(): Spec {
  return JSON.parse(
    readFileSync(new URL("corpus/json-render-spec.json", import.meta.url), "utf8"),
  ) as Spec;
}

const empty: m.Block = { name: "", props: {}, children: [] };
const adapter = jsonRender({ blocks: [TrailCard] });

test("a spec reads as the block its Markdown would give", () => {
  const blocks = adapter.read(JSON.stringify(trailSpec()));
  expect(adapter.errors(JSON.stringify(trailSpec()))).toEqual([]);

  const result = m.safeParse(TrailCard, blocks[0] ?? empty);
  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({ title: "Marmot Ridge", body: [paragraph("Bring water.")] });
  expect(JSON.parse(adapter.write(blocks[0]!))).toEqual(trailSpec());
});

test("Zod reads a catalog entry's props, which is how they reach defineCatalog", () => {
  const props = z.fromJSONSchema(toCatalog([TrailCard]).TrailCard?.props as never);

  // Zod reads `uri-reference` as a whole URL, so the path the spec links to would not pass.
  const written = { ...trailSpec().elements.card?.props, href: "https://example.com/marmot-ridge" };
  expect(props.safeParse(written).success).toBe(true);
  expect(props.safeParse({ title: "Marmot Ridge", stats: [] }).success).toBe(false);
});

const Route = m.block("route", {
  title: "Route",
  props: {
    label: m.pipe(m.string(), m.meta({ title: "Tab label", placeholder: "North face" })),
    note: m.optional(m.richText()),
    owner: m.optional(m.bound(m.string())),
  },
  fragments: { steps: m.list(m.text(), { ordered: true }), source: m.optional(m.code()) },
});
const Aside = m.block("aside", {});
const Summary = m.block("summary", { fragments: { title: m.heading() } });
const Tabs = m.block("tabs", {
  props: { sync: m.optional(m.string()) },
  fragments: {
    lead: m.optional(Summary),
    routes: m.pipe(m.array(Route), m.minLength(1)),
    body: m.richText({ blocks: ["aside"] }),
  },
});
const tabs = jsonRender({ blocks: [Tabs, Aside] });

const tabsSpec: Spec = {
  root: "tabs",
  elements: {
    tabs: {
      type: "Tabs",
      props: { sync: "pm" },
      children: ["intro", "extra"],
      slots: { routes: ["north", "south"] },
    },
    intro: {
      type: "Markdown",
      props: { content: "Pick a face.\n\n> Check the weather." },
      children: [],
    },
    extra: { type: "Aside", props: {}, children: ["tip"] },
    tip: { type: "Markdown", props: { content: "Carry a map." }, children: [] },
    north: {
      type: "Route",
      props: {
        label: "North",
        note: "Open in *July*",
        owner: { $state: "/team/lead" },
        steps: ["Start at the hut", "Follow the cairns"],
        source: { lang: "gpx", value: "<gpx />" },
      },
      children: [],
    },
    south: { type: "Route", props: { label: "South", steps: ["Cross the bridge"] }, children: [] },
  },
  state: { team: { lead: "Ada" } },
};

test("nested blocks are named slots, the body is children, and every block is returned", () => {
  const blocks = tabs.read(JSON.stringify(tabsSpec));

  expect(blocks.map((block) => [block.name, block.props.id])).toEqual([
    ["tabs", "tabs"],
    ["route", "north"],
    ["route", "south"],
    ["aside", "extra"],
  ]);
  expect(blocks[1]?.bound).toEqual({ owner: "team.lead" });
  const result = m.safeParse(Tabs, blocks[0] ?? empty);
  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    routes: [{ label: "North", owner: "Ada" }, { label: "South" }],
  });
  expect(JSON.parse(tabs.write(blocks[0] ?? empty))).toEqual(tabsSpec);
});

test("a catalog names a slot per nested block fragment, and keeps the labels", () => {
  const catalog = toCatalog([Tabs, Aside]);

  expect(Object.keys(catalog)).toEqual(["Tabs", "Summary", "Route", "Aside", "Markdown"]);

  expect(catalog.Tabs?.slots).toEqual(["default", "lead", "routes"]);
  expect(catalog.Route?.props).toMatchObject({
    title: "Route",
    properties: {
      label: { type: "string", title: "Tab label", "x-meta": { placeholder: "North face" } },
      note: { type: "string", contentMediaType: "text/markdown" },
      steps: { type: "array", items: { type: "string" } },
      source: { type: "object", required: ["value"] },
    },
    required: ["label", "steps"],
  });
});
test("the adapter reports what it could not read, and read still returns the rest", () => {
  const spec = structuredClone(tabsSpec);
  Object.assign(spec.elements.tabs ?? {}, {
    children: ["intro", "gone"],
    slots: { routes: ["north", "chart", "tabs"] },
    visible: { $state: "/open" },
  });
  spec.elements.chart = { type: "BarChart", props: {}, children: [] };
  Object.assign(spec.elements.north?.props ?? {}, {
    owner: { $state: "/team/nobody" },
    label: { $template: "${/name}" },
  });
  const source = JSON.stringify(spec);
  const [block = empty, north] = tabs.read(source);

  expect(tabs.errors(source).map(({ code, element }) => `${code} ${element}`)).toEqual([
    "ignored-field tabs",
    "unknown-component chart",
    "cycle tabs",
    "expression north",
    "missing-child tabs",
  ]);
  expect(tabs.errors(source)[1]?.message).toBe(
    'The element "chart" is a BarChart, and the blocks give Tabs, Summary, Route, Aside and Markdown. It is left out.',
  );
  expect(block.open).toBeUndefined();
  expect(north?.unbound).toEqual({ owner: "team.nobody" });
  expect(m.safeParse(Route, north ?? empty).issues.map((issue) => issue.code)).toEqual([
    "prop-unbound",
    "prop-missing",
  ]);
  expect(tabs.read("not json")).toEqual([]);
  expect(tabs.errors("not json").map((error) => error.code)).toEqual(["not-json"]);
  expect(tabs.errors('{"elements":{}}').map((error) => error.code)).toEqual(["missing-root"]);
});

test("a stream of patches is read as the spec it builds, and a child not yet there leaves it open", () => {
  const spec = trailSpec();
  const lines = [
    { op: "add", path: "/root", value: "card" },
    { op: "add", path: "/elements/card", value: spec.elements.card },
  ].map((line) => JSON.stringify(line));
  const note = JSON.stringify({ op: "add", path: "/elements/note", value: spec.elements.note });

  const [block = empty] = adapter.read(lines.join("\n"), { partial: true });
  expect(block.open).toBe(true);
  expect(m.safeParse(TrailCard, block, { partial: block.open }).issues).toEqual([]);
  expect(adapter.read([...lines, note].join("\n"))).toEqual(
    adapter.read(JSON.stringify(trailSpec())),
  );
});

test("a block with variants has no catalog entry", () => {
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]) } },
      { props: { type: m.picklist(["tip"]) } },
    ]),
  );

  expect(() => toCatalog([Notice])).toThrow(
    new TypeError(
      "notice has variants, and a component has one set of props. Write one block per shape.",
    ),
  );
});
test("generated keys and repeated ids never replace another element", () => {
  const Card = m.block("card", { props: { title: m.string() } });
  const Page = m.block("page", { fragments: { cards: m.array(Card) } });
  const page = jsonRender({ blocks: [Page] });
  const source = page.write({
    name: "page",
    props: { id: "card-2" },
    children: [
      ["card", { title: "First" }],
      ["card", { id: "card-1", title: "Second" }],
      ["card", { id: "card-1", title: "Third" }],
      ["card", { id: "__proto__", title: "Fourth" }],
    ],
  });

  expect(page.errors(source)).toEqual([]);
  const [root, ...cards] = page.read(source);
  expect(root?.props.id).toBe("card-2");
  expect(cards.map((card) => card.props.title)).toEqual(["First", "Second", "Third", "Fourth"]);
  expect(cards[1]?.props.id).toBe("card-1");
});
