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

test("a limit and unexpected trailing content wait on the last node", () => {
  const Summary = m.block("summary", {
    props: { trail: m.string() },
    fragments: { text: m.pipe(m.paragraph(m.text()), m.minLength(20)) },
  });
  const short = block("summary", {}, paragraph("A short"));
  expect(m.safeParse(Summary, short, { partial: true })).toEqual({
    success: false,
    output: { text: "A short" },
    issues: [],
    pending: ["trail", "text"],
  });
  expect(m.safeParse(Summary, short).issues.map((issue) => issue.code)).toEqual([
    "prop-missing",
    "too-short",
  ]);

  const Title = m.block("title", { fragments: { title: m.heading() } });
  const extra = block("title", {}, heading("Marmot Ridge"), paragraph("Bring"));
  expect(m.safeParse(Title, extra, { partial: true })).toMatchObject({ success: true, issues: [] });
  expect(m.safeParse(Title, extra).issues.map((issue) => issue.code)).toEqual([
    "content-unexpected",
  ]);
});
