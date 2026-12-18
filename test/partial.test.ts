import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { TrailCard, block, heading, list, paragraph, strong, text } from "./fixtures/trail-card.ts";

const distance = [text("Distance: "), strong("8"), text(" km")];

test("a fragment that has not arrived is pending, not an issue", () => {
  const card = {
    ...block("trail-card", { variant: "outline" }, heading("Marmot Ridge")),
    open: true,
  };

  expect(m.safeParse(TrailCard, card, { partial: true })).toEqual({
    success: false,
    output: { variant: "outline", title: "Marmot Ridge", body: [] },
    issues: [],
    pending: ["stats"],
  });
  expect(m.safeParse(TrailCard, card).issues.map((issue) => issue.code)).toEqual([
    "fragment-missing",
  ]);
  expect(m.safeParse(TrailCard, card).pending).toEqual([]);
});

test("the last node raises no issue while it is being written", () => {
  const card = block("trail-card", {}, heading("Marmot Ridge"), list(distance, "Climb"));
  const streaming = m.safeParse(TrailCard, card, { partial: true });

  expect(streaming.issues).toEqual([]);
  expect(streaming.pending).toEqual(["stats"]);
  expect(streaming.output.stats).toEqual([
    { label: "Distance", value: [strong("8"), text(" km")] },
  ]);
  expect(m.safeParse(TrailCard, card).issues.map((issue) => issue.code)).toEqual([
    "entry-separator",
  ]);
});

test("a problem before the last node is still reported", () => {
  const card = block(
    "trail-card",
    {},
    heading("Marmot Ridge"),
    list("Climb 320 m"),
    paragraph("Bring"),
  );
  const streaming = m.safeParse(TrailCard, card, { partial: true });

  expect(streaming.issues.map((issue) => issue.code)).toEqual(["entry-separator"]);
  expect(streaming.pending).toEqual([]);
});

test("a limit on the last node waits, and its value is kept", () => {
  const Summary = m.block("summary", {
    props: { trail: m.string() },
    fragments: { text: m.pipe(m.paragraph(m.text()), m.minLength(20)) },
  });
  const card = block("summary", {}, paragraph("A short"));

  expect(m.safeParse(Summary, card, { partial: true })).toEqual({
    success: false,
    output: { text: "A short" },
    issues: [],
    pending: ["trail", "text"],
  });
  expect(m.safeParse(Summary, card).issues.map((issue) => issue.code)).toEqual([
    "prop-missing",
    "too-short",
  ]);
});

test("content no fragment takes waits while it is the last node", () => {
  const Title = m.block("title", { fragments: { title: m.heading() } });
  const card = block("title", {}, heading("Marmot Ridge"), paragraph("Bring"));

  expect(m.safeParse(Title, card, { partial: true })).toMatchObject({ success: true, issues: [] });
  expect(m.safeParse(Title, card).issues.map((issue) => issue.code)).toEqual([
    "content-unexpected",
  ]);
});

test("a block that is whole succeeds with partial too", () => {
  const card = block("trail-card", {}, heading("Marmot Ridge"), list(distance));

  expect(m.safeParse(TrailCard, card, { partial: true })).toMatchObject({
    success: true,
    pending: [],
  });
});
