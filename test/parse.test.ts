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
