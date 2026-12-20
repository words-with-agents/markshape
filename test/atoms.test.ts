import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { block, heading, link, list, paragraph, strong, text } from "./fixtures/trail-card.ts";

const readFrag = (fragment: m.Fragment<unknown>, ...children: m.Node[]) => {
  const res = m.safeParse(
    m.block("demo", { fragments: { value: fragment } }),
    block("demo", {}, ...children),
  );
  return { value: res.output.value, codes: res.issues.map((i) => i.code), issues: res.issues };
};
const readProp = (scalar: m.Scalar<unknown>, raw: unknown) => {
  const res = m.safeParse(
    m.block("demo", { props: { value: scalar } }),
    block("demo", { value: raw }),
  );
  return { value: res.output.value, codes: res.issues.map((i) => i.code), issues: res.issues };
};

test.each<[string, m.Scalar<unknown>, unknown, unknown, string[]]>([
  ["string ok", m.string(), "Marmot", "Marmot", []],
  ["string bare", m.string(), true, undefined, ["prop-invalid"]],
  ["string array", m.string(), ["a"], undefined, ["prop-invalid"]],
  ["string object", m.string(), { a: 1 }, undefined, ["prop-invalid"]],
  ["number str", m.number(), "-3.5", -3.5, []],
  ["number hex", m.number(), "0x10", undefined, ["prop-invalid"]],
  ["number sci", m.number(), "1e3", undefined, ["prop-invalid"]],
  ["boolean str", m.boolean(), "false", false, []],
  ["boolean bad", m.boolean(), "yes", undefined, ["prop-invalid"]],
  ["picklist ok", m.picklist(["easy", "hard"]), "hard", "hard", []],
  ["picklist bad", m.picklist(["easy", "hard"]), "steep", undefined, ["prop-invalid"]],
  ["flag true", m.flag(m.picklist(["x", "y"])), "true", true, []],
  ["flag false", m.flag(m.picklist(["x", "y"])), "false", false, []],
  ["flag option", m.flag(m.picklist(["x", "y"])), "x", "x", []],
  ["optional absent", m.optional(m.string()), undefined, undefined, []],
  ["optional fallback", m.optional(m.number(), 4), undefined, 4, []],
  ["missing required", m.string(), undefined, undefined, ["prop-missing"]],
])("scalar prop: %s", (_, scalar, raw, value, codes) => {
  expect(readProp(scalar, raw)).toMatchObject({ value, codes });
});

test.each<[string, string, boolean]>([
  ["https", "https://example.com/a", true],
  ["mailto", "mailto:a@b.com", true],
  ["relative", "/routes/a", true],
  ["javascript", "javascript:alert(1)", false],
  ["tabbed js", "java\tscript:alert(1)", false],
  ["protocol-rel", "//example.com", false],
  ["empty", "", false],
])("url(%s) = %s", (_, value, ok) => {
  expect(readProp(m.pipe(m.string(), m.url()), value)).toMatchObject({
    value: ok ? value : undefined,
    codes: ok ? [] : ["url"],
  });
});

test("pipe actions: length, words, integer, min/max, regex, missing, check, and meta", () => {
  expect(readProp(m.pipe(m.string(), m.minLength(3)), "ab").codes).toEqual(["too-short"]);
  expect(readFrag(m.pipe(m.list(), m.maxLength(1)), list("a", "b")).codes).toEqual(["too-long"]);
  expect(readFrag(m.pipe(m.paragraph(), m.maxWords(2)), paragraph("One two three")).codes).toEqual([
    "too-many-words",
  ]);
  expect(
    readProp(m.pipe(m.number(), m.integer(), m.minValue(1), m.maxValue(10)), "2.5").codes,
  ).toEqual(["not-integer"]);
  expect(readProp(m.pipe(m.number(), m.minValue(1)), "0").codes).toEqual(["too-small"]);
  expect(readProp(m.pipe(m.number(), m.maxValue(10)), "11").codes).toEqual(["too-large"]);
  expect(readProp(m.pipe(m.string(), m.regex(/^[A-Z]+$/g, "Caps.")), "ab").codes).toEqual([
    "regex",
  ]);
  expect(
    readProp(m.pipe(m.string(), m.missing("Need it.", { id: "req" })), undefined).issues[0],
  ).toMatchObject({
    code: "prop-missing",
    fix: "Need it.",
    rule: "req",
  });
  expect(
    readProp(
      m.pipe(
        m.number(),
        m.check((_, { raw }) => raw !== "+5", "No plus."),
      ),
      "+5",
    ).codes,
  ).toEqual(["check"]);
  const labelled = m.pipe(m.string(), m.meta({ title: "Name" }), m.meta({ placeholder: "Ada" }));
  expect(labelled.pipe).toHaveLength(2);
  expect(() => m.pipe(m.block("x", {}), m.meta({ title: "Bad" }))).toThrow(TypeError);
});

