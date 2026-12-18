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

test("checks a whole block once every prop and fragment is valid", () => {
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

  // A block that is not valid yet is not checked: the check would read a key that is not there.
  expect(
    m.safeParse(Range, range({ from: 5 }, "TODO")).issues.map((issue) => issue.message),
  ).toEqual(["range, to: the prop is missing. Add it to the block."]);
  expect(m.safeParse(Range, range({ from: 5 }, "TODO"), { partial: true }).issues).toEqual([]);
});

test("a block with checks is still a schema every tool reads", () => {
  expect(Range.pipe).toHaveLength(3);
  expect(m.write(Range, { from: 1, to: 2, steps: ["One"] })).toBe(
    '::range{:from="1" :to="2"}\n- One\n::',
  );
  expect(Range["~standard"].validate({ name: "range", props: { from: 5, to: 2 } })).toEqual({
    issues: [{ message: "range, steps: the list is missing. Add a list.", path: ["steps"] }],
  });
});
