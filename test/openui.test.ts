import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { openui, toLibrarySpec } from "../src/openui.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

const { program } = JSON.parse(
  readFileSync(new URL("corpus/openui-program.json", import.meta.url), "utf8"),
) as { program: string[] };
const trailProgram = program.join("\n");
const adapter = openui({ blocks: [TrailCard] });

test("reads, validates, round-trips, and describes OpenUI library specs", () => {
  const [block] = adapter.read(trailProgram);
  expect(adapter.errors(trailProgram)).toEqual([]);
  expect(m.safeParse(TrailCard, block!).success).toBe(true);
  expect(adapter.write(block!)).toBe(trailProgram);

  const spec = toLibrarySpec([TrailCard], { root: "trail-card" });
  expect(spec.root).toBe("TrailCard");
  expect(spec.components.TrailCard?.signature).toBe(
    'TrailCard(title: string, stats: {label: string, value: string}[], body?: (TrailCard | Markdown)[], href?: string, variant?: "plain" | "outline")',
  );
  expect(() => toLibrarySpec([TrailCard], { root: "nope" })).toThrow(TypeError);
});

test("handles fenced programs, references, partial mode, errors, and variant rejection", () => {
  const Route = m.block("route", {
    props: { label: m.string(), grade: m.optional(m.number()) },
    fragments: { steps: m.list(m.text(), { ordered: true }) },
  });
  const Tabs = m.block("tabs", {
    props: { sync: m.optional(m.string()) },
    fragments: { routes: m.array(Route), body: m.richText() },
  });
  const tabs = openui({ blocks: [Tabs] });
  const fenced = [
    "```openui",
    'root = Tabs([north], ["Pick a face."], "pm") // entry',
    'north = Route(["Start"], "North", 4.5)',
    "```",
  ].join("\n");
  const blocks = tabs.read(fenced);
  expect(tabs.errors(fenced)).toEqual([]);
  expect(m.safeParse(Tabs, blocks[0]!).output).toMatchObject({
    sync: "pm",
    routes: [{ label: "North", grade: 4.5, steps: ["Start"] }],
  });
  expect(tabs.read(tabs.write(blocks[0]!))).toEqual(blocks);

  const bad = [
    "$s = 'x'",
    "root = Tabs([chart, later, loop])",
    "chart = Bar([1])",
    "loop = Route([loop], 'L')",
  ].join("\n");
  expect(tabs.errors(bad).map((e) => e.code)).toEqual([
    "expression",
    "unknown-component",
    "missing-reference",
    "cycle",
  ]);
  expect(tabs.read(bad, { partial: true })[0]?.open).toBe(true);
  expect(tabs.errors("no statements").map((e) => e.code)).toEqual(["missing-root"]);

  const Notice = m.block("notice", m.variant("type", [{ props: { type: m.picklist(["a"]) } }]));
  expect(() => toLibrarySpec([Notice])).toThrow(TypeError);
});

const Day = m.block("day", {
  props: { label: m.string(), tags: m.optional(m.array(m.string())) },
  fragments: { body: m.richText() },
});
const Plan = m.block("plan", { fragments: { days: m.array(Day), body: m.richText() } });
const plan = [
  'root = Plan([one, two], ["Bring **water**.", note])',
  'one = Day("Ridge", [note], ["steep", "dry"]) // a comment',
  'note = Markdown("Bring **water**.")',
  'two = Day("Lake", [',
  '  "Swim # here."',
  "])",
  'one = Day("Ridge again", ["Go."], ["flat"])',
  // A reference to `two` until its next character, which makes it more than a reference.
  "note = two ? 1 : 2",
  'two = Day("Lake again", [note])',
].join("\n");
const partial = { partial: true };

test.each([
  ["plain", plan],
  ["fenced", ["Introduction", "```openui", plan, "```", "End"].join("\n")],
  [
    "split across fences",
    [plan, "```", plan, "```", "Ignored", "```", 'one = Day("New", [])', "```"].join("\n"),
  ],
])("a %s program reads as a new adapter reads it, at every length", (_, whole) => {
  const stream = openui({ blocks: [Plan] });
  const lengths = Array.from({ length: whole.length + 1 }, (_, i) => i);
  // The connection drops halfway, and the program comes again from an earlier place.
  for (const length of [...lengths.slice(0, 200), ...lengths.slice(90)]) {
    const source = whole.slice(0, length);
    const fresh = openui({ blocks: [Plan] });
    const got = stream.read(source, partial);
    const want = fresh.read(source, partial);
    expect(got).toEqual(want);
    if (got[0]) expect(stream.write(got[0])).toBe(fresh.write(want[0]!));
  }
});

test("a chunk that ends no statement isolates nested blocks and prose from other reads", () => {
  const stream = openui({ blocks: [Plan] });
  const source = `${plan}\n`;
  const [before, day] = stream.read(`${source}thr`, partial);
  day!.props.label = "Edited";
  (day!.props.tags as string[]).push("Edited");
  day!.children.length = 0;
  const prose = before!.children.at(-1);
  if (Array.isArray(prose)) prose[2] = "Edited";
  before!.children.length = 1;
  const next = stream.read(`${source}three = Day(`, partial);
  expect(next).toEqual(openui({ blocks: [Plan] }).read(source));
  expect(next[0]!.children.at(-1)).not.toBe(prose);
  next[1]!.props.label = "Changed later";
  expect(m.safeParse(Plan, before!).output).toMatchObject({ days: [{ label: "Edited" }] });
  expect(m.safeParse(Plan, next[0]!).output).toMatchObject({
    days: [{ label: "Changed later", tags: ["flat"] }, {}],
  });
});

test("another program, or one whose fences come late, goes on from nothing", () => {
  const stream = openui({ blocks: [Plan] });
  const other = 'root = Plan([], ["Other."])\n';
  for (const source of [`${plan}\n`, other, `${plan}\n\`\`\`\n${other}`, `${plan}\nx = `, other]) {
    expect(stream.read(source, partial)).toEqual(openui({ blocks: [Plan] }).read(source, partial));
  }
});
