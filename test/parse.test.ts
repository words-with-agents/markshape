import { expect, test, vi } from "vite-plus/test";
import * as m from "../src/index.ts";
import * as diagnostics from "../src/issues.ts";
import { childrenOf } from "../src/nodes.ts";
import {
  TrailCard,
  heading,
  link,
  list,
  marmotRidge,
  paragraph,
  strong,
  text,
} from "./fixtures/trail-card.ts";

const map = paragraph("Download ", link("the map", "/maps/marmot.pdf"), " before you lose signal.");
const expected = {
  href: "/routes/marmot-ridge",
  variant: "outline",
  title: "Marmot Ridge",
  stats: [
    { label: "Distance", value: [strong("8"), text(" km")] },
    { label: "Climb", value: [text("320 m")] },
  ],
  body: [map],
};

test("claims fragments in any order, defaults, pass-through attrs, frozen schemas, and default body", () => {
  const card = marmotRidge();
  card.children.reverse();
  Object.assign(card.props, {
    id: "m",
    class: "w",
    style: "color:red",
    "data-x": "1",
    "aria-label": "M",
  });
  expect(m.safeParse(TrailCard, card)).toEqual({
    success: true,
    output: expected,
    issues: [],
    pending: [],
  });
  expect(Object.isFrozen(TrailCard)).toBe(true);
  expect(() =>
    m.block("x", { props: { title: m.string() }, fragments: { title: m.heading() } }),
  ).toThrow(TypeError);
  expect(() => m.block("x", { props: { body: m.string() } })).toThrow(TypeError);

  const Note = m.block("note", { loose: true, props: { tone: m.optional(m.string(), "info") } });
  const res = m.safeParse(Note, { name: "note", props: { extra: 1 }, children: [paragraph("Hi")] });
  expect(res.output).toEqual({ tone: "info", body: [paragraph("Hi")] });
  expect(res.output.body?.["~richText"]).toBe(true);
});

test("whole-block checks run beside unrelated issues, skip failed keys, and catch throws", () => {
  const Range = m.pipe(
    m.block("range", {
      props: { from: m.number(), to: m.number() },
      fragments: { steps: m.list(m.text()) },
    }),
    m.check(
      (r) => r.from < r.to,
      (r) => `Write \`to\` above ${r.from}.`,
      { path: ["to"] },
    ),
    m.check((r) => !r.steps.includes("TODO"), "Replace TODO.", {
      path: (r) => ["steps", r.steps.indexOf("TODO")],
    }),
  );
  const bad = m.safeParse(Range, {
    name: "range",
    props: { from: 5, to: 2, extra: 1 },
    children: [list("A", "TODO")],
  });
  expect(bad.issues.map(({ code, path, where }) => [code, path, where])).toEqual([
    ["prop-unknown", ["extra"], "extra"],
    ["check", ["to"], "to"],
    ["check", ["steps", 1], "steps item 2"],
  ]);
  const missingTo = m.safeParse(Range, {
    name: "range",
    props: { from: 5 },
    children: [list("TODO")],
  });
  expect(missingTo.issues.map((i) => i.code)).toEqual(["prop-missing", "check"]);

  const Throwing = m.pipe(
    m.block("broken", {}),
    m.check(
      (): boolean => {
        throw new RangeError("mine");
      },
      "Never.",
      { id: "in-range" },
    ),
    m.check(() => false, "Still runs."),
  );
  expect(
    m
      .safeParse(Throwing, { name: "broken", props: {}, children: [] })
      .issues.map((i) => [i.rule, i.message]),
  ).toEqual([
    [
      "in-range",
      'broken: the check `in-range` threw "mine". Fix the check in the schema: it returns what it finds and does not throw.',
    ],
    [undefined, "broken: Still runs."],
  ]);
});

test("nodesOf tracks claimed nodes, repeated atoms keep sides, and closed richText rejects unknown blocks", () => {
  const Tab = m.block("tab", { fragments: { label: m.heading(), body: m.richText() } });
  const Tabs = m.block("tabs", {
    fragments: {
      eyebrow: m.optional(m.paragraph(m.text())),
      title: m.heading(),
      description: m.optional(m.paragraph(m.text())),
      tabs: m.array(Tab),
      body: m.richText({ blocks: ["tip"] }),
    },
  });
  const tab: m.Node = ["tab", {}, heading("One"), paragraph("Body.")];
  const children: m.Node[] = [
    heading("Routes"),
    paragraph("Desc."),
    tab,
    ["tip", {}],
    ["other", {}],
  ];
  const res = m.safeParse(Tabs, { name: "tabs", props: {}, children });

  expect(res.output.eyebrow).toBeUndefined();
  expect(res.output).toMatchObject({ title: "Routes", description: "Desc." });
  expect(m.nodesOf(res.output, "title")).toEqual([children[0]]);
  expect(m.nodesOf(res.output.tabs![0]!, "label")).toEqual([childrenOf(tab)[0]]);
  expect(res.issues).toMatchObject([
    { code: "block-unknown", received: "other", node: { type: "block", tag: "other" } },
  ]);
});

