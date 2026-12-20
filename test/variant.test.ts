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

  for (const result of [wrong, missing])
    expect(result.issues).toMatchObject([{ code: "variant-unknown", path: ["type"] }]);
});

test("throws when a shape does not give the key as a picklist", () => {
  expect(() => m.variant("type", [{ props: { type: m.string() } }])).toThrow(TypeError);
  expect(() => m.variant("type", [{ fragments: { title: m.heading() } }])).toThrow(TypeError);
});

test("a shape of a variant has checks of its own, which see that shape alone", () => {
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
  const code = (value: string): m.Node => [
    "pre",
    { language: "vega-lite" },
    ["code", { class: "language-vega-lite" }, value],
  ];
  const item = (value: string): m.Node => ["li", {}, ...(value === "" ? [] : [value])];
  const read = (props: Record<string, unknown>, ...children: m.Node[]) =>
    m.safeParse(Chart, { name: "chart", props, children });

  const spec = code("{}");
  expect(read({}, code("[]")).issues).toMatchObject([
    { rule: "spec-json", message: "chart, spec: Write the spec as one JSON object." },
  ]);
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
