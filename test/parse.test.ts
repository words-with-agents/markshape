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

test("reads the trail card of the launch post", () => {
  const result = m.safeParse(TrailCard, marmotRidge());

  expect(result).toEqual({ success: true, output: expected, issues: [], pending: [] });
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

const Range = m.pipe(
  m.block("range", {
    props: { from: m.number(), to: m.number() },
    fragments: { steps: m.list(m.text()) },
  }),
  m.check(
    (range) => range.from < range.to,
    (range) => `Write a \`to\` above ${range.from}.`,
    { path: ["to"] },
  ),
  m.check((range) => !range.steps.includes("TODO"), "Replace TODO with the step.", {
    path: (range) => ["steps", range.steps.indexOf("TODO")],
  }),
  m.check((range) => range.steps.length <= range.to, "Write fewer steps than `to`."),
);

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

test("gives the nodes each fragment of an output claimed", () => {
  const Tab = m.block("tab", { fragments: { label: m.heading(), body: m.richText() } });
  const Tabs = m.block("tabs", {
    props: { tone: m.optional(m.string()) },
    fragments: {
      title: m.heading(),
      code: m.optional(m.code()),
      tabs: m.array(Tab),
      notes: m.richText(),
    },
  });
  const tab = (label: string): m.Node => ["tab", {}, heading(label), paragraph("Body.")];
  const children = [paragraph("First."), tab("One"), heading("Routes"), tab("Two"), list("Last")];
  const { output } = m.safeParse(Tabs, { name: "tabs", props: {}, children });

  // The adapter's own objects, so what it keyed by them is still found.
  expect(m.nodesOf(output, "title")[0]).toBe(children[2]);
  expect(m.nodesOf(output, "tabs")).toEqual([children[1], children[3]]);
  expect(m.nodesOf(output, "notes")).toEqual([children[0], children[4]]);
  expect(output.notes?.[1]).toBe(children[4]);
  // A nested block is an output too.
  const second = output.tabs?.[1];
  expect(second && m.nodesOf(second, "label")[0]).toBe(childrenOf(children[3] ?? "")[0]);
  // A prop, a fragment with no node and a copy of the output have none.
  expect(m.nodesOf(output, "tone")).toEqual([]);
  expect(m.nodesOf(output, "code")).toEqual([]);
  expect(m.nodesOf({ ...output }, "title")).toEqual([]);
  // The output is still the plain data `write` takes.
  expect(Object.keys(output)).toEqual(["title", "tabs", "notes"]);
  expect(JSON.parse(JSON.stringify(output))).toEqual(output);

  // A node with a field of the wrong type is read as a copy without it, and that copy is the node.
  const loose = ["h2", {}, "Loose", 3];
  const read = m.safeParse(Tabs, { name: "tabs", props: {}, children: [loose as never] });
  expect(m.nodesOf(read.output, "title")).toEqual([["h2", {}, "Loose"]]);
});

test("a check gets the file of the block, on a prop and in a nested block too", () => {
  const seen: unknown[] = [];
  const note = (_: unknown, source: { file?: string }): boolean => seen.push(source.file) > 0;
  const Step = m.pipe(
    m.block("step", { props: { id: m.pipe(m.string(), m.check(note, "")) } }),
    m.check(note, ""),
  );
  const Guide = m.pipe(m.block("guide", { fragments: { step: Step } }), m.check(note, ""));
  const step: m.Node = ["step", { id: "a" }];

  m.safeParse(Guide, { name: "guide", props: {}, children: [step], file: "guides/a.md" });
  expect(seen).toEqual(["guides/a.md", "guides/a.md", "guides/a.md"]);
  // A block that no file holds, such as one a model streams, has none.
  m.safeParse(Guide, { name: "guide", props: {}, children: [step] });
  expect(seen.slice(3)).toEqual([undefined, undefined, undefined]);
});

test("an exception from a user check does not abort the remaining checks", () => {
  const schema = m.pipe(
    m.block("note", {}),
    m.check(() => {
      throw Error("broken");
    }, "Try again."),
    m.check(() => false, "Add a note."),
  );
  const result = m.safeParse(schema, { name: "note", props: {}, children: [] });
  expect(result.issues.map((i) => i.code)).toEqual(["check", "check"]);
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
