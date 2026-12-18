import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { block, heading, list, paragraph } from "./fixtures/trail-card.ts";

const Notice = m.block(
  "notice",
  m.variant("type", [
    {
      description: "A closed trail: the reason, then the detours.",
      props: { type: m.picklist(["closed"]), until: m.string() },
      fragments: { reason: m.paragraph(m.text()), detours: m.list(m.text()) },
    },
    {
      description: "A weather warning or a tip: one heading.",
      props: { type: m.picklist(["weather", "tip"]) },
      fragments: { title: m.heading() },
    },
  ]),
);

test("picks the shape whose picklist holds the prop's value", () => {
  const closed = block(
    "notice",
    { type: "closed", until: "2026-06-01" },
    paragraph("Rockfall above the hut."),
    list("Take the lake path."),
  );

  expect(m.safeParse(Notice, closed)).toMatchObject({
    success: true,
    output: {
      type: "closed",
      until: "2026-06-01",
      reason: "Rockfall above the hut.",
      detours: ["Take the lake path."],
    },
  });
  expect(
    m.safeParse(Notice, block("notice", { type: "tip" }, heading("Start early"))).output,
  ).toEqual({
    type: "tip",
    title: "Start early",
  });
});

test("checks the block against the shape it picked", () => {
  const { issues } = m.safeParse(
    Notice,
    block("notice", { type: "tip", until: "2026-06-01" }, heading("Start early")),
  );

  expect(issues.map((issue) => issue.code)).toEqual(["prop-unknown"]);
});

test("reports a value that matches no variant, and a missing one", () => {
  const wrong = m.safeParse(Notice, block("notice", { type: "storm" }, heading("Start early")));
  const missing = m.safeParse(Notice, block("notice", {}, heading("Start early")));

  expect(wrong).toEqual({
    success: false,
    output: {},
    pending: [],
    issues: [
      {
        code: "variant-unknown",
        message:
          'notice "Start early", type: "storm" matches no variant. Write "closed", "weather" or "tip".',
        path: ["type"],
        block: "notice",
        label: "Start early",
        where: "type",
        problem: '"storm" matches no variant.',
        fix: 'Write "closed", "weather" or "tip".',
        received: "storm",
      },
    ],
  });
  expect(missing.issues[0]).toMatchObject({
    code: "variant-unknown",
    message: 'notice "Start early", type: the prop is missing. Write "closed", "weather" or "tip".',
  });
});

test("throws when a shape does not give the key as a picklist", () => {
  expect(() => m.variant("type", [{ props: { type: m.string() } }])).toThrow(TypeError);
  expect(() => m.variant("type", [{ fragments: { title: m.heading() } }])).toThrow(TypeError);
});

test("writes and describes each shape", () => {
  const data = {
    type: "closed" as const,
    until: "2026-06-01",
    reason: "Rockfall.",
    detours: ["Lake path"],
  };

  expect(m.write(Notice, data)).toBe(
    '::notice{type="closed" until="2026-06-01"}\nRockfall.\n\n- Lake path\n::',
  );
  expect(m.library([Notice]).prompt()).toBe(
    [
      "### `::notice`",
      'When `type` is `"closed"`:',
      "A closed trail: the reason, then the detours.",
      'Props: `type` (`"closed"`), `until` (text).',
      "Fragments: paragraph (`reason`), bullet items (`detours`).",
      'When `type` is `"weather"` or `"tip"`:',
      "A weather warning or a tip: one heading.",
      'Props: `type` (`"weather"` | `"tip"`).',
      "Fragments: heading (`title`).",
    ].join("\n"),
  );
  expect(m.toJsonSchema(Notice).oneOf).toHaveLength(2);
});
