import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import { jsonRender, toCatalog } from "../src/json-render.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

const trailSpec = () =>
  JSON.parse(readFileSync(new URL("corpus/json-render-spec.json", import.meta.url), "utf8")) as {
    root: string;
    elements: Record<
      string,
      {
        type: string;
        props: Record<string, unknown>;
        children: string[];
        slots?: Record<string, string[]>;
      }
    >;
    state?: Record<string, unknown>;
  };

const adapter = jsonRender({ blocks: [TrailCard] });

test("reads, validates, round-trips, and builds catalog entries for json-render specs", () => {
  const spec = trailSpec();
  const [block] = adapter.read(JSON.stringify(spec));
  expect(adapter.errors(JSON.stringify(spec))).toEqual([]);
  expect(m.safeParse(TrailCard, block!).success).toBe(true);
  expect(JSON.parse(adapter.write(block!))).toEqual(spec);

  const catalog = toCatalog([TrailCard]);
  expect(Object.keys(catalog)).toEqual(["TrailCard", "Markdown"]);
  expect(catalog.TrailCard?.slots).toEqual(["default"]);
  const zodProps = z.fromJSONSchema(catalog.TrailCard?.props as never);
  expect(
    zodProps.safeParse({ ...spec.elements.card?.props, href: "https://example.com/a" }).success,
  ).toBe(true);
  expect(zodProps.safeParse({ title: "A", stats: [] }).success).toBe(false);
});

test("supports named slots, $state bindings, JSON patch streaming, key collision safety, and error reporting", () => {
  const Route = m.block("route", {
    title: "Route",
    props: { label: m.string(), owner: m.optional(m.bound(m.string())) },
    fragments: { steps: m.list(m.text(), { ordered: true }) },
  });
  const Tabs = m.block("tabs", {
    props: { sync: m.optional(m.string()) },
    fragments: { routes: m.array(Route), body: m.richText() },
  });
  const tabs = jsonRender({ blocks: [Tabs] });
  const spec = {
    root: "tabs",
    elements: {
      tabs: {
        type: "Tabs",
        props: { sync: "pm" },
        children: ["intro"],
        slots: { routes: ["north"] },
      },
      intro: { type: "Markdown", props: { content: "Pick one." }, children: [] },
      north: {
        type: "Route",
        props: { label: "North", owner: { $state: "/team/lead" }, steps: ["Go"] },
        children: [],
      },
    },
    state: { team: { lead: "Ada" } },
  };
  const blocks = tabs.read(JSON.stringify(spec));
  expect(blocks.map((b) => [b.name, b.props.id])).toEqual([
    ["tabs", "tabs"],
    ["route", "north"],
  ]);
  expect(blocks[1]?.bound).toEqual({ owner: "team.lead" });
  expect(JSON.parse(tabs.write(blocks[0]!))).toEqual(spec);

  // Patch stream with missing child marks open under partial
  const patchLines = [
    JSON.stringify({ op: "add", path: "/root", value: "card" }),
    JSON.stringify({ op: "add", path: "/elements/card", value: trailSpec().elements.card }),
  ].join("\n");
  expect(adapter.read(patchLines, { partial: true })[0]?.open).toBe(true);

  // Errors & variant guard
  expect(tabs.errors("not json").map((e) => e.code)).toEqual(["not-json"]);
  const badSpec = {
    root: "tabs",
    elements: {
      tabs: {
        type: "Tabs",
        props: {},
        children: ["missing"],
        slots: { routes: ["bad", "tabs"] },
        visible: true,
      },
      bad: { type: "Nope", props: {}, children: [] },
    },
  };
  expect(tabs.errors(JSON.stringify(badSpec)).map((e) => e.code)).toEqual([
    "ignored-field",
    "unknown-component",
    "cycle",
    "missing-child",
  ]);
  const Notice = m.block("notice", m.variant("type", [{ props: { type: m.picklist(["a"]) } }]));
  expect(() => toCatalog([Notice])).toThrow(TypeError);
});

const Day = m.block("day", {
  props: { label: m.string(), tags: m.optional(m.array(m.string())) },
  fragments: { body: m.richText() },
});
const Plan = m.block("plan", { fragments: { days: m.array(Day), body: m.richText() } });
const day = (label: string, children: string[]) => ({
  type: "Day",
  props: { label, tags: ["steep"] },
  children,
});
const text = (content: string) => ({ type: "Markdown", props: { content }, children: [] });
const patches = [
  { op: "add", path: "/root", value: "plan" },
  {
    op: "add",
    path: "/elements/plan",
    value: { type: "Plan", props: {}, children: ["a", "b"], slots: { days: ["one"] } },
  },
  { op: "add", path: "/elements/a", value: text("Bring **water**.") },
  { op: "add", path: "/elements/b", value: text("Bring **water**.") },
  { op: "add", path: "/elements/c", value: text("Go.") },
  { op: "add", path: "/elements/one", value: day("Ridge", ["c"]) },
  { op: "add", path: "/elements/one/props/tags/-", value: "dry" },
  { op: "add", path: "/elements/plan/slots/days/-", value: "two" },
  { op: "add", path: "/elements/two", value: day("Lake", []) },
  { op: "remove", path: "/elements/one/props/tags/0" },
  { op: "replace", path: "/elements/one/props/label", value: "Ridge {again}" },
].map((patch) => JSON.stringify(patch));
const partial = { partial: true };