test("fragments and parts: heading, paragraph, list, entry, table, code, image, link, quote, array", () => {
  const htmlNode: m.Node = [null, { $: { html: 1 } }, "<br>"];
  expect(readFrag(m.heading(), ["h2", {}, text("A"), htmlNode, strong("B")]).value).toBe("A B");
  expect(readFrag(m.heading(m.text(), { depth: 3 }), heading("Bad", 2)).codes).toEqual([
    "fragment-invalid",
  ]);
  expect(readFrag(m.paragraph(m.text()), paragraph("Hi ", strong("there"))).value).toBe("Hi there");
  expect(readFrag(m.list(m.text(), { ordered: true }), list("a")).codes).toEqual([
    "fragment-invalid",
  ]);

  const entries = m.list(
    m.entry({ a: m.text(), b: m.number(), c: m.optional(m.text()) }, { separator: ";" }),
  );
  expect(readFrag(entries, list("x; 1", "y; 2; z", "bad"))).toMatchObject({
    value: [
      { a: "x", b: 1 },
      { a: "y", b: 2, c: "z" },
    ],
    codes: ["entry-separator"],
  });

  const img: m.Node = ["img", { src: "/a.png", alt: "A" }];
  const lnk = link("Map", "/m.pdf");
  expect(readFrag(m.image(), paragraph(img)).value).toEqual({ src: "/a.png", alt: "A" });
  expect(readFrag(m.link(), paragraph(lnk)).value).toEqual({ href: "/m.pdf", text: "Map" });
  expect(readFrag(m.list(m.link()), list([lnk], [text("x "), lnk]))).toMatchObject({
    value: [{ href: "/m.pdf", text: "Map" }],
    codes: ["fragment-invalid"],
  });

  const pre: m.Node = [
    "pre",
    { language: "ts", filename: "a.ts", highlights: [1, 2] },
    ["code", {}, "x"],
  ];
  expect(readFrag(m.code({ lang: ["ts", "js"] }), pre).value).toEqual({
    lang: "ts",
    meta: "[a.ts] {1-2}",
    filename: "a.ts",
    highlights: [1, 2],
    value: "x",
  });
  expect(readFrag(m.code({ lang: "py" }), pre).codes).toEqual(["fragment-invalid"]);
  expect(readFrag(m.quote(), ["blockquote", {}, paragraph("Tip")]).value).toEqual([
    paragraph("Tip"),
  ]);

  expect(readProp(m.pipe(m.array(m.number()), m.minLength(1)), undefined).codes).toEqual([
    "too-short",
  ]);
  expect(readProp(m.array(m.number()), ["1", "2"]).value).toEqual([1, 2]);
  expect(readFrag(m.array(m.code({ lang: "ts" })), pre, pre).value).toHaveLength(2);
  expect(() => m.array(m.richText())).toThrow(TypeError);
  expect(() => m.array(m.array(m.code()))).toThrow(TypeError);
});

test("array fragments filter by options, locate item issues, and preserve nodesOf and side claiming", () => {
  const pnpm: m.Node = ["pre", { language: "sh" }, ["code", { class: "language-sh" }, "pnpm add"]];
  const config: m.Node = [
    "pre",
    { language: "ts" },
    ["code", { class: "language-ts" }, "export {}"],
  ];

  const typed = readFrag(m.array(m.code({ lang: "ts" })), pnpm, config);
  expect(typed.value).toEqual([{ lang: "ts", value: "export {}" }]);
  expect(typed.issues).toMatchObject([{ code: "content-unexpected", path: [] }]);

  const days = readFrag(
    m.array(m.pipe(m.heading(m.text()), m.maxWords(2))),
    heading("Day one"),
    heading("The second day"),
    heading("Day three"),
  );
  expect(days.value).toEqual(["Day one", "Day three"]);
  expect(days.issues).toMatchObject([{ code: "too-many-words", path: ["value", 1] }]);

  const stages = readFrag(m.array(m.list(m.number())), list("8", "far"), list("12"));
  expect(stages.value).toEqual([[8], [12]]);
  expect(stages.issues).toMatchObject([{ code: "fragment-invalid", path: ["value", 0, 1] }]);

  const fallback = m.safeParse(
    m.block("demo", { fragments: { value: m.array(m.pipe(m.heading(m.text()), m.maxWords(2))) } }),
    {
      name: "demo",
      props: {},
      line: 1,
      children: [heading("The first day"), ["h2", { $: { start: 9 } }, "Day two"]],
    },
  );
  expect(fallback.issues).toMatchObject([{ path: ["value", 0], line: 1 }]);

  const Actions = m.block("demo", {
    fragments: {
      intro: m.paragraph(m.text()),
      actions: m.array(m.link()),
      outro: m.optional(m.paragraph(m.text())),
    },
  });
  const map = paragraph(link("the map", "/map.pdf"));
  const track = paragraph(link("the track", "/track.gpx"));
  const both = m.safeParse(
    Actions,
    block("demo", {}, paragraph("Start early."), map, track, paragraph("Bring water.")),
  );
  expect(both.output).toEqual({
    intro: "Start early.",
    actions: [
      { href: "/map.pdf", text: "the map" },
      { href: "/track.gpx", text: "the track" },
    ],
    outro: "Bring water.",
  });
  expect(m.nodesOf(both.output, "actions")).toEqual([map, track]);
});
