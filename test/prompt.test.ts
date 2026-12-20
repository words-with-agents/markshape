import { expect, test } from "vite-plus/test";

import * as m from "../src/index.ts";

const Summary = m.block("summary", {
  description: "One short paragraph for the top of a route page.",
  props: {
    days: m.number(),
    loop: m.optional(m.boolean()),
    code: m.pipe(m.string(), m.maxLength(4), m.regex(/^[A-Z]+$/, "Write capitals.")),
  },
  fragments: {
    title: m.optional(m.pipe(m.heading(m.text(), { depth: 3 }), m.maxLength(60))),
    text: m.pipe(m.paragraph(), m.maxWords(40)),
    legs: m.pipe(m.table({ leg: m.text(), km: m.number() }), m.minLength(1)),
    steps: m.pipe(m.list(m.text(), { ordered: true }), m.maxLength(5)),
    track: m.optional(m.code({ lang: "xml" })),
    notes: m.pipe(m.richText(), m.minLength(1)),
  },
});

test("puts every limit in words", () => {
  expect(m.prompt([Summary])).toBe(
    [
      "### `::summary`",
      "One short paragraph for the top of a route page.",
      "Props: `days` (number), `loop` (optional `true` or `false`), `code` (text of up to 4 characters, matching `/^[A-Z]+$/`).",
      "Fragments, in this order: optional level 3 heading of up to 60 characters (`title`), paragraph of up to 40 words (`text`), table with the columns `leg`, `km` and at least 1 row (`legs`), up to 5 numbered items (`steps`), optional `xml` code block (`track`), body (`notes`).",
      "```md",
      '::summary{:days="1" code="text"}',
      "Text",
      "",
      "| leg | km |",
      "| --- | --- |",
      "| Leg | 1 |",
      "",
      "1. Text",
      "",
      "Text",
      "::",
      "```",
    ].join("\n"),
  );
});

test("throws when an example does not parse", () => {
  const Broken = m.block("broken", {
    fragments: { stats: m.pipe(m.list(m.text()), m.minLength(2)) },
    example: { stats: ["Distance: 8 km"] },
  });

  expect(() => m.prompt([Broken])).toThrow(
    "The example of broken does not parse. broken, stats: it has 1 item and needs at least 2. Add 1 more.",
  );
});

test("prints a placeholder example from the atoms when a block has none", () => {
  const Stop = m.block("stop", {
    props: {
      kind: m.picklist(["hut", "pass"]),
      name: m.pipe(m.string(), m.meta({ placeholder: "Marmot hut" })),
      beds: m.number(),
      open: m.boolean(),
      note: m.optional(m.string()),
      colour: m.optional(m.string(), "red"),
    },
    fragments: {
      title: m.heading(),
      stats: m.list(m.entry({ label: m.text(), value: m.text() })),
      legs: m.table({ leg: m.text(), km: m.number() }),
      remark: m.optional(m.paragraph()),
    },
  });

  expect(m.prompt([Stop]).split("```md\n")[1]).toBe(
    [
      '::stop{kind="hut" name="Marmot hut" :beds="1" open}',
      "## Title",
      "",
      "- Label: Value",
      "",
      "| leg | km |",
      "| --- | --- |",
      "| Leg | 1 |",
      "::",
      "```",
    ].join("\n"),
  );
});
