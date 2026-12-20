import { expect, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { block, heading, link, list, paragraph, strong, text } from "./fixtures/trail-card.ts";

/** Reads one fragment, named `value`, from the nodes of a block named `demo`. */
function read(fragment: m.Fragment<unknown>, ...children: m.Node[]) {
  const result = m.safeParse(
    m.block("demo", { fragments: { value: fragment } }),
    block("demo", {}, ...children),
  );
  return {
    value: result.output.value,
    codes: result.issues.map((issue) => issue.code),
    issues: result.issues,
  };
}

/** Reads one prop, named `value`. */
function prop(scalar: m.Scalar<unknown>, raw: unknown) {
  const result = m.safeParse(
    m.block("demo", { props: { value: scalar } }),
    block("demo", { value: raw }),
  );
  return {
    value: result.output.value,
    codes: result.issues.map((issue) => issue.code),
    issues: result.issues,
  };
}

test("string reads text and names what arrived when it is not text", () => {
  expect(prop(m.string(), "Marmot Ridge").value).toBe("Marmot Ridge");
  expect(prop(m.string(), true)).toMatchObject({ value: undefined, codes: ["prop-invalid"] });
  expect(prop(m.string(), 2026).issues[0]?.message).toBe(
    "demo, value: 2026 is not text. Put it in quotes.",
  );
  expect(prop(m.string(), ["hut", "pass"]).issues[0]).toMatchObject({
    code: "prop-invalid",
    message: "demo, value: it is a list, not text. Write one line of text.",
    received: ["hut", "pass"],
  });
  expect(prop(m.string(), { hut: true }).issues[0]?.message).toBe(
    "demo, value: it is an object, not text. Write one line of text.",
  );
  expect(prop(m.string(), new Date(0)).issues[0]?.fix).toBe("Put it in quotes.");
});

test("number, boolean, picklist and optional read props and report invalid values", () => {
  for (const n of ["8", "-3.5", "+2", ".5", " 7 ", 12]) {
    expect(prop(m.number(), n).codes).toEqual([]);
  }
  expect(prop(m.number(), "-3.5").value).toBe(-3.5);
  for (const n of ["eight", "0x10", "1e3", "Infinity", "1,200", "8.", "4px", ""]) {
    expect(prop(m.number(), n).codes).toEqual(["prop-invalid"]);
  }
  expect(prop(m.number(), "eight").issues[0]?.message).toBe(
    'demo, value: "eight" is not a number. Write a number such as 8.',
  );

  expect(prop(m.boolean(), true).value).toBe(true);
  expect(prop(m.boolean(), "true").value).toBe(true);
  expect(prop(m.boolean(), "false").value).toBe(false);
  expect(prop(m.boolean(), "yes").issues[0]?.message).toBe(
    'demo, value: "yes" is neither true nor false. Write true or false.',
  );

  expect(prop(m.picklist(["easy", "hard"]), "hard").value).toBe("hard");
  expect(prop(m.picklist(["easy", "hard"]), "steep").codes).toEqual(["prop-invalid"]);

  expect(prop(m.string(), undefined).issues[0]).toMatchObject({
    code: "prop-missing",
    message: "demo, value: the prop is missing. Add it to the block.",
  });
  expect(prop(m.optional(m.string()), undefined)).toMatchObject({ value: undefined, codes: [] });
  expect(prop(m.optional(m.number(), 4), undefined).value).toBe(4);
});

test("text drops marks and HTML tags, keeping br as a space, while richText keeps nodes", () => {
  const html = (value: string): m.Node => [null, { $: { html: 1 } }, value];
  const inline = [
    html("<small>"),
    text("8.4"),
    html("</small>"),
    text(" Marmot"),
    html("<br>"),
    strong("Ridge"),
    html("<!-- draft -->"),
  ];
  const title: m.Node = ["h2", {}, ...inline];

  expect(read(m.heading(), title).value).toBe("8.4 Marmot Ridge");
  expect(read(m.heading(m.richText()), title).value).toEqual(inline);
});

test("heading picks a matching depth, link refuses mixed text, and optional accepts a fallback", () => {
  expect(
    read(m.heading(m.text(), { depth: 3 }), heading("Wrong", 2), heading("Right", 3)).value,
  ).toBe("Right");
  expect(read(m.heading(m.number()), heading("320")).value).toBe(320);
  expect(read(m.link(), paragraph("Download ", link("the map", "/map.pdf"))).codes).toEqual([
    "fragment-missing",
    "content-unexpected",
  ]);
  expect(read(m.optional(m.heading()))).toMatchObject({ value: undefined, codes: [] });
  expect(read(m.optional(m.heading(), "Untitled")).value).toBe("Untitled");
});

test("entry keeps a link whole and counts missing separators when several are required", () => {
  const stats = m.list(m.entry({ label: m.text(), value: m.richText() }));
  const item = [text("Map: "), link("the map: PDF", "/maps/marmot.pdf")];
  expect(read(stats, list(item)).value).toEqual([
    { label: "Map", value: [link("the map: PDF", "/maps/marmot.pdf")] },
  ]);

  const legs = m.list(
    m.entry(
      { from: m.text(), to: m.text(), km: m.number(), note: m.optional(m.text()) },
      { separator: ";" },
    ),
  );
  expect(read(legs, list("Summit; Hut")).issues).toMatchObject([
    {
      code: "entry-separator",
      path: ["value", 0],
      message:
        'demo, value item 1: "Summit; Hut" has 1 semicolon and needs 2. Write it as "from; to; km; note".',
    },
  ]);
});

test("minLength, maxLength, maxWords, regex and check report their issues", () => {
  expect(prop(m.pipe(m.string(), m.minLength(3)), "ab").issues[0]).toMatchObject({
    code: "too-short",
    message: "demo, value: it has 2 characters and needs at least 3. Add 1 more.",
  });
  expect(
    read(m.pipe(m.list(), m.maxLength(1)), list("Water", "Map", "Hat")).issues[0],
  ).toMatchObject({
    code: "too-long",
    message: "demo, value: it has 3 items and the limit is 1. Remove 2.",
  });
  expect(read(m.pipe(m.list(), m.maxLength(1)), list("Water", "Map")).value).toBeUndefined();

  const intro = m.pipe(m.paragraph(), m.maxWords(3));
  expect(read(intro, paragraph("Bring ", strong("water"), " now.")).codes).toEqual([]);
  expect(read(intro, paragraph("Bring ", strong("water"), " and a map.")).issues[0]).toMatchObject({
    code: "too-many-words",
    message: "demo, value: it has 5 words and the limit is 3. Cut 2.",
  });

  const date = m.pipe(m.string(), m.regex(/^\d{4}-\d{2}-\d{2}$/g, "Write the date as 2026-05-01."));
  const even = m.pipe(
    m.number(),
    m.check((value) => value % 2 === 0, "Write an even number of stages."),
  );
  expect(prop(date, "2026-05-01").codes).toEqual([]);
  expect(prop(date, "2026-05-01").codes).toEqual([]);
  expect(prop(date, "May 1").issues[0]).toMatchObject({
    code: "regex",
    message: 'demo, value: "May 1" does not match. Write the date as 2026-05-01.',
  });
  expect(prop(even, "3").issues[0]).toMatchObject({
    code: "check",
    message: "demo, value: Write an even number of stages.",
  });
});

test.each([
  ["https://example.com/marmot", true],
  ["http://example.com", true],
  ["mailto:hut@example.com", true],
  ["/routes/marmot-ridge", true],
  ["../maps/marmot.pdf#page=2", true],
  ["javascript:alert(1)", false],
  ["JavaScript:alert(1)", false],
  ["java\tscript:alert(1)", false],
  ["data:text/html,<script>", false],
  ["//example.com/marmot", false],
  ["", false],
])("url reads %j as %s", (value, valid) => {
  const result = prop(m.pipe(m.string(), m.url()), value);

  expect(result.codes).toEqual(valid ? [] : ["url"]);
  expect(result.value).toBe(valid ? value : undefined);
});

test("flag reads bare, boolean strings, or its schema and writes bare true", () => {
  const log = m.flag(m.picklist(["x", "y"]));
  expect(prop(log, true)).toMatchObject({ value: true, codes: [] });
  expect(prop(log, "true")).toMatchObject({ value: true, codes: [] });
  expect(prop(log, false)).toMatchObject({ value: false, codes: [] });
  expect(prop(log, "false")).toMatchObject({ value: false, codes: [] });
  expect(prop(log, "x")).toMatchObject({ value: "x", codes: [] });
  expect(prop(log, "off").codes).toEqual(["prop-invalid"]);

  const Chart = m.block("chart", {
    props: { log: m.optional(log), tag: m.optional(m.flag(m.string())) },
  });
  expect(m.write(Chart, { log: true, tag: "a", body: [] })).toBe('::chart{log tag="a"}\n::');
});

test("a check on a scalar gets the text it was read from", () => {
  const unsigned = m.pipe(
    m.number(),
    m.check((_, { raw }) => !raw?.trim().startsWith("+"), "Write the number without a plus sign.", {
      id: "no-plus",
    }),
  );

  expect(prop(unsigned, "5")).toMatchObject({ value: 5, codes: [] });
  // A typed value, as YAML or a `:count="5"` gives, has no text.
  expect(prop(unsigned, 5)).toMatchObject({ value: 5, codes: [] });
  expect(prop(unsigned, "+5").issues).toMatchObject([
    { code: "check", rule: "no-plus", received: 5, fix: "Write the number without a plus sign." },
  ]);

  const seen: unknown[] = [];
  const note = (value: unknown, source: { raw?: string }): boolean =>
    seen.push([value, source]) > 0;
  prop(m.flag(m.pipe(m.number(), m.check(note, ""))), "+2");
  read(
    m.list(m.entry({ label: m.text(), km: m.pipe(m.number(), m.check(note, "")) })),
    list("Climb: +3 "),
  );
  read(m.pipe(m.list(m.text()), m.check(note, "")), list("One"));
  expect(seen).toEqual([
    [2, { raw: "+2" }],
    [3, { raw: "+3" }],
    [["One"], {}],
  ]);
});

test("bound accepts any value without an inner schema and validates with one", () => {
  const Byline = m.block("byline", {
    props: { author: m.bound(m.pipe(m.string(), m.minLength(2))), meta: m.optional(m.bound()) },
  });
  const parse = (b: Partial<m.Block>): m.Result<m.InferOutput<typeof Byline>> =>
    m.safeParse(Byline, { name: "byline", props: {}, children: [], ...b });

  const meta = { tags: ["a"] };
  expect(
    parse({ props: { author: "Ada", meta }, bound: { author: "frontmatter.author", meta: "m" } }),
  ).toMatchObject({ success: true, output: { author: "Ada", meta } });
  expect(parse({ props: { author: "A" }, bound: { author: "a" } }).issues[0]?.code).toBe(
    "too-short",
  );
  expect(parse({ props: { author: 3 }, bound: { author: "a" } }).issues[0]?.code).toBe(
    "prop-invalid",
  );
  expect(parse({}).issues[0]?.code).toBe("prop-missing");
  expect(m.toJsonSchema(Byline).properties?.meta).toEqual({ format: "reference" });
});

test("missing sets the fix and optional rule on missing props and fragments", () => {
  const Demo = m.block("demo", {
    props: { src: m.pipe(m.string(), m.missing("Name the image file.", { id: "no-src" })) },
    fragments: {
      steps: m.pipe(m.list(m.text()), m.minLength(1), m.missing("List the steps.")),
    },
  });
  const result = m.safeParse(Demo, block("demo", {}));

  expect(result.issues.map(({ code, message, fix, rule }) => [code, message, fix, rule])).toEqual([
    [
      "prop-missing",
      "demo, src: the prop is missing. Name the image file.",
      "Name the image file.",
      "no-src",
    ],
    [
      "fragment-missing",
      "demo, steps: the list is missing. List the steps.",
      "List the steps.",
      undefined,
    ],
  ]);
});

test("an entry of a check names its own rule, else the check's, in the order the check gave", () => {
  const Pair = m.pipe(
    m.block("pair", { props: { a: m.string(), b: m.string(), c: m.string() } }),
    m.check(
      () => [
        { path: ["b"], id: "pair-b", fix: "Fix b." },
        { path: ["a"], fix: "Fix a." },
        { path: ["c"], id: "pair-c", fix: "Fix c." },
      ],
      "Never.",
      { id: "pair" },
    ),
  );
  const { issues } = m.safeParse(Pair, block("pair", { a: "1", b: "2", c: "3" }));

  expect(issues.map(({ rule, path, message }) => [rule, path, message])).toEqual([
    ["pair-b", ["b"], "pair, b: Fix b."],
    ["pair", ["a"], "pair, a: Fix a."],
    ["pair-c", ["c"], "pair, c: Fix c."],
  ]);

  const Pairs = m.block("pairs", { fragments: { all: m.array(Pair) } });
  const nested = m.safeParse(Pairs, block("pairs", {}, ["pair", { a: "1", b: "2", c: "3" }]));
  expect(nested.issues.map(({ rule, path }) => [rule, path])).toEqual([
    ["pair-b", ["all", 0, "b"]],
    ["pair", ["all", 0, "a"]],
    ["pair-c", ["all", 0, "c"]],
  ]);
});

test("a check on a prop or on text says what it received, unless its entry does", () => {
  const even = m.pipe(
    m.number(),
    m.check((value) => value % 2 === 0, "Write an even number of stages."),
  );
  const named = m.pipe(
    m.string(),
    m.check((value) => [{ received: value.toUpperCase() }, {}], "Write a name."),
  );
  const titled = m.heading(
    m.pipe(
      m.text(),
      m.check((value) => value !== "Draft", "Name it."),
    ),
  );
  const whole = m.pipe(
    m.block("demo", { props: { value: m.string() } }),
    m.check(() => false, "Never."),
  );

  expect(prop(even, "3").issues.map(({ received }) => received)).toEqual([3]);
  expect(prop(named, "ridge").issues.map(({ received }) => received)).toEqual(["RIDGE", "ridge"]);
  expect(read(titled, heading("Draft")).issues.map(({ received }) => received)).toEqual(["Draft"]);
  expect(m.safeParse(whole, block("demo", { value: "a" })).issues[0]).not.toHaveProperty(
    "received",
  );
});

test("array props handle absent optional lists, bare attributes, maxLength and item-path checks", () => {
  const parse = (scalar: m.Scalar<unknown>, props: Record<string, unknown> = {}) =>
    m.safeParse(m.block("demo", { props: { value: scalar } }), block("demo", props));

  expect(parse(m.array(m.string()))).toMatchObject({ success: true, output: { value: [] } });
  expect(parse(m.optional(m.array(m.string()))).output).toEqual({ body: [] });
  expect(prop(m.array(m.string()), true).issues[0]?.problem).toBe("it has no value.");
  expect(
    prop(m.pipe(m.array(m.string()), m.maxLength(3)), ["a", "b", "c", "d"]).issues[0]?.message,
  ).toBe("demo, value: it has 4 items and the limit is 3. Remove 1.");
  const unique = m.check<string[]>(
    (items) =>
      items.flatMap((tag, index) => (items.indexOf(tag) === index ? [] : [{ path: [index] }])),
    "Write each tag once.",
  );
  expect(prop(m.pipe(m.array(m.string()), unique), ["hut", "hut"]).issues[0]).toMatchObject({
    path: ["value", 1],
    message: "demo, value item 2: Write each tag once.",
  });
});

test("inline link and image parts reject multiple links and default missing img alt", () => {
  const item = (...children: m.Node[]): m.Node => ["li", {}, ["p", {}, ...children]];
  const first = link("the map", "/maps/marmot.pdf");
  const links = read(m.list(m.link()), ["ul", {}, item(first), item(first, text(" "), first)]);

  expect(links.value).toEqual([{ href: "/maps/marmot.pdf", text: "the map" }]);
  expect(links.issues).toMatchObject([
    {
      code: "fragment-invalid",
      path: ["value", 1],
      message:
        'demo, value item 2: "the map the map" is not one link. Write one link and nothing else, as in [the map](/map.pdf).',
      received: "the map the map",
    },
  ]);
  expect(read(m.list(m.image()), ["ul", {}, item(["img", { src: "/hut.jpg" }])]).value).toEqual([
    { src: "/hut.jpg", alt: "" },
  ]);
});

test("array fragments filter by options, locate item issues, and preserve nodesOf and side claiming", () => {
  const pnpm: m.Node = ["pre", { language: "sh" }, ["code", { class: "language-sh" }, "pnpm add"]];
  const config: m.Node = [
    "pre",
    { language: "ts" },
    ["code", { class: "language-ts" }, "export {}"],
  ];

  const typed = read(m.array(m.code({ lang: "ts" })), pnpm, config);
  expect(typed.value).toEqual([{ lang: "ts", value: "export {}" }]);
  expect(typed.issues).toMatchObject([{ code: "content-unexpected", path: [] }]);

  const days = read(
    m.array(m.pipe(m.heading(m.text()), m.maxWords(2))),
    heading("Day one"),
    heading("The second day"),
    heading("Day three"),
  );
  expect(days.value).toEqual(["Day one", "Day three"]);
  expect(days.issues).toMatchObject([{ code: "too-many-words", path: ["value", 1] }]);

  const stages = read(m.array(m.list(m.number())), list("8", "far"), list("12"));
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

test("array refuses rich text and another array when the schema is built", () => {
  expect(() => m.array(m.richText())).toThrow(
    new TypeError(
      "`array` takes no `richText()`, which claims every node at once. Write `richText()` alone, or `array(paragraph())` for one item per paragraph.",
    ),
  );
  expect(() => m.array(m.array(m.code()))).toThrow(
    new TypeError(
      "`array` takes no `array`: Markdown has no list of lists. Write `array(…)` once, or `array(list(…))` for one item per list.",
    ),
  );
  expect(() => m.array(m.array(m.string()))).toThrow(TypeError);
});

test("meta freezes its data and forbids title or description in a block or shape pipe", () => {
  const label = m.meta({ title: "Link", group: "Card" });
  expect(Object.isFrozen(label) && Object.isFrozen(label.meta)).toBe(true);

  const error = new TypeError(
    "The title and the description of a block are keys of its shape. Write `title` beside `props`, and keep `meta` for the other keys.",
  );
  expect(() => m.pipe(m.block("card", {}), m.meta({ title: "Card" }))).toThrow(error);
  expect(() => m.pipe({ props: {} }, m.meta({ description: "A card." }))).toThrow(error);
  expect(m.pipe(m.block("card", {}), m.meta({ icon: "i-lucide-square" })).pipe).toHaveLength(1);
  expect(m.pipe(m.frontmatter({}), m.meta({ title: "Post" })).pipe).toHaveLength(1);
});
