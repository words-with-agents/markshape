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
  expect(m.prompt([Notice])).toBe(
    [
      "### `::notice`",
      'When `type` is `"closed"`:',
      "A closed trail: the reason, then the detours.",
      'Props: `type` (`"closed"`), `until` (text).',
      "Fragments, in this order: paragraph (`reason`), bullet items (`detours`).",
      "```md",
      '::notice{type="closed" until="text"}',
      "Text",
      "",
      "- Text",
      "::",
      "```",
      'When `type` is `"weather"` or `"tip"`:',
      "A weather warning or a tip: one heading.",
      'Props: `type` (`"weather"` | `"tip"`).',
      "Fragments: heading (`title`).",
      "```md",
      '::notice{type="weather"}',
      "## Title",
      "::",
      "```",
    ].join("\n"),
  );
  expect(m.toJsonSchema(Notice).oneOf).toHaveLength(2);
});

test("a variant on a fragment reads the shape whose fragment is there", () => {
  const Chart = m.block(
    "chart",
    m.variant("spec", [
      {
        props: { title: m.optional(m.string()) },
        fragments: { spec: m.code({ lang: "vega-lite" }) },
      },
      {
        props: { type: m.optional(m.picklist(["bar", "line"])) },
        fragments: { note: m.paragraph(m.text()) },
      },
    ]),
  );
  const spec: m.Node = { type: "code", attrs: { lang: "vega-lite" }, value: "{}" };
  const note: m.Node = { type: "paragraph", children: [{ type: "text", value: "Hi" }] };
  const read = (
    props: Record<string, unknown>,
    ...children: m.Node[]
  ): m.Result<m.InferOutput<typeof Chart>> =>
    m.safeParse(Chart, { name: "chart", props, children });

  expect(read({ title: "A" }, spec).output).toEqual({
    title: "A",
    spec: { lang: "vega-lite", value: "{}" },
  });
  expect(read({ type: "bar" }, note).output).toEqual({ type: "bar", note: "Hi" });
  expect(read({ type: "bar" }, spec).issues.map((issue) => issue.code)).toEqual(["prop-unknown"]);
  expect(
    m
      .safeParse(Chart, { name: "chart", props: {}, children: [] })
      .issues.map((issue) => issue.code),
  ).toEqual(["fragment-missing"]);
  expect(m.write(Chart, { spec: { lang: "vega-lite", value: "{}" } })).toContain("```vega-lite");
  expect(m.write(Chart, { note: "Hi" })).toBe("::chart\nHi\n::");
  expect(m.prompt([Chart])).toContain("With a `vega-lite` code block (`spec`):\nProps");
  expect(m.prompt([Chart])).toContain("Without `spec`:\nProps");
});

test("a shape of a variant has checks of its own, which see that shape alone", () => {
  const Chart = m.pipe(
    m.block(
      "chart",
      m.variant("spec", [
        m.pipe(
          { fragments: { spec: m.code({ lang: "vega-lite" }) } },
          m.check(({ spec }) => spec.value.startsWith("{"), "Write the spec as one JSON object.", {
            id: "spec-json",
            path: ["spec"],
          }),
        ),
        m.pipe(
          { fragments: { points: m.list(m.text()) } },
          m.check(
            ({ points }) =>
              points.flatMap((point, index) => (point === "" ? [{ path: ["points", index] }] : [])),
            "Write the point.",
          ),
        ),
      ]),
    ),
    m.check((chart) => "spec" in chart || chart.points.length > 1, "Add a second point."),
  );
  const told = (...children: m.Node[]): unknown[] =>
    m
      .safeParse(Chart, { name: "chart", props: {}, children })
      .issues.map(({ rule, message }) => [rule, message]);
  const item = (value: string): m.Node => ({
    type: "item",
    children: value === "" ? [] : [{ type: "text", value }],
  });

  expect(told({ type: "code", attrs: { lang: "vega-lite" }, value: "[]" })).toEqual([
    ["spec-json", "chart, spec: Write the spec as one JSON object."],
  ]);
  // The other shape's check, with the path told by this shape's list, and then the block's.
  expect(told({ type: "list", children: [item("")] })).toEqual([
    [undefined, "chart, points item 1: Write the point."],
    [undefined, "chart: Add a second point."],
  ]);
  expect(told({ type: "list", children: [item("One"), item("Two")] })).toEqual([]);
});
