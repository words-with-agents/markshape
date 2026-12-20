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
