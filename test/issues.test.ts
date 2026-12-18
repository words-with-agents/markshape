import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import {
  TrailCard,
  block,
  heading,
  list,
  marmotRidge,
  paragraph,
  strong,
  text,
} from "./fixtures/trail-card.ts";

test("keeps what is valid and names the fix when a stat has no colon", () => {
  const card = block(
    "trail-card",
    {},
    heading("Marmot Ridge"),
    list([text("Distance: "), strong("8"), text(" km")], "Climb 320 m"),
  );
  const result = m.safeParse(TrailCard, card);

  expect(result.success).toBe(false);
  expect(result.issues).toEqual([
    {
      code: "entry-separator",
      message:
        'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".',
      path: ["stats", 1],
      block: "trail-card",
      label: "Marmot Ridge",
      where: "stats item 2",
      problem: '"Climb 320 m" has no colon.',
      fix: 'Write it as "Climb: 320 m".',
      received: "Climb 320 m",
    },
  ]);
  expect(result.output).toEqual({
    variant: "plain",
    title: "Marmot Ridge",
    stats: [{ label: "Distance", value: [strong("8"), text(" km")] }],
    body: [],
  });
});

test("carries the file and the line when the adapter knows them", () => {
  const card = { ...marmotRidge(), file: "trails/marmot-ridge.md", line: 1 };
  card.children[2] = { ...list("Climb 320 m"), line: 9 };
  delete card.props.href;
  card.props.colour = "red";

  expect(m.safeParse(TrailCard, card).issues).toMatchObject([
    { code: "prop-unknown", path: ["colour"], file: "trails/marmot-ridge.md", line: 1 },
    { code: "entry-separator", path: ["stats", 0], file: "trails/marmot-ridge.md", line: 9 },
  ]);
});

test("reports each kind of problem with one sentence", () => {
  const card = block(
    "trail-card",
    { href: "javascript:alert(1)", variant: "dotted", colour: "red", id: "marmot", class: "wide" },
    paragraph("No heading here."),
  );
  const { issues, output } = m.safeParse(TrailCard, card);

  expect(issues.map((issue) => issue.message)).toEqual([
    'trail-card, href: "javascript:alert(1)" is not a link a page can use. Write an http, https or mailto URL, or a path.',
    'trail-card, variant: "dotted" is not an option. Write "plain" or "outline".',
    "trail-card, colour: the block has no such prop. Remove it, or use one of href, variant.",
    "trail-card, title: the heading is missing. Add a heading.",
    "trail-card, stats: the list is missing. Add a list.",
  ]);
  expect(issues.map((issue) => issue.code)).toEqual([
    "url",
    "prop-invalid",
    "prop-unknown",
    "fragment-missing",
    "fragment-missing",
  ]);
  expect(output).toEqual({ body: [paragraph("No heading here.")] });
});

test("falls back to the title prop to name the block", () => {
  const Callout = m.block("callout", {
    props: { title: m.string(), tone: m.picklist(["note", "tip"]) },
  });
  const { issues } = m.safeParse(
    Callout,
    block("callout", { title: "Before you go", tone: "loud" }),
  );

  expect(issues[0]?.message).toBe(
    'callout "Before you go", tone: "loud" is not an option. Write "note" or "tip".',
  );
});

test("reports content that no fragment takes", () => {
  const Title = m.block("title", { fragments: { title: m.heading() } });
  const { issues } = m.safeParse(
    Title,
    block("title", {}, heading("Marmot Ridge"), paragraph("Bring water.")),
  );

  expect(issues).toEqual([
    {
      code: "content-unexpected",
      message: 'title "Marmot Ridge": the paragraph "Bring water." fits no fragment. Remove it.',
      path: [],
      block: "title",
      label: "Marmot Ridge",
      where: "",
      problem: 'the paragraph "Bring water." fits no fragment.',
      fix: "Remove it.",
    },
  ]);
});

test.each([
  ["nothing", undefined],
  ["null", null],
  ["a string", "::trail-card"],
  ["no children", { name: "trail-card", props: {} }],
  ["props that are a list", { name: "trail-card", props: [], children: [] }],
  ["children that are text", { name: "trail-card", props: {}, children: "## Marmot Ridge" }],
  [
    "broken nodes",
    {
      name: "trail-card",
      props: { href: 3 },
      children: [
        null,
        7,
        { type: 1 },
        { type: "heading", children: "x", attrs: "y" },
        { type: "list", children: [{ type: "item", children: [{ type: "text", value: 5 }] }] },
      ],
    },
  ],
])("never throws on %s", (_name, input) => {
  // A block can come from another adapter or a half-written stream, so the cast stands in for that.
  const result = m.safeParse(TrailCard, input as m.Block);

  expect(result.success).toBe(false);
  expect(result.issues.length).toBeGreaterThan(0);
  expect(result.issues.every((issue) => issue.block === "trail-card")).toBe(true);
});