test.each([
  ["patches", patches.join("\n")],
  ["a spec over many lines", `[${patches.join("\n,")}]`],
  ["text after a patch", patches.join(" x\n")],
])("streamed %s read as a new adapter reads them, at every length", (_, whole) => {
  const stream = jsonRender({ blocks: [Plan] });
  const lengths = Array.from({ length: whole.length + 1 }, (_, i) => i);
  // The connection drops halfway, and the source comes again from an earlier place.
  for (const length of [...lengths.slice(0, 400), ...lengths.slice(250)]) {
    const source = whole.slice(0, length);
    const fresh = jsonRender({ blocks: [Plan] });
    const got = stream.read(source, partial);
    const want = fresh.read(source, partial);
    expect(got).toEqual(want);
    if (got[0]) expect(stream.write(got[0])).toBe(fresh.write(want[0]!));
  }
});

test("a later patch changes no block already returned, and a changed block changes no later read", () => {
  const stream = jsonRender({ blocks: [Plan] });
  const returned: [unknown, string][] = [];
  for (let count = 1; count <= patches.length; count++) {
    const source = `${patches.slice(0, count).join("\n")}\n`;
    const kept = stream.read(source, partial);
    returned.push([kept, JSON.stringify(kept)]);
    const [first, ...nested] = stream.read(`${source}{"op"`, partial);
    expect(first?.children).toEqual(kept[0]?.children);
    if (first) first.children.length = 0;
    for (const block of nested) {
      block.props.label = "Edited";
      (block.props.tags as string[]).push("Edited");
    }
    expect(stream.read(`${source}{"op":`, partial)).toEqual(
      jsonRender({ blocks: [Plan] }).read(source, partial),
    );
  }
  for (const [blocks, then] of returned) expect(JSON.stringify(blocks)).toBe(then);
  // Two elements with one text keep their own keys.
  const [plan] = stream.read(`${patches.join("\n")}\n`, partial);
  expect(JSON.parse(stream.write(plan!)).elements.plan.children).toEqual(["a", "b"]);
});

test("two streams read by turns through one adapter stay apart", () => {
  const stream = jsonRender({ blocks: [Plan] });
  const other = patches.join("\n").replace("Ridge", "Coast");
  for (let length = 0; length <= other.length; length += 7) {
    for (const source of [patches.join("\n").slice(0, length), other.slice(0, length)]) {
      expect(stream.read(source, partial)).toEqual(
        jsonRender({ blocks: [Plan] }).read(source, partial),
      );
    }
  }
});

test("patches build elements with names inherited from Object as own entries", () => {
  for (const id of ["constructor", "__proto__"]) {
    const source = [
      { path: "/root", value: id },
      { path: `/elements/${id}/type`, value: "Day" },
      { path: `/elements/${id}/props`, value: { label: "Lake" } },
    ]
      .map((patch) => JSON.stringify(patch))
      .join("\n");
    const stream = jsonRender({ blocks: [Day] });
    expect(stream.read(source, partial)[0]?.props.label).toBe("Lake");
  }
});

test("state bindings and pending children use only own keys throughout a patch stream", () => {
  const stream = jsonRender({ blocks: [Day] });
  const source =
    [
      { path: "/root", value: "day" },
      {
        path: "/elements/day",
        value: {
          type: "Day",
          props: { label: { $state: "/__proto__/label" } },
          children: ["__proto__"],
        },
      },
      { path: "/state/__proto__/label", value: "Lake" },
    ]
      .map((patch) => JSON.stringify(patch))
      .join("\n") + "\n";
  expect(stream.read(source, partial)[0]?.open).toBe(true);
  const [day] = stream.read(
    source + JSON.stringify({ path: "/elements/__proto__", value: text("Go.") }),
    partial,
  );
  expect(day?.open).toBeUndefined();
  const written = JSON.parse(stream.write(day!));
  expect(Object.hasOwn(written.state, "__proto__")).toBe(true);
  expect(written.state.__proto__.label).toBe("Lake");
  expect(written.elements.day.children).toEqual(["__proto__"]);
});

test("an explicit state binding survives a value equal to its default", () => {
  const Card = m.block("card", { props: { label: m.optional(m.string(), "Lake") } });
  const stream = jsonRender({ blocks: [Card] });
  const source = JSON.stringify({
    root: "card",
    elements: {
      card: { type: "Card", props: { label: { $state: "/__proto__/label" } }, children: [] },
    },
    state: { ["__proto__"]: { label: "Lake" } },
  });
  const written = stream.write(stream.read(source)[0]!);
  expect(stream.read(written)[0]?.bound).toEqual({ label: "__proto__.label" });
});

test("state pointers preserve slashes and tildes in bound and unbound keys", () => {
  const Card = m.block("card", { props: { label: m.string() } });
  const stream = jsonRender({ blocks: [Card] });
  const label = { $state: "/__proto__/a~1b~01" };
  for (const state of [undefined, { ["__proto__"]: { "a/b~1": "Lake" } }]) {
    const source = JSON.stringify({
      root: "card",
      elements: { card: { type: "Card", props: { label }, children: [] } },
      state,
    });
    const written = stream.write(stream.read(source)[0]!);
    const card = stream.read(written)[0]!;
    expect(state ? card.bound : card.unbound).toEqual({ label: "__proto__.a/b~1" });
    if (state) expect(card.props.label).toBe("Lake");
  }
});
