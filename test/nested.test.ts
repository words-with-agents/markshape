// Addition 8 of SPEC.md's nested blocks: a block schema as a fragment and `array`, read through the Comark adapter,
// then written, described and drawn from the same schema.

import { render as renderSvelte } from "svelte/server";
import { expect, test } from "vite-plus/test";

import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";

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

const html =
  '<section><h2>Routes</h2><p>Start here</p><div data-label="Short"><p>Two <strong>hours</strong>.</p></div><div data-label="Long"><p>Six hours.</p></div></section>';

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
