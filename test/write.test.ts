import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { TrailCard, link, marmotRidge, paragraph, strong, text } from "./fixtures/trail-card.ts";

function roundTrip<S extends m.BlockSchema>(schema: S, data: m.InferInput<S>) {
  const blocks: m.Block[] = [];
  const adapter: m.Adapter = {
    name: "capture",
    read: () => blocks,
    write: (block) => {
      blocks.push(block);
      return `<${block.name}>`;
    },
  };
  m.write(schema, data, { adapter });
  return m.safeParse(schema, blocks[0]!);
}

test("writes Comark fences, omits defaults, round-trips every fragment atom, and nests colons", () => {
  const parsed = m.safeParse(TrailCard, marmotRidge()).output as m.InferOutput<typeof TrailCard>;
  expect(roundTrip(TrailCard, parsed)).toEqual({
    success: true,
    output: parsed,
    issues: [],
    pending: [],
  });
  expect(
    m.write(TrailCard, { variant: "plain", title: "Hi", stats: [], body: [] }).split("\n")[0],
  ).toBe("::trail-card");

  const Guide = m.block("guide", {
    props: { days: m.number(), loop: m.boolean(), level: m.picklist(["easy", "hard"]) },
    fragments: {
      title: m.heading(m.text(), { depth: 3 }),
      intro: m.paragraph(),
      cover: m.image(),
      map: m.link(),
      legs: m.table({ leg: m.text(), km: m.number() }),
      steps: m.list(
        m.entry(
          { day: m.number(), plan: m.text(), note: m.optional(m.text()) },
          { separator: ";" },
        ),
        { ordered: true },
      ),
      track: m.code({ lang: "xml" }),
      warning: m.quote(),
    },
  });
  const data: m.InferOutput<typeof Guide> = {
    days: 2,
    loop: true,
    level: "hard",
    title: "Marmot Ridge",
    intro: [text("Two days, "), strong("one"), text(" hut.")],
    cover: { src: "/ridge.jpg", alt: "Ridge", title: "Dawn" },
    map: { href: "/m.pdf", text: "Map" },
    legs: [{ leg: "Hut", km: 4 }],
    steps: [{ day: 1, plan: "Walk", note: "early" }],
    track: { lang: "xml", meta: "route.gpx", value: "<gpx />" },
    warning: [paragraph("Snow until ", link("June", "/snow"), ".")],
  };
  expect(roundTrip(Guide, data)).toEqual({ success: true, output: data, issues: [], pending: [] });
  expect(
    m.write(m.block("wrap", {}), { body: [["badge", { tone: "new" }, paragraph("Open")]] }),
  ).toBe('::wrap\n:::badge{tone="new"}\nOpen\n:::\n::');
});

test("writes fixed columns with distinct keys that differ only in case", () => {
  const Card = m.block("card", {
    fragments: { rows: m.table({ ID: m.text(), id: m.text() }) },
  });

  expect(m.write(Card, { rows: [{ ID: "first", id: "second" }] })).toMatch(
    /\|\s*first\s*\|\s*second\s*\|/,
  );
});
