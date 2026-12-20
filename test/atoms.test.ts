import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { block, paragraph, strong } from "./fixtures/trail-card.ts";

const flag = m.flag(m.picklist(["x", "y"]));
test.each<[m.Scalar<unknown>, unknown, unknown]>([
  [m.string(), "ridge", "ridge"],
  [m.optional(m.string(), "fallback"), undefined, "fallback"],
  [m.number(), "-3.5", -3.5],
  [m.number(), "+2", 2],
  [m.number(), " 7 ", 7],
  [m.boolean(), "true", true],
  [flag, false, false],
  [m.number(), ".5", 0.5],
  [m.boolean(), "false", false],
  [flag, true, true],
  [flag, "false", false],
  [flag, "x", "x"],
  [m.array(m.number()), ["2", 3], [2, 3]],
])("reads %j from %j", (atom, raw, value) => {
  const schema = m.block("demo", { props: { value: atom } });
  expect(m.safeParse(schema, block("demo", { value: raw }))).toMatchObject({
    success: true,
    output: { value },
  });
});
test.each<[m.Scalar<unknown>, unknown, string]>([
  [m.string(), true, "prop-invalid"],
  [m.string(), undefined, "prop-missing"],
  [m.boolean(), "yes", "prop-invalid"],
  [m.string(), ["hut", "pass"], "prop-invalid"],
  [m.string(), { hut: true }, "prop-invalid"],
  [flag, "off", "prop-invalid"],
  [m.pipe(m.string(), m.minLength(2)), "a", "too-short"],
  [m.pipe(m.number(), m.minValue(1)), 0, "too-small"],
  [m.pipe(m.number(), m.maxValue(1)), 2, "too-large"],
  [m.pipe(m.number(), m.integer()), 2.5, "not-integer"],
  ...["0x10", "1e3", "Infinity", "1,200", "8.", "4px", ""].map(
    (raw): [m.Scalar<number>, string, string] => [m.number(), raw, "prop-invalid"],
  ),
])("rejects %j from %j", (atom, raw, code) => {
  const schema = m.block("demo", { props: { value: atom } });
  expect(m.safeParse(schema, block("demo", { value: raw })).issues).toMatchObject([
    { path: ["value"], code },
  ]);
});
test("word limits count across marks", () => {
  const schema = m.block("demo", { fragments: { intro: m.pipe(m.paragraph(), m.maxWords(3)) } });
  const input = block("demo", {}, paragraph("Bring ", strong("water"), " and a map."));
  expect(m.safeParse(schema, input).issues).toMatchObject([
    { code: "too-many-words", fix: "Cut 2." },
  ]);
});
test("an array cannot repeat an atom that takes all matching nodes", () => {
  expect(() => m.array(m.richText())).toThrow(TypeError);
  expect(() => m.array(m.array(m.code()))).toThrow(TypeError);
  expect(() => m.array(m.array(m.string()))).toThrow(TypeError);
});

test("array issues fall back to the block line when an item has no line", () => {
  const value = m.array(m.pipe(m.heading(m.text()), m.maxWords(2)));
  const result = m.safeParse(m.block("demo", { fragments: { value } }), {
    name: "demo",
    props: {},
    line: 1,
    children: [
      ["h2", {}, "The first day"],
      ["h2", { $: { start: 9 } }, "Day two"],
    ],
  });
  expect(result.issues).toMatchObject([{ path: ["value", 0], line: 1 }]);
});
