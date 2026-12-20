import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { TrailCard, block, heading, list, paragraph, strong, text } from "./fixtures/trail-card.ts";

const distance = [text("Distance: "), strong("8"), text(" km")];

test("a problem before the last node is still reported, and a whole block succeeds", () => {
  const broken = block(
    "trail-card",
    {},
    heading("Marmot Ridge"),
    list("Climb 320 m"),
    paragraph("Bring"),
  );
  expect(m.safeParse(TrailCard, broken, { partial: true })).toMatchObject({
    issues: [{ code: "entry-separator" }],
    pending: [],
  });

  const whole = block("trail-card", {}, heading("Marmot Ridge"), list(distance));
  expect(m.safeParse(TrailCard, whole, { partial: true })).toMatchObject({
    success: true,
    pending: [],
  });
});

test("content no fragment takes waits while it is the last node", () => {
  const Title = m.block("title", { fragments: { title: m.heading() } });
  const card = block("title", {}, heading("Marmot Ridge"), paragraph("Bring"));

  expect(m.safeParse(Title, card, { partial: true })).toMatchObject({ success: true, issues: [] });
  expect(m.safeParse(Title, card).issues.map((issue) => issue.code)).toEqual([
    "content-unexpected",
  ]);
});
