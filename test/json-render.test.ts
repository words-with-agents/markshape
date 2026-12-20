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
