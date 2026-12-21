import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { block, heading, list, paragraph } from "./fixtures/trail-card.ts";

const Notice = m.block(
  "notice",
  m.variant("type", [
    {
      description: "A closed trail.",
      props: { type: m.picklist(["closed"]), until: m.string() },
      fragments: { reason: m.paragraph(m.text()), detours: m.list(m.text()) },
    },
    {
      description: "A tip.",
      props: { type: m.picklist(["weather", "tip"]) },
      fragments: { title: m.heading() },
    },
  ]),
);

test("prop variant picks shape, validates, reports unknown/missing, writes, and describes shapes", () => {
  const closed = block(
    "notice",
    { type: "closed", until: "2026-06-01" },
    paragraph("Rockfall."),
    list("Lake path"),
  );
  expect(m.safeParse(Notice, closed)).toMatchObject({
    success: true,
    output: { type: "closed", until: "2026-06-01", reason: "Rockfall.", detours: ["Lake path"] },
  });
  expect(
    m
      .safeParse(Notice, block("notice", { type: "tip", until: "x" }, heading("Hi")))
      .issues.map((i) => i.code),
  ).toEqual(["prop-unknown"]);
  expect(
    m.safeParse(Notice, block("notice", { type: "storm" }, heading("Hi"))).issues[0]?.code,
  ).toBe("variant-unknown");
  expect(m.safeParse(Notice, block("notice", {}, heading("Hi"))).issues[0]?.code).toBe(
    "variant-unknown",
  );
  expect(() => m.variant("type", [{ props: { type: m.string() } }])).toThrow(TypeError);
  expect(
    m.write(Notice, {
      type: "closed",
      until: "2026-06-01",
      reason: "Rockfall.",
      detours: ["Lake"],
    }),
  ).toBe('::notice{type="closed" until="2026-06-01"}\nRockfall.\n\n- Lake\n::');
  expect(m.toJsonSchema(Notice).oneOf).toHaveLength(2);
  expect(m.prompt([Notice])).toContain('When `type` is `"weather"` or `"tip"`:');
});

test("fragment variant switches on presence and runs per-shape and block checks", () => {
  const Chart = m.pipe(
    m.block(
      "chart",
      m.variant("spec", [
        m.pipe(
          {
            props: { title: m.optional(m.string()) },
            fragments: { spec: m.code({ lang: "vega-lite" }) },
          },
          m.check(({ spec }) => spec.value.startsWith("{"), "Write JSON.", {
            id: "spec-json",
            path: ["spec"],
          }),
        ),
        m.pipe(
          {
            props: { type: m.optional(m.picklist(["bar", "line"])) },
            fragments: { points: m.list(m.text()) },
          },
          m.check(({ points }) => points.every(Boolean), "Write point."),
        ),
      ]),
    ),
    m.check((c) => "spec" in c || c.points.length > 1, "Add a second point."),
  );
  expect(
    m.safeParse(Chart, block("chart", {}, ["pre", { language: "vega-lite" }, ["code", {}, "[]"]]))
      .issues[0],
  ).toMatchObject({ rule: "spec-json", path: ["spec"] });
  expect(m.safeParse(Chart, block("chart", {}, list(""))).issues).toHaveLength(2);
  expect(m.safeParse(Chart, block("chart", {}, list("A", "B"))).success).toBe(true);
  expect(m.write(Chart, { spec: { lang: "vega-lite", value: "{}" } })).toContain("```vega-lite");
  expect(m.write(Chart, { points: ["One"] })).toBe("::chart\n- One\n::");
  expect(m.prompt([Chart])).toContain("With a `vega-lite` code block (`spec`):\nProps");
  expect(m.prompt([Chart])).toContain("Without `spec`:\nProps");
});
