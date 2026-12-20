import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { TrailCard, link, marmotRidge, paragraph, strong, text } from "./fixtures/trail-card.ts";

/** An adapter that keeps the block it is asked to write, so a test reads it back without a parser. */
function capture(): m.Adapter & { blocks: m.Block[] } {
  const blocks: m.Block[] = [];
  return {
    name: "capture",
    blocks,
    read: () => blocks,
    write: (block) => {
      blocks.push(block);
      return `<${block.name}>`;
    },
  };
}

function roundTrip<S extends m.BlockSchema>(schema: S, data: m.InferInput<S>) {
  const adapter = capture();
  m.write(schema, data, { adapter });
  return m.safeParse(schema, adapter.blocks[0] ?? { name: "", props: {}, children: [] });
}

test("writes the trail card as a Comark fence", () => {
  const { output } = m.safeParse(TrailCard, marmotRidge());

  expect(m.write(TrailCard, output as m.InferOutput<typeof TrailCard>)).toBe(
    [
      '::trail-card{href="/routes/marmot-ridge" variant="outline"}',
      "## Marmot Ridge",
      "",
      "- Distance: **8** km",
      "- Climb: 320 m",
      "",
      "Download [the map](/maps/marmot.pdf) before you lose signal.",
      "::",
    ].join("\n"),
  );
});

test("leaves out a prop at its default and one that is not set", () => {
  const data = { variant: "plain" as const, title: "Marmot Ridge", stats: [], body: [] };

  expect(m.write(TrailCard, data).split("\n")[0]).toBe("::trail-card");
});

test("what it writes parses back to the data", () => {
  const parsed = m.safeParse(TrailCard, marmotRidge());
  const data = parsed.output as m.InferOutput<typeof TrailCard>;

  expect(roundTrip(TrailCard, data)).toEqual({
    success: true,
    output: data,
    issues: [],
    pending: [],
  });
});

test("every fragment atom writes a node that reads back", () => {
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
    cover: { src: "/ridge.jpg", alt: "The ridge at dawn", title: "Dawn" },
    map: { href: "/maps/marmot.pdf", text: "The map" },
    legs: [
      { leg: "Hut to pass", km: 4 },
      { leg: "Pass to summit", km: 2 },
    ],
    steps: [
      { day: 1, plan: "Walk to the hut" },
      { day: 2, plan: "Summit", note: "start early" },
    ],
    track: { lang: "xml", meta: "route.gpx", value: "<gpx />" },
    warning: [paragraph("Snow until ", link("June", "/snow"), ".")],
  };

  expect(roundTrip(Guide, data)).toEqual({ success: true, output: data, issues: [], pending: [] });
  expect(m.write(Guide, data)).toBe(
    [
      '::guide{:days="2" loop level="hard"}',
      "### Marmot Ridge",
      "",
      "Two days, **one** hut.",
      "",
      '![The ridge at dawn](/ridge.jpg "Dawn")',
      "",
      "[The map](/maps/marmot.pdf)",
      "",
      "| leg | km |",
      "| --- | --- |",
      "| Hut to pass | 4 |",
      "| Pass to summit | 2 |",
      "",
      "1. 1; Walk to the hut",
      "2. 2; Summit; start early",
      "",
      "```xml route.gpx",
      "<gpx />",
      "```",
      "",
      "> Snow until [June](/snow).",
      "::",
    ].join("\n"),
  );
});

test("writes a nested block with one more colon", () => {
  const Wrapper = m.block("wrapper", { fragments: { body: m.richText() } });
  const inner: m.Node = ["badge", { tone: "new" }, paragraph("Open")];
  const { output } = m.safeParse(Wrapper, { name: "wrapper", props: {}, children: [inner] });

  expect(m.write(Wrapper, output as m.InferOutput<typeof Wrapper>)).toBe(
    '::wrapper\n:::badge{tone="new"}\nOpen\n:::\n::',
  );
});

test("writes fixed columns with distinct keys that differ only in case", () => {
  const Card = m.block("card", {
    fragments: { rows: m.table({ ID: m.text(), id: m.text() }) },
  });

  expect(m.write(Card, { rows: [{ ID: "first", id: "second" }] })).toMatch(
    /\|\s*first\s*\|\s*second\s*\|/,
  );
});

test("writes an empty table row for each gap in a sparse array", () => {
  const Guide = m.block("guide", { fragments: { rows: m.table({ id: m.text() }) } });
  const rows: { id: string }[] = [];
  rows.length = 1;

  expect(m.write(Guide, { rows })).toBe("::guide\n| id |\n| --- |\n|  |\n::");
});
