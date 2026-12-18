import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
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

test("reads the trail card of the launch post", () => {
  const result = m.safeParse(TrailCard, marmotRidge());

  expect(result).toEqual({ success: true, output: expected, issues: [], pending: [] });
});

test("reads the same card with the list first, since fragments claim by type", () => {
  const card = marmotRidge();
  card.children.reverse();

  expect(m.safeParse(TrailCard, card)).toEqual({
    success: true,
    output: expected,
    issues: [],
    pending: [],
  });
});

test("fills a default and leaves an optional prop out", () => {
  const card = {
    name: "trail-card",
    props: {},
    children: [heading("Marmot Ridge"), list("Climb: 320 m")],
  };
  const result = m.safeParse(TrailCard, card);

  expect(result.success).toBe(true);
  expect(result.output).toEqual({
    variant: "plain",
    title: "Marmot Ridge",
    stats: [{ label: "Climb", value: [text("320 m")] }],
    body: [],
  });
});

test("gives the rest in document order and marks it for the renderers", () => {
  const note = paragraph("Bring water.");
  const card = marmotRidge();
  card.children.unshift(note);
  const { output } = m.safeParse(TrailCard, card);

  expect(output.body).toEqual([note, map]);
  expect(output.body?.["~rest"]).toBe(true);
});

test("throws when a prop and a fragment share a name", () => {
  expect(() =>
    m.block("trail-card", { props: { title: m.string() }, fragments: { title: m.heading() } }),
  ).toThrow(TypeError);
});

test("returns frozen plain objects, so a schema is data", () => {
  expect(Object.isFrozen(TrailCard)).toBe(true);
  expect(Object.isFrozen(TrailCard.fragments.stats)).toBe(true);
  expect(Object.getPrototypeOf(m.string())).toBe(Object.prototype);
  expect(TrailCard.fragments.title).toMatchObject({ kind: "fragment", type: "heading" });
});

test("lets the attributes a page styles or tests by through", () => {
  const card = marmotRidge();
  Object.assign(card.props, {
    id: "marmot",
    class: "wide",
    style: "color: red",
    "data-test": "card",
    "aria-label": "Marmot Ridge",
  });
  const result = m.safeParse(TrailCard, card);

  expect(result).toEqual({ success: true, output: expected, issues: [], pending: [] });
  // Only those: a name that merely starts like one is still unknown.
  card.props.dataset = "x";
  card.props.classes = "x";
  expect(m.safeParse(TrailCard, card).issues.map((issue) => issue.message)).toEqual([
    'trail-card "Marmot Ridge", dataset: the block has no such prop. Remove it, or use one of href, variant.',
    'trail-card "Marmot Ridge", classes: the block has no such prop. Remove it, or use one of href, variant.',
  ]);
});

const Range = m.pipe(
  m.block("range", {
    props: { from: m.number(), to: m.number() },
    fragments: { steps: m.list(m.text()) },
  }),
  m.custom(
    (range) => range.from < range.to,
    (range) => `Write a \`to\` above ${range.from}.`,
    { path: ["to"] },
  ),
  m.custom((range) => !range.steps.includes("TODO"), "Replace TODO with the step.", {
    path: (range) => ["steps", range.steps.indexOf("TODO")],
  }),
  m.custom((range) => range.steps.length <= range.to, "Write fewer steps than `to`."),
);

test("checks a whole block on its output and places each issue", () => {
  const range = (props: Record<string, unknown>, ...steps: string[]): m.Block => ({
    name: "range",
    props,
    children: [list(...steps)],
  });

  expect(m.safeParse(Range, range({ from: 1, to: 2 }, "One")).success).toBe(true);
  const { issues, output } = m.safeParse(Range, range({ from: 5, to: 2 }, "One", "TODO", "Three"));
  expect(issues).toEqual([
    {
      code: "custom",
      message: "range, to: Write a `to` above 5.",
      path: ["to"],
      block: "range",
      where: "to",
      problem: "",
      fix: "Write a `to` above 5.",
    },
    {
      code: "custom",
      message: "range, steps item 2: Replace TODO with the step.",
      path: ["steps", 1],
      block: "range",
      where: "steps item 2",
      problem: "",
      fix: "Replace TODO with the step.",
    },
    {
      code: "custom",
      message: "range: Write fewer steps than `to`.",
      path: [],
      block: "range",
      where: "",
      problem: "",
      fix: "Write fewer steps than `to`.",
    },
  ]);
  // The values are valid one by one, so the page still has them.
  expect(output).toEqual({ from: 5, to: 2, steps: ["One", "TODO", "Three"] });

  // A check that reads a key with an issue is left out: `to` is already reported.
  expect(
    m.safeParse(Range, range({ from: 5 }, "TODO")).issues.map((issue) => issue.message),
  ).toEqual([
    "range, to: the prop is missing. Add it to the block.",
    "range, steps item 1: Replace TODO with the step.",
  ]);
  expect(m.safeParse(Range, range({ from: 5 }, "TODO"), { partial: true }).issues).toEqual([]);
});

