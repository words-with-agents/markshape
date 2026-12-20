// `markshape/openui`: block schemas as an OpenUI library, and a program read as the block its
// Markdown would give. The library and the program are OpenUI's documented formats, read here.
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { openui, toLibrarySpec } from "../src/openui.ts";
import { TrailCard, heading, paragraph, strong, text } from "./fixtures/trail-card.ts";

const trailFence = [
  '::trail-card{href="/routes/marmot-ridge" variant="outline"}',
  "## Marmot Ridge",
  "",
  "- Distance: **8** km",
  "",
  "Bring water.",
  "::",
].join("\n");

const { program } = JSON.parse(
  readFileSync(new URL("corpus/openui-program.json", import.meta.url), "utf8"),
) as { program: string[] };
const trailProgram = program.join("\n");

const empty: m.Block = { name: "", props: {}, children: [] };
const adapter = openui({ blocks: [TrailCard] });

test("a program reads as the block its Markdown would give, and writes back as the same program", () => {
  const blocks = adapter.read(trailProgram);

  expect(blocks).toEqual([
    {
      name: "trail-card",
      props: { href: "/routes/marmot-ridge", variant: "outline" },
      children: [
        heading("Marmot Ridge"),
        ["ul", {}, ["li", {}, paragraph("Distance: ", strong("8"), text(" km"))]],
        paragraph("Bring water."),
      ],
    },
  ]);
  expect(adapter.errors(trailProgram)).toEqual([]);

  const result = m.safeParse(TrailCard, blocks[0] ?? empty);
  expect(result.issues).toEqual([]);
  expect(result.success && m.write(TrailCard, result.output)).toBe(trailFence);
  expect(adapter.write(blocks[0] ?? empty)).toBe(trailProgram);
});

test("prose with no statement of its own is written inside the call, and the last arguments left out are not written", () => {
  const [block = empty] = adapter.read(
    'root = TrailCard("Marmot Ridge", [{label: "Distance", value: "**8** km"}], ["Bring water."])',
  );

  expect(m.safeParse(TrailCard, block).issues).toEqual([]);
  expect(adapter.write(block)).toBe(
    'root = TrailCard("Marmot Ridge", [{label: "Distance", value: "**8** km"}], [Markdown("Bring water.")])',
  );
});

test("a library has one signature and one schema per block, with what must be written first", () => {
  expect(toLibrarySpec([TrailCard], { root: "trail-card" })).toEqual({
    root: "TrailCard",
    components: {
      TrailCard: {
        signature:
          'TrailCard(title: string, stats: {label: string, value: string}[], body?: (TrailCard | Markdown)[], href?: string, variant?: "plain" | "outline")',
        description: "Trail name, then one stat per line as Label: value.",
      },
      Markdown: {
        signature: "Markdown(content: string)",
        description: "Prose between the components, as Markdown.",
      },
    },
    schema: {
      $defs: {
        TrailCard: {
          type: "object",
          description: "Trail name, then one stat per line as Label: value.",
          properties: {
            title: { type: "string" },
            stats: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  label: { type: "string" },
                  value: { type: "string", contentMediaType: "text/markdown" },
                },
                required: ["label", "value"],
              },
              minItems: 1,
              maxItems: 4,
            },
            body: {
              type: "array",
              items: { anyOf: [{ $ref: "#/$defs/TrailCard" }, { $ref: "#/$defs/Markdown" }] },
            },
            href: { type: "string", format: "uri-reference" },
            variant: { type: "string", enum: ["plain", "outline"], default: "plain" },
          },
          required: ["title", "stats"],
        },
        Markdown: {
          type: "object",
          description: "Prose between the components, as Markdown.",
          properties: { content: { type: "string", contentMediaType: "text/markdown" } },
          required: ["content"],
        },
      },
      properties: {
        TrailCard: { $ref: "#/$defs/TrailCard" },
        Markdown: { $ref: "#/$defs/Markdown" },
      },
    },
  });
  expect(() => toLibrarySpec([TrailCard], { root: "card" })).toThrow(
    new TypeError('The root "card" is not one of the blocks trail-card.'),
  );
});

const Aside = m.block("aside", {});
const Summary = m.block("summary", { fragments: { title: m.heading() } });
const Route = m.block("route", {
  props: { label: m.string(), note: m.optional(m.richText()), grade: m.optional(m.number()) },
  fragments: { steps: m.list(m.text(), { ordered: true }), source: m.optional(m.code()) },
});
const Tabs = m.block("tabs", {
  props: { sync: m.optional(m.string()) },
  fragments: {
    lead: m.optional(Summary),
    routes: m.pipe(m.array(Route), m.minLength(1)),
    body: m.richText({ blocks: ["aside"] }),
  },
});
const tabs = openui({ blocks: [Tabs, Aside] });

const tabsProgram = [
  "Here is the page.",
  "```openui",
  "root = Tabs(routes, null, [intro, Aside([tip])], 'pm') // the entry",
  "# a list in a statement of its own, over two lines",
  "routes = [",
  "  north south",
  "]",
  'north = Route(steps, "North", {lang: "gpx", value: "<gpx />"}, "Open in *July*", 4.5)',
  'steps = ["Start at the hut", "Follow the cairns"]',
  'south = Route(["Cross the bridge"], "South")',
  'intro = Markdown("Pick a face.\\n\\n> Check the weather.")',
  "tip = 'Carry a map.'",
  "```",
].join("\n");

