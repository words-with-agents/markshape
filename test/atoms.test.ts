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

function table(...rows: string[][]): m.Node {
  const [head = [], ...body] = rows;
  const row = (tag: string, cells: string[]): m.Node => [
    "tr",
    {},
    ...cells.map((cell): m.Node => [tag, {}, cell]),
  ];
  return [
    "table",
    {},
    ["thead", {}, row("th", head)],
    ["tbody", {}, ...body.map((r) => row("td", r))],
  ];
}

const image: m.Node = ["img", { src: "/ridge.jpg", alt: "The ridge at dawn" }];

test("string reads text and refuses a bare attribute", () => {
  expect(prop(m.string(), "Marmot Ridge").value).toBe("Marmot Ridge");
  expect(prop(m.string(), true)).toMatchObject({ value: undefined, codes: ["prop-invalid"] });
  expect(prop(m.string(), 2026).issues[0]?.message).toBe(
    "demo, value: 2026 is not text. Put it in quotes.",
  );
});

test("string says what arrived when it is a list or an object", () => {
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

test("number reads a number and the string a fence gives", () => {
  expect(prop(m.number(), "8").value).toBe(8);
  expect(prop(m.number(), 8.5).value).toBe(8.5);
  expect(prop(m.number(), "eight").issues[0]).toMatchObject({
    code: "prop-invalid",
    message: 'demo, value: "eight" is not a number. Write a number such as 8.',
  });
  expect(prop(m.number(), "").codes).toEqual(["prop-invalid"]);
});

test("boolean reads true, false, their strings and a bare attribute", () => {
  expect(prop(m.boolean(), true).value).toBe(true);
  expect(prop(m.boolean(), "true").value).toBe(true);
  expect(prop(m.boolean(), "false").value).toBe(false);
  expect(prop(m.boolean(), "yes").issues[0]?.message).toBe(
    'demo, value: "yes" is neither true nor false. Write true or false.',
  );
});

test("picklist takes only its options", () => {
  expect(prop(m.picklist(["easy", "hard"]), "hard").value).toBe("hard");
  expect(prop(m.picklist(["easy", "hard"]), "steep").codes).toEqual(["prop-invalid"]);
});

test("a missing prop is an issue unless it is optional", () => {
  expect(prop(m.string(), undefined).issues[0]).toMatchObject({
    code: "prop-missing",
    message: "demo, value: the prop is missing. Add it to the block.",
  });
  expect(prop(m.optional(m.string()), undefined)).toMatchObject({ value: undefined, codes: [] });
  expect(prop(m.optional(m.number(), 4), undefined).value).toBe(4);
});

test("text drops the marks and inline keeps them", () => {
  const title: m.Node = ["h2", {}, text("Marmot "), strong("Ridge")];

  expect(read(m.heading(), title).value).toBe("Marmot Ridge");
  expect(read(m.heading(m.richText()), title).value).toEqual([text("Marmot "), strong("Ridge")]);
});

test("text drops an HTML tag and keeps the text inside it", () => {
  const html = (value: string): m.Node => [null, { $: { html: 1 } }, value];
  const inline = [
    html("<small>"),
    text("8.4"),
    html("</small>"),
    text(" Marmot"),
    html("<br>"),
    html("<kbd>Ridge</kbd>"),
    html("<!-- draft -->"),
  ];
  const title: m.Node = ["h2", {}, ...inline];

  expect(read(m.heading(), title).value).toBe("8.4 Marmot Ridge");
  expect(read(m.heading(m.richText()), title).value).toEqual(inline);
});

test("a scalar reads the text of a fragment", () => {
  expect(read(m.heading(m.number()), heading("320")).value).toBe(320);
  expect(read(m.list(m.picklist(["easy", "hard"])), list("easy", "steep"))).toMatchObject({
    value: ["easy"],
    codes: ["fragment-invalid"],
  });
});

test("heading can ask for a depth", () => {
  expect(
    read(m.heading(m.text(), { depth: 3 }), heading("Wrong", 2), heading("Right", 3)).value,
  ).toBe("Right");
  expect(read(m.heading(m.text(), { depth: 3 }), heading("Marmot Ridge", 2)).issues).toMatchObject([
    {
      code: "fragment-invalid",
      message: 'demo "Marmot Ridge", value: the heading is level 2. Write it with ###.',
    },
  ]);
});

test("paragraph gives nodes, or what its part reads", () => {
  expect(read(m.paragraph(), paragraph("Bring ", strong("water"), ".")).value).toEqual([
    text("Bring "),
    strong("water"),
    text("."),
  ]);
  expect(read(m.paragraph(m.text()), paragraph("Bring ", strong("water"), ".")).value).toBe(
    "Bring water.",
  );
});

test("list reads items written tight or loose, and can ask for numbers", () => {
  const loose: m.Node = ["ul", {}, ["li", {}, paragraph("Water")]];
  const numbered: m.Node = ["ol", {}, ["li", {}, paragraph("Water")]];

  expect(read(m.list(m.text()), list("Water", "Map")).value).toEqual(["Water", "Map"]);
  expect(read(m.list(m.text()), loose).value).toEqual(["Water"]);
  expect(read(m.list(m.text(), { ordered: true }), numbered).value).toEqual(["Water"]);
  expect(read(m.list(m.text(), { ordered: true }), list("Water")).issues[0]).toMatchObject({
    code: "fragment-invalid",
    message: "demo, value: the list has bullets. Number its items, as in 1. and 2.",
  });
});

test("an item that holds more than its paragraph is an issue for each node it would lose", () => {
  const fence: m.Node = ["pre", { language: "sh" }, ["code", { class: "language-sh" }, "fill"]];
  const packed = list([paragraph("Water"), fence], [paragraph("Map"), list("Paper")], "Food");
  const twice = list([paragraph("Food"), paragraph("For two days.")]);

  const lost = read(m.list(m.text()), packed);
  expect(lost.value).toEqual(["Water", "Map", "Food"]);
  expect(lost.issues).toMatchObject([
    {
      code: "content-unexpected",
      path: ["value", 0],
      message:
        "demo, value item 1: the code block is inside the item, which takes one paragraph. Move it out of the list.",
      node: { type: "code", tag: "pre" },
    },
    { code: "content-unexpected", path: ["value", 1], node: { type: "list", tag: "ul" } },
  ]);
  expect(read(m.list(), packed).codes).toEqual(["content-unexpected", "content-unexpected"]);
  expect(read(m.list(m.text()), twice)).toMatchObject({
    value: ["Food"],
    issues: [
      {
        path: ["value", 0],
        problem: 'the paragraph "For two days." is inside the item, which takes one paragraph.',
      },
    ],
  });
});

test("entry splits at its separator and keeps a link whole", () => {
  const stats = m.list(m.entry({ label: m.text(), value: m.richText() }));
  const item = [text("Map: "), link("the map: PDF", "/maps/marmot.pdf")];

  expect(read(stats, list(item)).value).toEqual([
    { label: "Map", value: [link("the map: PDF", "/maps/marmot.pdf")] },
  ]);
});

test("entry takes another separator and several keys", () => {
  const legs = m.list(
    m.entry(
      { from: m.text(), to: m.text(), km: m.number(), note: m.optional(m.text()) },
      { separator: ";" },
    ),
  );
  const result = read(
    legs,
    list("Hut; Pass; 4", "Pass; Summit; 2; steep", "Summit; Hut", "Hut; Lake; far"),
  );

  expect(result.value).toEqual([
    { from: "Hut", to: "Pass", km: 4 },
    { from: "Pass", to: "Summit", km: 2, note: "steep" },
  ]);
  expect(result.issues).toMatchObject([
    {
      code: "entry-separator",
      path: ["value", 2],
      message:
        'demo, value item 3: "Summit; Hut" has 1 semicolon and needs 2. Write it as "from; to; km; note".',
    },
    {
      code: "fragment-invalid",
      path: ["value", 3, "km"],
      message: 'demo, value item 4, km: "far" is not a number. Write a number such as 8.',
    },
  ]);
});

test("table finds a column by its header, any case", () => {
  const legs = m.table({ leg: m.text(), km: m.number() });

  expect(
    read(legs, table(["KM", "Leg"], ["4", "Hut to pass"], ["2", "Pass to summit"])).value,
  ).toEqual([
    { leg: "Hut to pass", km: 4 },
    { leg: "Pass to summit", km: 2 },
  ]);
  expect(read(legs, table(["Leg"], ["Hut to pass"])).issues).toMatchObject([
    {
      code: "fragment-invalid",
      path: ["value", "km"],
      message:
        'demo, value, column km: the table has no "km" column. Add a column with that header.',
    },
  ]);
  expect(read(legs, table(["Leg", "Km"], ["Hut to pass", "far"])).issues).toMatchObject([
    { code: "fragment-invalid", path: ["value", 0, "km"] },
  ]);
});

test("code gives its language, meta and source, and can ask for a language", () => {
  const gpx: m.Node = [
    "pre",
    { language: "xml", meta: "route.gpx" },
    ["code", { class: "language-xml" }, "<gpx />"],
  ];

  expect(read(m.code(), gpx).value).toEqual({ lang: "xml", meta: "route.gpx", value: "<gpx />" });
  expect(read(m.code({ lang: ["xml", "json"] }), gpx).codes).toEqual([]);
  expect(read(m.code({ lang: "json" }), gpx).issues[0]).toMatchObject({
    code: "fragment-invalid",
    message: 'demo, value: the code block is "xml". Open it with ```json.',
  });
});

test("code gives the file name and highlighted lines Comark split from the info string", () => {
  // Splitting the info string is the reader's of each parser: `fromMdast` does it for remark.
  const pre = (attrs: Record<string, unknown>): m.Node => [
    "pre",
    attrs,
    ["code", {}, "const a = 1"],
  ];

  expect(
    read(m.code(), pre({ language: "ts", filename: "src/a.ts", highlights: [2, 3, 5], meta: "x" }))
      .value,
  ).toEqual({
    lang: "ts",
    meta: "[src/a.ts] {2-3,5} x",
    filename: "src/a.ts",
    highlights: [2, 3, 5],
    value: "const a = 1",
  });
  expect(read(m.code(), pre({})).value).toEqual({ value: "const a = 1" });
});

test("image and link read a paragraph that holds only one", () => {
  const map = link("the map", "/maps/marmot.pdf");

  expect(read(m.image(), paragraph(image)).value).toEqual({
    src: "/ridge.jpg",
    alt: "The ridge at dawn",
  });
  expect(read(m.link(), paragraph(map)).value).toEqual({
    href: "/maps/marmot.pdf",
    text: "the map",
  });
  expect(read(m.link(), paragraph("Download ", map)).codes).toEqual([
    "fragment-missing",
    "content-unexpected",
  ]);
});

test("quote gives its nodes", () => {
  const note = paragraph("Start before nine.");

  expect(read(m.quote(), ["blockquote", {}, note]).value).toEqual([note]);
});

test("rest takes every node no fragment claimed", () => {
  expect(read(m.richText()).value).toEqual([]);
  expect(read(m.richText(), heading("Marmot Ridge"), list("Water")).value).toHaveLength(2);
});

test("an optional fragment can be absent, with or without a fallback", () => {
  expect(read(m.optional(m.heading()))).toMatchObject({ value: undefined, codes: [] });
  expect(read(m.optional(m.heading(), "Untitled")).value).toBe("Untitled");
});

test("minLength and maxLength count characters or items", () => {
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
});

test("maxWords counts the words of text or nodes", () => {
  const intro = m.pipe(m.paragraph(), m.maxWords(3));

  expect(read(intro, paragraph("Bring ", strong("water"), " now.")).codes).toEqual([]);
  expect(read(intro, paragraph("Bring ", strong("water"), " and a map.")).issues[0]).toMatchObject({
    code: "too-many-words",
    message: "demo, value: it has 5 words and the limit is 3. Cut 2.",
  });
});

test("regex and check end the message with their own fix", () => {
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

test("a number is decimal digits with an optional sign and fraction", () => {
  const Size = m.block("size", {
    props: {
      n: m.number(),
      line: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1))),
      percent: m.optional(m.pipe(m.number(), m.minValue(0), m.maxValue(100))),
    },
  });
  const read = (props: Record<string, unknown>): m.Result<m.InferOutput<typeof Size>> =>
    m.safeParse(Size, { name: "size", props, children: [] });

  for (const n of ["8", "-3.5", "+2", ".5", " 7 ", 12]) expect(read({ n }).success).toBe(true);
  expect(read({ n: "-3.5" }).output.n).toBe(-3.5);
  for (const n of ["0x10", "1e3", "Infinity", "1,200", "8.", "4px", ""]) {
    expect(read({ n }).issues.map((issue) => issue.code)).toEqual(["prop-invalid"]);
  }
  expect(read({ n: 1, line: "2.5", percent: "101" }).issues.map((issue) => issue.message)).toEqual([
    "size, line: 2.5 is not a whole number. Write it without a fraction.",
    "size, percent: 101 is above 100. Write 100 or less.",
  ]);
  expect(
    read({ n: 1, line: "0", percent: "-1" }).issues.map((issue) => [issue.code, issue.message]),
  ).toEqual([
    ["too-small", "size, line: 0 is below 1. Write 1 or more."],
    ["too-small", "size, percent: -1 is below 0. Write 0 or more."],
  ]);
  expect(m.toJsonSchema(Size).properties?.line).toEqual({ type: "integer", minimum: 1 });
});

test("a flag is bare or a value of its schema", () => {
  const Chart = m.block("chart", {
    props: {
      log: m.optional(m.flag(m.picklist(["x", "y", "both"]))),
      tag: m.optional(m.flag(m.string())),
    },
  });
  const read = (props: Record<string, unknown>): m.Result<m.InferOutput<typeof Chart>> =>
    m.safeParse(Chart, { name: "chart", props, children: [] });
  const typed: { log?: boolean | "x" | "y" | "both"; tag?: string | boolean } = read({}).output;

  expect(typed).toEqual({ body: [] });
  expect(read({ log: true, tag: true }).output).toMatchObject({ log: true, tag: true });
  expect(read({ log: "both", tag: "a" }).output).toMatchObject({ log: "both", tag: "a" });
  expect(read({ log: "z" }).issues.map((issue) => issue.message)).toEqual([
    'chart, log: "z" is not an option. Write "x", "y" or "both".',
  ]);
  expect(m.write(Chart, { log: true, tag: "a", body: [] })).toBe('::chart{log tag="a"}\n::');
  expect(m.prompt([Chart])).toContain('`log` (optional bare, or `"x"` | `"y"` | `"both"`)');
  expect(m.toJsonSchema(Chart).properties?.log).toEqual({
    anyOf: [{ type: "boolean" }, { type: "string", enum: ["x", "y", "both"] }],
  });
});

test("a flag written as false is off, with no issue", () => {
  const log = m.flag(m.picklist(["x", "y"]));

  expect(prop(log, "false")).toMatchObject({ value: false, codes: [] });
  expect(prop(log, false)).toMatchObject({ value: false, codes: [] });
  expect(prop(log, "true")).toMatchObject({ value: true, codes: [] });
  expect(prop(log, "x")).toMatchObject({ value: "x", codes: [] });
  expect(prop(log, "off").codes).toEqual(["prop-invalid"]);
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
  // `number()` itself reads it as before.
  expect(prop(m.number(), "+5")).toMatchObject({ value: 5, codes: [] });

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

test("a bound prop must be written as a binding", () => {
  const Byline = m.block("byline", {
    props: { author: m.bound(m.pipe(m.string(), m.minLength(2))), meta: m.optional(m.bound()) },
  });
  const parse = (block: Partial<m.Block>): m.Result<m.InferOutput<typeof Byline>> =>
    m.safeParse(Byline, { name: "byline", props: {}, children: [], ...block });
  const typed: { author?: string; meta?: unknown } = parse({}).output;
  expect(typed).toEqual({ body: [] });

  const meta = { tags: ["a"] };
  expect(
    parse({
      props: { author: "Ada", meta },
      bound: { author: "frontmatter.author", meta: "data.meta" },
    }),
  ).toMatchObject({ success: true, output: { author: "Ada", meta } });

  const literal = parse({ props: { author: "Ada" } });
  expect(literal.output).toEqual({ body: [] });
  expect(literal.issues).toEqual([
    {
      code: "prop-literal",
      message:
        'byline, author: "Ada" is written as a value, and the prop takes a binding. Write :author="…" with a path into the data, such as frontmatter.author.',
      path: ["author"],
      block: "byline",
      where: "author",
      problem: '"Ada" is written as a value, and the prop takes a binding.',
      fix: 'Write :author="…" with a path into the data, such as frontmatter.author.',
      received: "Ada",
    },
  ]);

  // The value the binding gives is read by the schema inside.
  const short = parse({ props: { author: "A" }, bound: { author: "frontmatter.author" } });
  expect(short.issues.map(({ code }) => code)).toEqual(["too-short"]);
  expect(parse({ props: { author: 3 }, bound: { author: "data.n" } }).issues[0]?.code).toBe(
    "prop-invalid",
  );
  expect(parse({}).issues.map(({ code }) => code)).toEqual(["prop-missing"]);

  expect(m.prompt([Byline])).toContain(
    'Props: `author` (bound as `:author="…"`, text of at least 2 characters), `meta` (optional bound as `:meta="…"`).',
  );
  expect(m.toJsonSchema(Byline).properties).toEqual({
    author: { type: "string", minLength: 2, format: "reference" },
    meta: { format: "reference" },
  });
  expect(m.toJsonSchema(Byline).required).toEqual(["author"]);
  // `write` has the value and no path, so it binds the prop to its own name in the reader's data.
  expect(m.write(Byline, { author: "Ada", body: [] })).toBe('::byline{:author="author"}\n::');
});

test("a fragment or a prop says its own sentence when it is missing", () => {
  const Demo = m.block("demo", {
    props: { src: m.pipe(m.string(), m.missing("Name the image file.", { id: "no-src" })) },
    fragments: {
      title: m.heading(),
      sample: m.pipe(m.code(), m.missing("Show the command in a code block.", { id: "no-sample" })),
      steps: m.pipe(m.list(m.text()), m.minLength(1), m.missing("List the steps.")),
    },
  });
  const result = m.safeParse(Demo, block("demo", {}, heading("T")));

  expect(result.issues.map(({ code, message, fix, rule }) => [code, message, fix, rule])).toEqual([
    [
      "prop-missing",
      'demo "T", src: the prop is missing. Name the image file.',
      "Name the image file.",
      "no-src",
    ],
    [
      "fragment-missing",
      'demo "T", sample: the code block is missing. Show the command in a code block.',
      "Show the command in a code block.",
      "no-sample",
    ],
    [
      "fragment-missing",
      'demo "T", steps: the list is missing. List the steps.',
      "List the steps.",
      undefined,
    ],
  ]);
  // There, it changes nothing.
  const whole = block(
    "demo",
    { src: "a.png" },
    heading("T"),
    ["pre", {}, ["code", {}, "ls"]],
    list("One"),
  );
  expect(m.safeParse(Demo, whole).success).toBe(true);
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

  // Inside a nested block the rule of each entry is told from the parent as it is.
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

  // The number the check was given, not the string the fence wrote.
  expect(prop(even, "3").issues.map(({ received }) => received)).toEqual([3]);
  expect(prop(named, "ridge").issues.map(({ received }) => received)).toEqual(["RIDGE", "ridge"]);
  expect(read(titled, heading("Draft")).issues.map(({ received }) => received)).toEqual(["Draft"]);
  // A check on a whole block was given the output, which is no value anyone wrote.
  expect(m.safeParse(whole, block("demo", { value: "a" })).issues[0]).not.toHaveProperty(
    "received",
  );
});

test("array reads a list in a prop, each item by its scalar", () => {
  const tags = m.pipe(m.array(m.pipe(m.string(), m.maxLength(6))), m.minLength(1), m.maxLength(3));

  expect(prop(tags, ["hut", "pass"])).toMatchObject({ value: ["hut", "pass"], codes: [] });
  expect(prop(m.array(m.number()), ["8", 320]).value).toEqual([8, 320]);
  expect(prop(m.array(m.picklist(["easy", "hard"])), ["easy"]).value).toEqual(["easy"]);
  // An item with an issue is named by its place, and the prop is left out.
  expect(
    prop(tags, ["hut", 7, "glacier"]).issues.map(({ code, path, message }) => [
      code,
      path,
      message,
    ]),
  ).toEqual([
    ["prop-invalid", ["value", 1], "demo, value item 2: 7 is not text. Put it in quotes."],
    [
      "too-long",
      ["value", 2],
      "demo, value item 3: it has 7 characters and the limit is 6. Remove 1.",
    ],
  ]);
  expect(prop(tags, ["hut", 7]).value).toBeUndefined();
  expect(prop(tags, ["a", "b", "c", "d"]).issues[0]?.message).toBe(
    "demo, value: it has 4 items and the limit is 3. Remove 1.",
  );
});

test("array takes no item as an empty list, and says how to write one", () => {
  const read = (scalar: m.Scalar<unknown>, props: Record<string, unknown> = {}) =>
    m.safeParse(m.block("demo", { props: { value: scalar } }), block("demo", props));

  expect(read(m.array(m.string()))).toMatchObject({ success: true, output: { value: [] } });
  expect(read(m.optional(m.array(m.string()))).output).toEqual({ body: [] });
  expect(read(m.pipe(m.array(m.string()), m.minLength(1))).issues[0]?.message).toBe(
    "demo, value: it has 0 items and needs at least 1. Add 1 more.",
  );
  expect(prop(m.array(m.string()), "hut").issues[0]).toMatchObject({
    code: "prop-invalid",
    message:
      'demo, value: "hut" is not a list. Write a list: :value=\'["a", "b"]\' on a fence, or a YAML list under value.',
    received: "hut",
  });
  expect(prop(m.array(m.string()), true).issues[0]?.problem).toBe("it has no value.");
  // A check on the list places its issue by item.
  const unique = m.check<string[]>(
    (list) =>
      list.flatMap((tag, index) => (list.indexOf(tag) === index ? [] : [{ path: [index] }])),
    "Write each tag once.",
  );
  expect(prop(m.pipe(m.array(m.string()), unique), ["hut", "hut"]).issues[0]).toMatchObject({
    path: ["value", 1],
    message: "demo, value item 2: Write each tag once.",
  });
});

test("image and link read a list item, a table cell and an entry's piece", () => {
  const item = (...children: m.Node[]): m.Node => ["li", {}, ["p", {}, ...children]];
  const items = (...all: m.Node[]): m.Node => ["ul", {}, ...all];
  const map = { href: "/maps/marmot.pdf", text: "the map" };
  const ridge = { src: "/ridge.jpg", alt: "The ridge at dawn" };

  expect(read(m.list(m.link()), items(item(link("the map", map.href)))).value).toEqual([map]);
  expect(read(m.list(m.image()), items(item(image), item(text(" "), image))).value).toEqual([
    ridge,
    ridge,
  ]);
  expect(
    read(
      m.list(m.entry({ label: m.text(), to: m.link() })),
      items(item(text("Map: "), link("the map", map.href))),
    ).value,
  ).toEqual([{ label: "Map", to: map }]);

  const cells = (tag: string, ...all: m.Node[][]): m.Node => [
    "tr",
    {},
    ...all.map((children): m.Node => [tag, {}, ...children]),
  ];
  const grid: m.Node = [
    "table",
    {},
    ["thead", {}, cells("th", [text("Photo")], [text("Route")])],
    [
      "tbody",
      {},
      cells("td", [image], [link("the map", map.href)]),
      cells("td", [["img", { src: "/hut.jpg" }]], [link("the map", map.href)]),
    ],
  ];
  expect(read(m.table({ photo: m.optional(m.image()), route: m.link() }), grid).value).toEqual([
    { photo: ridge, route: map },
    { photo: { src: "/hut.jpg", alt: "" }, route: map },
  ]);
});

test("an item that is not exactly one link or image is an issue at its index", () => {
  const item = (...children: m.Node[]): m.Node => ["li", {}, ["p", {}, ...children]];
  const first = link("the map", "/maps/marmot.pdf");
  const links = read(m.list(m.link()), [
    "ul",
    {},
    item(first),
    item(text("Read "), first),
    item(first, text(" "), first),
  ]);

  expect(links.value).toEqual([{ href: "/maps/marmot.pdf", text: "the map" }]);
  expect(
    links.issues.map(({ code, path, message, received }) => [code, path, message, received]),
  ).toEqual([
    [
      "fragment-invalid",
      ["value", 1],
      'demo, value item 2: "Read the map" is not one link. Write one link and nothing else, as in [the map](/map.pdf).',
      "Read the map",
    ],
    [
      "fragment-invalid",
      ["value", 2],
      'demo, value item 3: "the map the map" is not one link. Write one link and nothing else, as in [the map](/map.pdf).',
      "the map the map",
    ],
  ]);
  expect(read(m.list(m.image()), ["ul", {}, item(text("The ridge"))]).issues[0]?.fix).toBe(
    "Write one image and nothing else, as in ![The ridge](/ridge.jpg).",
  );
});

function codeBlock(lang: string, value: string): m.Node {
  return ["pre", { language: lang }, ["code", { class: `language-${lang}` }, value]];
}

test("array reads every node its fragment can claim, in document order", () => {
  const pnpm = codeBlock("sh", "pnpm add markshape");
  const npm = codeBlock("sh", "npm install markshape");
  const config = codeBlock("ts", "export default {};");

  expect(read(m.array(m.code()), pnpm, paragraph("or"), npm).value).toEqual([
    { lang: "sh", value: "pnpm add markshape" },
    { lang: "sh", value: "npm install markshape" },
  ]);
  expect(read(m.array(m.code()))).toMatchObject({ value: [], codes: [] });
  expect(read(m.array(m.heading()), heading("Day one"), heading("Day two")).value).toEqual([
    "Day one",
    "Day two",
  ]);

  // Its options pick the nodes: a code block in another language is not one of its items.
  const typed = read(m.array(m.code({ lang: "ts" })), pnpm, config);
  expect(typed.value).toEqual([{ lang: "ts", value: "export default {};" }]);
  expect(typed.issues).toMatchObject([{ code: "content-unexpected", path: [] }]);

  const short = read(m.pipe(m.array(m.code()), m.minLength(2)), pnpm);
  expect(short.value).toBeUndefined();
  expect(short.issues.map(({ code, path, message }) => [code, path, message])).toEqual([
    ["too-short", ["value"], "demo, value: it has 1 item and needs at least 2. Add 1 more."],
  ]);
});

test("array issues fall back to the block line when an item has no line", () => {
  const value = m.array(m.pipe(m.heading(m.text()), m.maxWords(2)));
  const result = m.safeParse(m.block("demo", { fragments: { value } }), {
    name: "demo",
    props: {},
    line: 1,
    children: [heading("The first day"), ["h2", { $: { start: 9 } }, "Day two"]],
  });
  expect(result.issues).toMatchObject([{ path: ["value", 0], line: 1 }]);
});

test("array reads each item with its fragment's part and limits, and tells an issue by its index", () => {
  const days = read(
    m.array(m.pipe(m.heading(m.text()), m.maxWords(2))),
    heading("Day one"),
    heading("The second day"),
    heading("Day three"),
  );
  expect(days.value).toEqual(["Day one", "Day three"]);
  expect(days.issues.map(({ code, path, where }) => [code, path, where])).toEqual([
    ["too-many-words", ["value", 1], "value item 2"],
  ]);

  const stages = read(m.array(m.list(m.number())), list("8", "far"), list("12"));
  expect(stages.value).toEqual([[8], [12]]);
  expect(stages.issues.map(({ code, path }) => [code, path])).toEqual([
    ["fragment-invalid", ["value", 0, 1]],
  ]);
});

test("array claims as its fragment does: a link's paragraph, and its side of the others", () => {
  const Actions = m.block("demo", {
    fragments: {
      intro: m.paragraph(m.text()),
      actions: m.array(m.link()),
      outro: m.optional(m.paragraph(m.text())),
    },
  });
  const map = paragraph(link("the map", "/map.pdf"));
  const track = paragraph(link("the track", "/track.gpx"));
  const actions = [
    { href: "/map.pdf", text: "the map" },
    { href: "/track.gpx", text: "the track" },
  ];

  expect(
    m.safeParse(Actions, block("demo", {}, paragraph("Start early."), map, track)).output,
  ).toEqual({ intro: "Start early.", actions });
  const both = m.safeParse(
    Actions,
    block("demo", {}, paragraph("Start early."), map, track, paragraph("Bring water.")),
  );
  expect(both.output).toEqual({ intro: "Start early.", actions, outro: "Bring water." });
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

test("meta is data on the schema and changes nothing that is read", () => {
  const label = m.meta({ title: "Link", description: "The page the card opens.", group: "Card" });
  const href = m.optional(m.pipe(m.string(), m.url(), label));
  const Card = m.block("card", {
    title: "Card",
    description: "A link with a name.",
    props: { href },
    fragments: { title: m.pipe(m.heading(), m.maxLength(40), m.meta({ title: "Name" })) },
  });

  expect(label).toEqual({
    kind: "action",
    type: "meta",
    meta: { title: "Link", description: "The page the card opens.", group: "Card" },
  });
  expect(Object.isFrozen(label) && Object.isFrozen(label.meta)).toBe(true);
  expect(Card.title).toBe("Card");
  expect(Card.props.href).toBe(href);
  expect(href.pipe?.at(-1)).toBe(label);
  expect(m.safeParse(Card, block("card", { href: "/a" }, heading("Marmot Ridge")))).toMatchObject({
    success: true,
    output: { href: "/a", title: "Marmot Ridge" },
    issues: [],
  });
  expect(
    m.safeParse(Card, block("card", { href: "javascript:x" }, heading("Marmot Ridge"))).issues,
  ).toMatchObject([{ code: "url" }]);
});

test("the title and the description of a block are written in its shape, never in its pipe", () => {
  const error = new TypeError(
    "The title and the description of a block are keys of its shape. Write `title` beside `props`, and keep `meta` for the other keys.",
  );

  expect(() => m.pipe(m.block("card", {}), m.meta({ title: "Card" }))).toThrow(error);
  expect(() => m.pipe({ props: {} }, m.meta({ description: "A card." }))).toThrow(error);
  expect(m.pipe(m.block("card", {}), m.meta({ icon: "i-lucide-square" })).pipe).toHaveLength(1);
  expect(m.pipe(m.frontmatter({}), m.meta({ title: "Post" })).pipe).toHaveLength(1);
});