test("a block check runs beside an issue on a key it does not read", () => {
  const range = (props: Record<string, unknown>, ...children: m.Node[]): m.Block => ({
    name: "range",
    props,
    children,
  });
  const told = (block: m.Block): string[] =>
    m.safeParse(Range, block).issues.map((issue) => issue.message);

  expect(told(range({ from: 5, to: 2, tone: "calm" }, list("TODO")))).toEqual([
    "range, tone: the block has no such prop. Remove it, or use one of from, to.",
    "range, to: Write a `to` above 5.",
    "range, steps item 1: Replace TODO with the step.",
  ]);
  // The list is missing, so only the check of the two props runs.
  expect(told(range({ from: 5, to: 2 }))).toEqual([
    "range, steps: the list is missing. Add a list.",
    "range, to: Write a `to` above 5.",
  ]);
  // A key that failed its own check is not read either, whatever is left of it in the output.
  expect(told(range({ from: "five", to: 2 }, list("TODO")))).toEqual([
    'range, from: "five" is not a number. Write a number such as 8.',
    "range, steps item 1: Replace TODO with the step.",
  ]);
});

test("a check that throws is an issue that names the check, and the other checks still run", () => {
  const Broken = m.pipe(
    m.block("broken", {
      props: {
        size: m.optional(
          m.pipe(
            m.number(),
            m.custom((): boolean => {
              throw new TypeError("no size");
            }, "Never."),
          ),
        ),
      },
    }),
    m.custom(
      (): boolean => {
        throw new RangeError("mine");
      },
      "Never.",
      { id: "in-range" },
    ),
    m.custom(() => false, "Write less."),
  );
  const { output, issues } = m.safeParse(Broken, {
    name: "broken",
    props: { size: "2" },
    children: [],
  });

  expect(issues.map(({ code, rule, path, message }) => [code, rule, path, message])).toEqual([
    [
      "custom",
      undefined,
      ["size"],
      'broken, size: a check threw "no size". Fix the check in the schema: it returns what it finds and does not throw.',
    ],
    [
      "custom",
      "in-range",
      [],
      'broken: the check `in-range` threw "mine". Fix the check in the schema: it returns what it finds and does not throw.',
    ],
    ["custom", undefined, [], "broken: Write less."],
  ]);
  expect(output).toEqual({});
});

test("gives the nodes each fragment of an output claimed", () => {
  const Tab = m.block("tab", { fragments: { label: m.heading(), body: m.rest() } });
  const Tabs = m.block("tabs", {
    props: { tone: m.optional(m.string()) },
    fragments: {
      title: m.heading(),
      code: m.optional(m.code()),
      tabs: m.children(Tab),
      notes: m.rest(),
    },
  });
  const tab = (label: string): m.Node => ({
    type: "block",
    attrs: { name: "tab", props: {} },
    children: [heading(label), paragraph("Body.")],
  });
  const children = [paragraph("First."), tab("One"), heading("Routes"), tab("Two"), list("Last")];
  const { output } = m.safeParse(Tabs, { name: "tabs", props: {}, children });

  // The adapter's own objects, so what it keyed by them is still found.
  expect(m.nodesOf(output, "title")[0]).toBe(children[2]);
  expect(m.nodesOf(output, "tabs")).toEqual([children[1], children[3]]);
  expect(m.nodesOf(output, "notes")).toEqual([children[0], children[4]]);
  expect(output.notes?.[1]).toBe(children[4]);
  // A nested block is an output too.
  const second = output.tabs?.[1];
  expect(second && m.nodesOf(second, "label")[0]).toBe(children[3]?.children?.[0]);
  // A prop, a fragment with no node and a copy of the output have none.
  expect(m.nodesOf(output, "tone")).toEqual([]);
  expect(m.nodesOf(output, "code")).toEqual([]);
  expect(m.nodesOf({ ...output }, "title")).toEqual([]);
  // The output is still the plain data `write` takes.
  expect(Object.keys(output)).toEqual(["title", "tabs", "notes"]);
  expect(JSON.parse(JSON.stringify(output))).toEqual(output);

  // A node with a field of the wrong type is read as a copy without it, and that copy is the node.
  const loose = { type: "heading", line: "3", children: [{ type: "text", value: "Loose" }] };
  const read = m.safeParse(Tabs, { name: "tabs", props: {}, children: [loose as never] });
  expect(m.nodesOf(read.output, "title")).toEqual([
    { type: "heading", children: [{ type: "text", value: "Loose" }] },
  ]);
});

test("a block with checks is still a schema every tool reads", () => {
  expect(Range.pipe).toHaveLength(3);
  expect(m.write(Range, { from: 1, to: 2, steps: ["One"] })).toBe(
    '::range{:from="1" :to="2"}\n- One\n::',
  );
  expect(Range["~standard"].validate({ name: "range", props: { from: 5, to: 2 } })).toEqual({
    issues: [
      { message: "range, steps: the list is missing. Add a list.", path: ["steps"] },
      { message: "range, to: Write a `to` above 5.", path: ["to"] },
    ],
  });
});