test("statements are blocks of their own, nested where their reference is, and every block is returned", () => {
  const blocks = tabs.read(tabsProgram);

  expect(tabs.errors(tabsProgram)).toEqual([]);
  expect(blocks.map((block) => [block.name, block.props.id])).toEqual([
    ["tabs", undefined],
    ["route", "north"],
    ["route", "south"],
    ["aside", undefined],
  ]);
  const result = m.safeParse(Tabs, blocks[0] ?? empty);
  expect(result.issues).toEqual([]);
  expect(result.output).toMatchObject({
    sync: "pm",
    routes: [
      {
        label: "North",
        note: [text("Open in "), ["em", {}, text("July")]],
        grade: 4.5,
        steps: ["Start at the hut", "Follow the cairns"],
        source: { lang: "gpx", value: "<gpx />" },
      },
      { label: "South", steps: ["Cross the bridge"] },
    ],
  });
  expect(tabs.write(blocks[0] ?? empty).split("\n")).toEqual([
    'root = Tabs([north, south], null, [intro, Aside([tip])], "pm")',
    'north = Route(["Start at the hut", "Follow the cairns"], "North", {lang: "gpx", value: "<gpx />"}, "Open in *July*", 4.5)',
    'south = Route(["Cross the bridge"], "South")',
    'intro = Markdown("Pick a face.\\n\\n> Check the weather.")',
    'tip = Markdown("Carry a map.")',
  ]);
  expect(tabs.read(tabs.write(blocks[0] ?? empty))).toEqual(blocks);
});

test("a library names what each slot takes", () => {
  const { components, schema } = toLibrarySpec([Tabs, Aside]);

  expect(Object.keys(components)).toEqual(["Tabs", "Summary", "Route", "Aside", "Markdown"]);
  expect(components.Tabs?.signature).toBe(
    "Tabs(routes: Route[], lead?: Summary, body?: (Aside | Markdown)[], sync?: string)",
  );
  expect(components.Route?.signature).toBe(
    "Route(steps: string[], label: string, source?: {lang?: string, meta?: string, value: string}, note?: string, grade?: number)",
  );
  expect(schema.$defs.Tabs?.properties).toEqual({
    routes: { type: "array", items: { $ref: "#/$defs/Route" } },
    lead: { $ref: "#/$defs/Summary" },
    body: {
      type: "array",
      items: { anyOf: [{ $ref: "#/$defs/Aside" }, { $ref: "#/$defs/Markdown" }] },
    },
    sync: { type: "string" },
  });
});

test("the adapter reports what it could not read, and read still returns the rest", () => {
  const source = [
    "$tab = 'north'",
    "root = Tabs([north, chart, later, loop], null, [total])",
    'north = Route(["Start"], $tab == "north" ? "North" : "N")',
    "chart = BarChart([1, 2])",
    "loop = Route([loop], 'Loop')",
    "total = @Count([north])",
  ].join("\n");

  expect(tabs.errors(source).map(({ code, element }) => `${code} ${element}`)).toEqual([
    "expression $tab",
    "expression north",
    "expression total",
    "missing-reference root",
    "unknown-component chart",
    "missing-reference root",
    "cycle loop",
    "missing-reference root",
  ]);
  expect(tabs.errors(source)[4]?.message).toBe(
    'The statement "chart" has the component BarChart, and the blocks give Tabs, Summary, Route, Aside and Markdown. It is left out.',
  );
  const blocks = tabs.read(source);
  expect(blocks.map((block) => block.props.id)).toEqual([undefined, "loop"]);
  expect(blocks[0]?.open).toBeUndefined();
  expect(tabs.read(source, { partial: true })[0]?.open).toBe(true);
  expect(tabs.read("Nothing to show.")).toEqual([]);
  expect(tabs.errors("Nothing to show.").map((error) => error.code)).toEqual(["missing-root"]);
});

test("without a root statement, the first statement that is a block is read", () => {
  const blocks = tabs.read('note = Markdown("Soon.")\npage = Aside([note])');

  expect(blocks).toEqual([{ name: "aside", props: {}, children: [paragraph("Soon.")] }]);
});

test("a block with variants has no component", () => {
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]) } },
      { props: { type: m.picklist(["tip"]) } },
    ]),
  );

  expect(() => toLibrarySpec([Notice])).toThrow(
    new TypeError(
      "notice has variants, and a component has one set of props. Write one block per shape.",
    ),
  );
});

test("ids that become the same statement name keep their own content", () => {
  const Card = m.block("card", { props: { title: m.string() } });
  const Page = m.block("page", { fragments: { cards: m.array(Card) } });
  const page = openui({ blocks: [Page] });
  const source = page.write({
    name: "page",
    props: {},
    children: [
      ["card", { id: "a-b", title: "First" }],
      ["card", { id: "a_b", title: "Second" }],
      ["card", { id: "a_b_1", title: "Third" }],
      ["card", { id: "", title: "Fourth" }],
    ],
  });

  expect(page.errors(source)).toEqual([]);
  const cards = page.read(source).slice(1);
  expect(cards.map((card) => card.props.title)).toEqual(["First", "Second", "Third", "Fourth"]);
  expect(cards.slice(1, 3).map((card) => card.props.id)).toEqual(["a_b", "a_b_1"]);
});
