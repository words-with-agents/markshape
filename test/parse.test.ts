import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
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
    written: [":title", "colour", "width", "note"],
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
