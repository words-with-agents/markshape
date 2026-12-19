// Addition 8 of SPEC.md's nested blocks: a block schema as a fragment and `array`, read through the Comark adapter,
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
  fragments: { body: m.richText() },
};
const Tab = m.block("tab", tab);
const Tabs = m.block("tabs", {
  description: "Routes to pick from.",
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

async function parse(markdown: string): Promise<m.Result<Routes, m.InferFailed<typeof Tabs>>> {
  const [block] = await adapter.read(markdown);
  return m.safeParse(Tabs, block ?? { name: "tabs", props: {}, children: [] });
}

test("reads one nested block with a block schema and every one with `array`", async () => {
  expect(await parse(source)).toEqual({ success: true, output: routes, issues: [], pending: [] });
});

test("tells a nested block's issue from its parent, with the path into the output", async () => {
  const wrong = source.replace('route{label="Long"}', 'route{labl="Long"}');
  const { issues, output } = await parse(wrong);

  expect(issues.map(({ code, path, message }) => [code, path, message])).toEqual([
    [
      "prop-unknown",
      ["tabs", 1, "labl"],
      'tabs "Routes", route 2, labl: the block has no such prop. Did you mean `label`?',
    ],
    [
      "prop-missing",
      ["tabs", 1, "label"],
      'tabs "Routes", route 2, label: the prop is missing. Add it to the block.',
    ],
  ]);
  // The valid ones stay, and the limit waits for a list that is whole.
  // What is valid in the second route stays, so the page still draws it.
  expect(output.tabs).toEqual([routes.tabs[0], { ...routes.tabs[1], label: undefined }]);
});

test("counts the nested blocks, and says what a missing one is and where it goes", async () => {
  const one = await parse('::tabs\n## Routes\n\n:::route{label="Short"}\nTwo hours.\n:::\n::');
  const Hero = m.block("hero", { fragments: { title: m.heading(), lead: Tab } });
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
  // The tab stays with what it got right, and the issue says what it lacks.
  expect(result.output).toEqual({ title: "Marmot Ridge", lead: expect.any(Object) });
  expect(result.output.lead).not.toHaveProperty("label");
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
  expect(m.prompt([Tabs])).toBe(
    [
      "### `::tabs`",
      "Routes to pick from.",
      "Fragments, in this order: heading (`title`), optional nested `tab` block (`lead`), at least 2 nested `route` blocks (`tabs`).",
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

test("keeps a nested block that has an issue, and a parent check reads the keys that are sound", () => {
  const Mark = m.block("mark", { props: { at: m.string() }, fragments: { note: m.richText() } });
  const mark = (props: Record<string, unknown>): m.Node => ["mark", { ...props }];
  const read = (schema: m.BlockSchema, ...children: m.Node[]): m.Result<unknown> =>
    m.safeParse(schema, { name: schema.name, props: {}, children });
  const Many = m.pipe(
    m.block("chart", { fragments: { marks: m.array(Mark) } }),
    m.check(
      ({ marks }) =>
        marks.flatMap((one, index) =>
          one.at === "x"
            ? []
            : [{ path: ["marks", index, "at"], fix: "Copy a row.", received: one.at }],
        ),
      "Never.",
    ),
  );
  const many = read(Many, mark({ at: "x", bogus: "1" }), mark({ at: "y" }), mark({ at: "z" }));

  expect(many.output).toEqual({
    marks: [
      { at: "x", note: [] },
      { at: "y", note: [] },
      { at: "z", note: [] },
    ],
  });
  expect(
    many.issues.map(({ code, path, message, received }) => [code, path, message, received]),
  ).toEqual([
    [
      "prop-unknown",
      ["marks", 0, "bogus"],
      "chart, mark 1, bogus: the block has no such prop. Remove it, or use one of at.",
      undefined,
    ],
    ["check", ["marks", 1, "at"], "chart, mark 2, at: Copy a row.", "y"],
    ["check", ["marks", 2, "at"], "chart, mark 3, at: Copy a row.", "z"],
  ]);
  // A check that reads the key a nested block got wrong is left out, as for a key of its own.
  expect(read(Many, mark({ at: 3 })).issues.map(({ code }) => code)).toEqual(["prop-invalid"]);

  const One = m.block("chart", { fragments: { mark: Mark } });
  expect(read(One, mark({ at: "x", bogus: "1" })).output).toEqual({ mark: { at: "x", note: [] } });
});

const Hero = m.block("hero", {
  description: "The opening of a page.",
  fragments: { title: m.heading(), lead: m.optional(m.paragraph(m.text())) },
});
const Logos = m.block("logos", {
  props: { label: m.string() },
  fragments: { names: m.list(m.text()) },
});
const Cta = m.block("cta", {
  props: { to: m.string() },
  fragments: { label: m.paragraph(m.text()) },
});
const Page = m.block("page", {
  fragments: {
    title: m.heading(),
    sections: m.pipe(m.array([Hero, Logos, Cta]), m.minLength(1)),
  },
  example: {
    title: "Marmot Ridge",
    sections: [
      { block: "hero", title: "A day on the ridge" },
      { block: "cta", to: "/routes", label: "See the routes" },
    ],
  },
});
const page = [
  "::page",
  "## Marmot Ridge",
  "",
  ":::hero",
  "## A day on the ridge",
  "",
  "Start at the hut.",
  ":::",
  "",
  ':::logos{label="Maps by"}',
  "- Hut Atlas",
  "- Ridge Survey",
  ":::",
  "",
  ":::hero",
  "## And a night",
  ":::",
  "",
  ':::cta{to="/routes"}',
  "See the routes",
  ":::",
  "::",
].join("\n");
const sections: m.InferOutput<typeof Page> = {
  title: "Marmot Ridge",
  sections: [
    { block: "hero", title: "A day on the ridge", lead: "Start at the hut." },
    { block: "logos", label: "Maps by", names: ["Hut Atlas", "Ridge Survey"] },
    { block: "hero", title: "And a night" },
    { block: "cta", to: "/routes", label: "See the routes" },
  ],
};

async function readPage(markdown: string) {
  const [block] = await adapter.read(markdown);
  return m.safeParse(Page, block ?? { name: "page", props: {}, children: [] });
}

test("array of several schemas reads every block of their names in order, each tagged with its name", async () => {
  const result = await readPage(page);

  expect(result).toMatchObject({ success: true, output: sections, issues: [] });
  expect(
    m.nodesOf(result.output, "sections").map((node) => typeof node !== "string" && node[0]),
  ).toEqual(["hero", "logos", "hero", "cta"]);
  expect(m.write(Page, sections)).toBe(page);
  expect((await readPage(m.write(Page, sections))).output).toEqual(sections);
});

test("array of several schemas tells an issue by the item's index and the name of its block", async () => {
  const wrong = await readPage(page.replace(':::cta{to="/routes"}', ":::cta"));

  expect(wrong.output.sections?.[3]).toEqual({ block: "cta", label: "See the routes" });
  expect(wrong.issues.map(({ code, path, message }) => [code, path, message])).toEqual([
    [
      "prop-missing",
      ["sections", 3, "to"],
      'page "Marmot Ridge", sections item 4 (cta), to: the prop is missing. Add it to the block.',
    ],
  ]);

  const other = await readPage("::page\n## Marmot Ridge\n\n:::route\nTwo hours.\n:::\n::");
  expect(other.output).toEqual({ title: "Marmot Ridge" });
  expect(other.issues.map(({ code, path }) => [code, path])).toEqual([
    ["too-short", ["sections"]],
    ["content-unexpected", []],
  ]);
});

test("array of several schemas refuses two schemas with one name", () => {
  const Other = m.block("hero", { fragments: { title: m.heading() } });

  expect(() => m.array([Hero, Cta, Other])).toThrow(
    new TypeError(
      "Two blocks of the list are named hero, and `array([…])` tells its blocks apart by name. Rename one.",
    ),
  );
});

test("array of several schemas refuses a schema that uses the key `block`, and an item of another block", () => {
  expect(() =>
    m.array([Hero, m.block("card", { props: { block: m.string() }, fragments: {} })]),
  ).toThrow(
    new TypeError(
      'card has a prop named "block", which is where `array([…])` puts the name of each block. Rename the prop.',
    ),
  );
  expect(() => m.array([m.block("card", { fragments: { block: m.code() } })])).toThrow(
    'card has a fragment named "block"',
  );
  expect(() =>
    m.write(Page, {
      title: "Marmot Ridge",
      // @ts-expect-error `route` is not one of the blocks
      sections: [{ block: "route", title: "A day" }],
    }),
  ).toThrow(
    new TypeError(
      'An item has the block "route", and its array takes hero, logos, cta. Set `block` to one of them.',
    ),
  );
});

test("describes each block of an array of several schemas, and lists their props under `$defs`", () => {
  expect(m.prompt([Page])).toBe(
    [
      "### `::page`",
      "Fragments, in this order: heading (`title`), at least 1 nested `hero`, `logos` or `cta` blocks, in any order (`sections`).",
      "Inside it, each `::hero`:",
      "The opening of a page.",
      "Fragments, in this order: heading (`title`), optional paragraph (`lead`).",
      "Inside it, each `::logos`:",
      "Props: `label` (text).",
      "Fragments: bullet items (`names`).",
      "Inside it, each `::cta`:",
      "Props: `to` (text).",
      "Fragments: paragraph (`label`).",
      "```md",
      "::page",
      "## Marmot Ridge",
      "",
      ":::hero",
      "## A day on the ridge",
      ":::",
      "",
      ':::cta{to="/routes"}',
      "See the routes",
      ":::",
      "::",
      "```",
    ].join("\n"),
  );
  expect(Object.keys(m.toJsonSchema(Page).$defs ?? {})).toEqual(["hero", "logos", "cta"]);
});

test("a check on the parent reads the items of several schemas by their `block`", async () => {
  const Checked = m.pipe(
    Page,
    m.check(({ sections }) => sections[0]?.block === "hero", "Open the page with a hero."),
  );
  const [first] = await adapter.read(page.replace(/:::hero\n## A day[^]*?:::\n\n/, ""));

  expect(
    m
      .safeParse(Checked, first ?? { name: "page", props: {}, children: [] })
      .issues.map(({ fix }) => fix),
  ).toEqual(["Open the page with a hero."]);
});

// A block that holds itself names itself by its name: `list("entry")` and `array("entry")` read
// each item or nested block by the nearest enclosing block of that name. The output type of a
// recursive schema is written down, which TypeScript cannot infer.
interface Entry {
  label: m.Nodes;
  children?: Entry[];
}
const Entry = m.block("entry", {
  fragments: { label: m.paragraph(), children: m.optional(m.list<Entry>("entry")) },
});
const tree: Entry = {
  label: ["src"],
  children: [
    {
      label: ["components"],
      children: [{ label: ["Header.astro"] }],
    },
    { label: ["pages"] },
  ],
};

test("recursion: a block written and read back keeps every level", async () => {
  const source = m.write(Entry, tree);
  const [block] = await adapter.read(source);

  expect(source).toBe("::entry\nsrc\n\n- components\n  - Header.astro\n- pages\n::");
  expect(m.safeParse(Entry, block ?? { name: "", props: {}, children: [] })).toMatchObject({
    success: true,
    output: tree,
  });
});

test("recursion: an issue three levels down has the whole path and its place in words", () => {
  const Field = m.block("field", {
    props: { name: m.string() },
    fragments: { fields: m.array("field") },
  });
  const field = (name?: string, ...children: m.Node[]): m.Node => [
    "field",
    { ...(name === undefined ? {} : { name }) },
    ...children,
  ];
  const top = field("a", field("b", field()));
  const { issues } = m.safeParse(Field, { name: "field", props: { name: "r" }, children: [top] });

  expect(issues.map(({ code, path, where }) => ({ code, path, where }))).toEqual([
    {
      code: "prop-missing",
      path: ["fields", 0, "fields", 0, "fields", 0, "name"],
      where: "field 1, field 1, field 1, name",
    },
  ]);
});

test("recursion: prompt ends, and a name no enclosing block has throws a TypeError", () => {
  expect(m.prompt([Entry])).toContain("each a `entry`");
  expect(() => m.prompt([m.block("lone", { fragments: { more: m.array("outer") } })])).toThrow(
    TypeError,
  );
  expect(() =>
    m.write(m.block("lone", { fragments: { more: m.array("outer") } }), { more: [{}] }),
  ).toThrow(TypeError);
});

test("recursion: toJsonSchema ends", () => {
  const Outer = m.block("outer", { fragments: { inner: m.array(Entry) } });

  expect(Object.keys(m.toJsonSchema(Entry).$defs ?? {})).toEqual([]);
  expect(Object.keys(m.toJsonSchema(Outer).$defs ?? {})).toEqual(["entry"]);
});

test("a nested block built by hand reads its attributes as written, and its line from `$.start`", () => {
  const Step = m.block("step", { props: { n: m.number(), label: m.string() }, fragments: {} });
  const Steps = m.block("steps", { fragments: { steps: m.array(Step) } });
  const read = (...steps: m.Node[]) =>
    m.safeParse(Steps, { name: "steps", props: {}, children: steps });

  expect(read(["step", { ":n": "2", label: "A", $: { start: 4 } }]).output).toEqual({
    steps: [{ n: 2, label: "A" }],
  });
  expect(
    read(["step", { ":n": "frontmatter.n", label: "A", $: { start: 4 } }]).issues,
  ).toMatchObject([{ code: "prop-unbound", path: ["steps", 0, "n"], line: 4 }]);
});
