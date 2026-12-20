import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { block, heading } from "./fixtures/trail-card.ts";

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

test("checks the block against the shape its picklist picked and writes it back", () => {
  expect(
    m.safeParse(Notice, block("notice", { type: "tip" }, heading("Start early"))).output,
  ).toEqual({ type: "tip", title: "Start early" });
  expect(
    m
      .safeParse(
        Notice,
        block("notice", { type: "tip", until: "2026-06-01" }, heading("Start early")),
      )
      .issues.map((issue) => issue.code),
  ).toEqual(["prop-unknown"]);
  expect(
    m.write(Notice, {
      type: "closed",
      until: "2026-06-01",
      reason: "Rockfall.",
      detours: ["Lake path"],
    }),
  ).toBe('::notice{type="closed" until="2026-06-01"}\nRockfall.\n\n- Lake path\n::');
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

test("a variant on a fragment selects, writes, prompts, and runs per-shape checks before block checks", () => {
  const Chart = m.pipe(
    m.block(
      "chart",
      m.variant("spec", [
        m.pipe(
          {
            props: { title: m.optional(m.string()) },
            fragments: { spec: m.code({ lang: "vega-lite" }) },
          },
          m.check(({ spec }) => spec.value.startsWith("{"), "Write the spec as one JSON object.", {
            id: "spec-json",
            path: ["spec"],
          }),
        ),
        m.pipe(
          {
            props: { type: m.optional(m.picklist(["bar", "line"])) },
            fragments: { points: m.list(m.text()) },
          },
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
  const spec: m.Node = [
    "pre",
    { language: "vega-lite" },
    ["code", { class: "language-vega-lite" }, "{}"],
  ];
  const item = (value: string): m.Node => ["li", {}, ...(value === "" ? [] : [value])];
  const read = (props: Record<string, unknown>, ...children: m.Node[]) =>
    m.safeParse(Chart, { name: "chart", props, children });

  expect(read({ title: "A" }, spec).output).toEqual({
    title: "A",
    spec: { lang: "vega-lite", value: "{}" },
  });
  expect(read({ type: "bar" }, spec).issues.map((issue) => issue.code)).toEqual(["prop-unknown"]);
  expect(read({}).issues.map((issue) => issue.code)).toEqual(["fragment-missing"]);
  expect(read({}, ["ul", {}, item("")]).issues.map(({ rule, message }) => [rule, message])).toEqual(
    [
      [undefined, "chart, points item 1: Write the point."],
      [undefined, "chart: Add a second point."],
    ],
  );
  expect(read({}, ["ul", {}, item("One"), item("Two")]).issues).toEqual([]);

  expect(m.write(Chart, { spec: { lang: "vega-lite", value: "{}" } })).toContain("```vega-lite");
  expect(m.write(Chart, { points: ["One"] })).toBe("::chart\n- One\n::");
  expect(m.prompt([Chart])).toContain("With a `vega-lite` code block (`spec`):\nProps");
  expect(m.prompt([Chart])).toContain("Without `spec`:\nProps");
});