test("prop issue order follows written order, then missing props; richText props accept strings or nodes", () => {
  const Shot = m.block("shot", {
    props: {
      src: m.string(),
      alt: m.string(),
      width: m.number(),
      note: m.optional(m.richText()),
      title: m.optional(m.string()),
    },
  });
  const res = m.safeParse(Shot, {
    name: "shot",
    props: { colour: "red", width: "wide", note: "Hi" },
    unbound: { title: "fm.name" },
    written: [":title", "colour", "width", "note", "title"],
    children: [],
  });
  expect(res.issues.map(({ code, path }) => `${code} ${path[0]}`)).toEqual([
    "prop-unbound title",
    "prop-unknown colour",
    "prop-invalid width",
    "prop-missing src",
    "prop-missing alt",
  ]);
  expect(res.output.note).toEqual(["Hi"]);
});

test("empty text nodes do not satisfy a rich text content check", () => {
  const Card = m.block("card", {
    fragments: {
      body: m.pipe(
        m.richText(),
        m.check((nodes) => nodes.length > 0, "Add content."),
      ),
    },
  });
  const result = m.safeParse(Card, { name: "card", props: {}, children: [""] });
  expect(result.success).toBe(false);
  expect(m.nodesOf(result.output, "body")).toEqual([]);
});

const parseChildren = <S extends m.BlockSchema>(schema: S, ...children: m.Node[]) =>
  m.safeParse(schema, { name: schema.name, props: {}, children });

test("a fragment keeps its side of the fragments declared around it", () => {
  const fragments = {
    eyebrow: m.optional(m.paragraph(m.text())),
    title: m.heading(),
    description: m.optional(m.paragraph(m.text())),
  };
  const Intro = m.block("intro", { fragments });
  const title = heading("Gear list");

  expect(
    parseChildren(Intro, paragraph("Before you go"), title, paragraph("Pack light.")).output,
  ).toEqual({ eyebrow: "Before you go", title: "Gear list", description: "Pack light." });
  expect(parseChildren(Intro, paragraph("Before you go"), title).output).toEqual({
    eyebrow: "Before you go",
    title: "Gear list",
  });
  // The paragraph under the heading is never the eyebrow, though the eyebrow is declared first.
  expect(parseChildren(Intro, title, paragraph("Pack light.")).output).toEqual({
    title: "Gear list",
    description: "Pack light.",
  });

  // Each side has one fragment, so a second paragraph there is nobody's.
  const Story = m.block("story", { fragments: { ...fragments, body: m.richText() } });
  const more = paragraph("Check the forecast.");
  const last = paragraph("Tell someone your route.");
  expect(
    parseChildren(Story, paragraph("Before you go"), more, title, paragraph("Pack light."), last)
      .output,
  ).toEqual({
    eyebrow: "Before you go",
    title: "Gear list",
    description: "Pack light.",
    body: [more, last],
  });
  expect(
    parseChildren(Intro, title, paragraph("Pack light."), last).issues.map(
      (issue) => issue.message,
    ),
  ).toEqual([
    'intro "Gear list": the paragraph "Tell someone your route." fits no fragment. Remove it.',
  ]);

  // A fragment that claimed no node holds no side: the two paragraphs are first and second again.
  const Loose = m.block("loose", {
    fragments: { ...fragments, title: m.optional(m.heading()) },
  });
  expect(parseChildren(Loose, paragraph("Pack light.")).output).toEqual({ eyebrow: "Pack light." });
  expect(parseChildren(Loose, paragraph("Before you go"), paragraph("Pack light.")).output).toEqual(
    { eyebrow: "Before you go", description: "Pack light." },
  );

  // The nested blocks hold a side as the heading does, at their first and their last node.
  const Tip = m.block("tip", { fragments: { text: m.paragraph(m.text()) } });
  const Tips = m.block("tips", {
    fragments: { ...fragments, tips: m.array(Tip), note: m.optional(m.paragraph(m.text())) },
  });
  const tip = (value: string): m.Node => ["tip", {}, paragraph(value)];
  expect(
    parseChildren(Tips, title, tip("Wool socks."), tip("A spare lamp."), paragraph("Weigh it."))
      .output,
  ).toEqual({
    title: "Gear list",
    tips: [{ text: "Wool socks." }, { text: "A spare lamp." }],
    note: "Weigh it.",
  });
});

test("richText prop parses text, empty string, or nodes, rejects other values, and prompts as one line of Markdown", () => {
  const Banner = m.block("banner", { props: { lead: m.richText() }, fragments: {} });
  expect(m.safeParse(Banner, { name: "banner", props: { lead: "" }, children: [] }).output).toEqual(
    { lead: [] },
  );
  const inline: m.Nodes = [strong("New")];
  expect(
    m.safeParse(Banner, { name: "banner", props: { lead: inline }, children: [] }).output,
  ).toEqual({ lead: inline });
  expect(
    m.safeParse(Banner, { name: "banner", props: { lead: 42 }, children: [] }).issues[0]?.code,
  ).toBe("prop-invalid");
  expect(m.prompt([Banner])).toContain("`lead` (one line of Markdown)");
});

test("a missing prop in nested arrays builds one issue with the full parent path", () => {
  const leaf = m.block("leaf", { props: { name: m.string() } });
  const group = m.block("group", { fragments: { entries: m.array(leaf) } });
  const page = m.block("page", { fragments: { groups: m.array(group) } });
  const build = vi.spyOn(diagnostics, "issue");
  try {
    const { issues } = m.safeParse(page, {
      name: "page",
      props: {},
      children: [["group", {}, ["leaf", { name: "ok" }], ["leaf", {}]]],
    });
    expect(issues).toMatchObject([
      { code: "prop-missing", path: ["groups", 0, "entries", 1, "name"] },
    ]);
    expect(build).toHaveBeenCalledTimes(1);
  } finally {
    build.mockRestore();
  }
});
