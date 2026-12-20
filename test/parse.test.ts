import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { childrenOf } from "../src/nodes.ts";
import {
  TrailCard,
  heading,
  link,
  list,
  marmotRidge,
  paragraph,
  strong,
  text,
} from "./fixtures/trail-card.ts";

const map = paragraph("Download ", link("the map", "/maps/marmot.pdf"), " before you lose signal.");
const expected = {
  href: "/routes/marmot-ridge",
  variant: "outline",
  title: "Marmot Ridge",
  stats: [
    { label: "Distance", value: [strong("8"), text(" km")] },
    { label: "Climb", value: [text("320 m")] },
  ],
  body: [map],
};

test("reads the trail card of the launch post", () => {
  const result = m.safeParse(TrailCard, marmotRidge());

  expect(result).toEqual({ success: true, output: expected, issues: [], pending: [] });
});

test("reads the same card with the list first, since fragments claim by type", () => {
  const card = marmotRidge();
  card.children.reverse();

  expect(m.safeParse(TrailCard, card)).toEqual({
    success: true,
    output: expected,
    issues: [],
    pending: [],
  });
});

test("fills a default and leaves an optional prop out", () => {
  const card = {
    name: "trail-card",
    props: {},
    children: [heading("Marmot Ridge"), list("Climb: 320 m")],
  };
  const result = m.safeParse(TrailCard, card);

  expect(result.success).toBe(true);
  expect(result.output).toEqual({
    variant: "plain",
    title: "Marmot Ridge",
    stats: [{ label: "Climb", value: [text("320 m")] }],
    body: [],
  });
});

test("gives the rich text in document order and marks it for the renderers", () => {
  const note = paragraph("Bring water.");
  const card = marmotRidge();
  card.children.unshift(note);
  const { output } = m.safeParse(TrailCard, card);

  expect(output.body).toEqual([note, map]);
  expect(output.body?.["~richText"]).toBe(true);
});

test("throws when a prop and a fragment share a name", () => {
  expect(() =>
    m.block("trail-card", { props: { title: m.string() }, fragments: { title: m.heading() } }),
  ).toThrow(TypeError);
});

test("returns frozen plain objects, so a schema is data", () => {
  expect(Object.isFrozen(TrailCard)).toBe(true);
  expect(Object.isFrozen(TrailCard.fragments.stats)).toBe(true);
  expect(Object.getPrototypeOf(m.string())).toBe(Object.prototype);
  expect(TrailCard.fragments.title).toMatchObject({ kind: "fragment", type: "heading" });
});

test("lets the attributes a page styles or tests by through", () => {
  const card = marmotRidge();
  Object.assign(card.props, {
    id: "marmot",
    class: "wide",
    style: "color: red",
    "data-test": "card",
    "aria-label": "Marmot Ridge",
  });
  const result = m.safeParse(TrailCard, card);

  expect(result).toEqual({ success: true, output: expected, issues: [], pending: [] });
  // Only those: a name that merely starts like one is still unknown.
  card.props.dataset = "x";
  card.props.classes = "x";
  expect(m.safeParse(TrailCard, card).issues.map((issue) => issue.message)).toEqual([
    'trail-card "Marmot Ridge", dataset: the block has no such prop. Remove it, or use one of href, variant.',
    'trail-card "Marmot Ridge", classes: the block has no such prop. Remove it, or use one of href, variant.',
  ]);
});

const Range = m.pipe(
  m.block("range", {
    props: { from: m.number(), to: m.number() },
    fragments: { steps: m.list(m.text()) },
  }),
  m.check(
    (range) => range.from < range.to,
    (range) => `Write a \`to\` above ${range.from}.`,
    { path: ["to"] },
  ),
  m.check((range) => !range.steps.includes("TODO"), "Replace TODO with the step.", {
    path: (range) => ["steps", range.steps.indexOf("TODO")],
  }),
  m.check((range) => range.steps.length <= range.to, "Write fewer steps than `to`."),
);

test("checks a whole block on its output and places each issue", () => {
  const range = (props: Record<string, unknown>, ...steps: string[]): m.Block => ({
    name: "range",
    props,
    children: [list(...steps)],
  });

  expect(m.safeParse(Range, range({ from: 1, to: 2 }, "One")).success).toBe(true);
  const { issues, output } = m.safeParse(Range, range({ from: 5, to: 2 }, "One", "TODO", "Three"));
  expect(issues).toEqual([
    {
      code: "check",
      message: "range, to: Write a `to` above 5.",
      path: ["to"],
      block: "range",
      where: "to",
      problem: "",
      fix: "Write a `to` above 5.",
    },
    {
      code: "check",
      message: "range, steps item 2: Replace TODO with the step.",
      path: ["steps", 1],
      block: "range",
      where: "steps item 2",
      problem: "",
      fix: "Replace TODO with the step.",
    },
    {
      code: "check",
      message: "range: Write fewer steps than `to`.",
      path: [],
      block: "range",
      where: "",
      problem: "",
      fix: "Write fewer steps than `to`.",
    },
  ]);
  // The values are valid one by one, so the page still has them.
  expect(output).toEqual({ from: 5, to: 2, steps: ["One", "TODO", "Three"] });

  // A check that reads a key with an issue is left out: `to` is already reported.
  expect(
    m.safeParse(Range, range({ from: 5 }, "TODO")).issues.map((issue) => issue.message),
  ).toEqual([
    "range, to: the prop is missing. Add it to the block.",
    "range, steps item 1: Replace TODO with the step.",
  ]);
  expect(m.safeParse(Range, range({ from: 5 }, "TODO"), { partial: true }).issues).toEqual([]);
});

test("a block check runs beside an issue on a key it does not read", () => {
  const range = (props: Record<string, unknown>, ...children: m.Node[]): m.Block => ({
    name: "range",
    props,
    children,
  });
  const told = (block: m.Block): string[] =>
    m.safeParse(Range, block).issues.map((issue) => issue.message);

  expect(told(range({ from: 5, to: 2, tone: "calm" }, list("TODO")))).toEqual([
    "range, tone: the block has no such prop. Remove it, or use one of from, to.",
    "range, to: Write a `to` above 5.",
    "range, steps item 1: Replace TODO with the step.",
  ]);
  // The list is missing, so only the check of the two props runs.
  expect(told(range({ from: 5, to: 2 }))).toEqual([
    "range, steps: the list is missing. Add a list.",
    "range, to: Write a `to` above 5.",
  ]);
  // A key that failed its own check is not read either, whatever is left of it in the output.
  expect(told(range({ from: "five", to: 2 }, list("TODO")))).toEqual([
    'range, from: "five" is not a number. Write a number such as 8.',
    "range, steps item 1: Replace TODO with the step.",
  ]);
});

test("a check that throws is an issue that names the check, and the other checks still run", () => {
  const Broken = m.pipe(
    m.block("broken", {
      props: {
        size: m.optional(
          m.pipe(
            m.number(),
            m.check((): boolean => {
              throw new TypeError("no size");
            }, "Never."),
          ),
        ),
      },
    }),
    m.check(
      (): boolean => {
        throw new RangeError("mine");
      },
      "Never.",
      { id: "in-range" },
    ),
    m.check(() => false, "Write less."),
  );
  const { output, issues } = m.safeParse(Broken, {
    name: "broken",
    props: { size: "2" },
    children: [],
  });

  expect(issues.map(({ code, rule, path, message }) => [code, rule, path, message])).toEqual([
    [
      "check",
      undefined,
      ["size"],
      'broken, size: a check threw "no size". Fix the check in the schema: it returns what it finds and does not throw.',
    ],
    [
      "check",
      "in-range",
      [],
      'broken: the check `in-range` threw "mine". Fix the check in the schema: it returns what it finds and does not throw.',
    ],
    ["check", undefined, [], "broken: Write less."],
  ]);
  expect(output).toEqual({ body: [] });
});

test("gives the nodes each fragment of an output claimed", () => {
  const Tab = m.block("tab", { fragments: { label: m.heading(), body: m.richText() } });
  const Tabs = m.block("tabs", {
    props: { tone: m.optional(m.string()) },
    fragments: {
      title: m.heading(),
      code: m.optional(m.code()),
      tabs: m.array(Tab),
      notes: m.richText(),
    },
  });
  const tab = (label: string): m.Node => ["tab", {}, heading(label), paragraph("Body.")];
  const children = [paragraph("First."), tab("One"), heading("Routes"), tab("Two"), list("Last")];
  const { output } = m.safeParse(Tabs, { name: "tabs", props: {}, children });

  // The adapter's own objects, so what it keyed by them is still found.
  expect(m.nodesOf(output, "title")[0]).toBe(children[2]);
  expect(m.nodesOf(output, "tabs")).toEqual([children[1], children[3]]);
  expect(m.nodesOf(output, "notes")).toEqual([children[0], children[4]]);
  expect(output.notes?.[1]).toBe(children[4]);
  // A nested block is an output too.
  const second = output.tabs?.[1];
  expect(second && m.nodesOf(second, "label")[0]).toBe(childrenOf(children[3] ?? "")[0]);
  // A prop, a fragment with no node and a copy of the output have none.
  expect(m.nodesOf(output, "tone")).toEqual([]);
  expect(m.nodesOf(output, "code")).toEqual([]);
  expect(m.nodesOf({ ...output }, "title")).toEqual([]);
  // The output is still the plain data `write` takes.
  expect(Object.keys(output)).toEqual(["title", "tabs", "notes"]);
  expect(JSON.parse(JSON.stringify(output))).toEqual(output);

  // A node with a field of the wrong type is read as a copy without it, and that copy is the node.
  const loose = ["h2", {}, "Loose", 3];
  const read = m.safeParse(Tabs, { name: "tabs", props: {}, children: [loose as never] });
  expect(m.nodesOf(read.output, "title")).toEqual([["h2", {}, "Loose"]]);
});

test("a block with checks is still a schema every tool reads", () => {
  expect(Range.pipe).toHaveLength(3);
  expect(m.write(Range, { from: 1, to: 2, steps: ["One"] })).toBe(
    '::range{:from="1" :to="2"}\n- One\n::',
  );
  expect(Range["~standard"].validate({ name: "range", props: { from: 5, to: 2 } })).toEqual({
    issues: [
      { message: "range, steps: the list is missing. Add a list.", path: ["steps"] },
      { message: "range, to: Write a `to` above 5.", path: ["to"] },
    ],
  });
});

test("two fragments of one atom bind the first and the second node, in source order", () => {
  const Pair = m.block("pair", {
    fragments: {
      title: m.heading(m.text(), { depth: 2 }),
      intro: m.optional(m.paragraph(m.text())),
      aside: m.heading(m.text(), { depth: 2 }),
      body: m.richText(),
    },
  });
  const read = (...children: m.Node[]) => m.safeParse(Pair, { name: "pair", props: {}, children });

  const both = read(heading("One"), paragraph("Intro."), heading("Two"), paragraph("More."));
  expect(both.success).toBe(true);
  expect(both.output).toMatchObject({ title: "One", intro: "Intro.", aside: "Two" });
  expect(m.nodesOf(both.output, "aside")).toEqual([heading("Two")]);
  // A third heading is nobody's, so it stays in the rich text.
  expect(read(heading("One"), heading("Two"), heading("Three")).output.body).toEqual([
    heading("Three"),
  ]);

  // With one heading the first fragment has it, and the second is the one that is missing.
  const one = read(heading("One"));
  expect(one.output).toMatchObject({ title: "One" });
  expect(one.issues.map(({ code, path, fix }) => [code, path, fix])).toEqual([
    ["fragment-missing", ["aside"], "Add another level 2 heading after the heading."],
  ]);

  // An optional fragment comes first when it is first in the schema, so a lone node is its own.
  const Loose = m.block("loose", {
    fragments: { kicker: m.optional(m.heading()), title: m.heading() },
  });
  const lone = m.safeParse(Loose, { name: "loose", props: {}, children: [heading("One")] });
  expect(lone.output).toEqual({ kicker: "One" });
  expect(lone.issues.map(({ code, path }) => [code, path])).toEqual([
    ["fragment-missing", ["title"]],
  ]);
  // Required first, optional second: the lone node is the required one.
  const Tight = m.block("tight", {
    fragments: { title: m.heading(), sub: m.optional(m.heading()) },
  });
  expect(
    m.safeParse(Tight, { name: "tight", props: {}, children: [heading("One")] }),
  ).toMatchObject({ success: true, output: { title: "One" } });
});

test("rich text that names its blocks refuses any other, and keeps it out of the output", () => {
  const Note = m.block("note", { fragments: { body: m.richText() } });
  const nested = (name: string): m.Node => [name, {}, paragraph("Inside.")];
  const Card = (blocks?: readonly string[]) =>
    m.block("card", {
      fragments: {
        title: m.heading(),
        notes: m.array(Note),
        body: m.richText(blocks === undefined ? undefined : { blocks }),
      },
    });
  const children = [
    heading("T"),
    nested("note"),
    paragraph("Text."),
    nested("other"),
    nested("tip"),
  ];
  const read = (blocks?: readonly string[], partial = false) =>
    m.safeParse(Card(blocks), { name: "card", props: {}, children }, { partial });

  // Without the option the rich text takes any block, as before.
  expect(read().success).toBe(true);
  expect(read().output.body).toEqual([paragraph("Text."), nested("other"), nested("tip")]);

  const none = read([]);
  expect(none.output.body).toEqual([paragraph("Text.")]);
  expect(m.nodesOf(none.output, "body")).toEqual([paragraph("Text.")]);
  expect(none.output.notes).toHaveLength(1);
  expect(none.issues).toEqual([
    {
      code: "block-unknown",
      message:
        'card "T", body: the other block is not one this block takes. Remove it, or use the note block.',
      path: ["body"],
      block: "card",
      label: "T",
      where: "body",
      problem: "the other block is not one this block takes.",
      fix: "Remove it, or use the note block.",
      received: "other",
      node: { type: "block", tag: "other" },
    },
    expect.objectContaining({ code: "block-unknown", received: "tip" }),
  ]);

  const some = read(["tip", "aside"]);
  expect(some.output.body).toEqual([paragraph("Text."), nested("tip")]);
  expect(some.issues.map(({ code, fix }) => [code, fix])).toEqual([
    ["block-unknown", "Remove it, or use one of the blocks note, tip, aside."],
  ]);

  // With no block to name, the fix is to remove it; a name a letter away gets a hint.
  const Plain = m.block("plain", { fragments: { body: m.richText({ blocks: [] }) } });
  const Hint = m.block("hint", { fragments: { body: m.richText({ blocks: ["tip"] }) } });
  const bare = { name: "x", props: {}, children: [nested("tipp")] };
  expect(m.safeParse(Plain, bare).issues[0]?.fix).toBe(
    "Remove it: this block takes no nested block.",
  );
  expect(m.safeParse(Hint, bare).issues[0]?.fix).toBe("Did you mean `tip`?");

  // While a model is still writing, the last node is held back.
  const streamed = read(["other"], true);
  expect(streamed.issues).toEqual([]);
  expect(streamed.pending).toEqual(["body"]);

  expect(m.prompt([Card([]), Card(["tip", "aside"]), Card()])).toContain(
    "optional body with no nested block (`body`)",
  );
  expect(m.prompt([Card(["tip", "aside"])])).toContain(
    "optional body with only `tip` or `aside` blocks nested (`body`)",
  );
});

test("prop issues come in the order the props are written, then the missing ones", () => {
  const Shot = m.block("shot", {
    props: {
      src: m.string(),
      alt: m.string(),
      width: m.number(),
      href: m.optional(m.string()),
      title: m.optional(m.string()),
    },
    fragments: { caption: m.paragraph() },
  });
  const order = (block: m.Block) =>
    m.safeParse(Shot, block).issues.map(({ code, path }) => `${code} ${path.join(".")}`);

  expect(order({ name: "shot", props: { colour: "red", width: "wide" }, children: [] })).toEqual([
    "prop-unknown colour",
    "prop-invalid width",
    "prop-missing src",
    "prop-missing alt",
    "fragment-missing caption",
  ]);
  // An adapter says where the props it left out of `props` were written.
  expect(
    order({
      name: "shot",
      props: { colour: "red", width: "wide", src: "a.png", alt: "A" },
      unbound: { title: "frontmatter.name" },
      unsafe: { href: "javascript:alert(1)" },
      written: [":title", "colour", ":href", "width", "src", "alt"],
      children: [paragraph("A caption.")],
    }),
  ).toEqual([
    "prop-unbound title",
    "prop-unknown colour",
    "prop-unsafe href",
    "prop-invalid width",
  ]);
});

test("a block with no fragments takes any Markdown as its body", () => {
  const Note = m.block("note", {
    props: { tone: m.optional(m.picklist(["info", "warn"]), "info") },
  });
  const content = [heading("Water"), paragraph("Bring ", strong("two"), " litres."), list("One")];

  expect(Note.fragments).toEqual({ body: m.richText() });
  const read = m.safeParse(Note, { name: "note", props: { tone: "warn" }, children: content });
  expect(read).toEqual({
    success: true,
    output: { tone: "warn", body: content },
    issues: [],
    pending: [],
  });
  expect(m.nodesOf(read.output, "body")).toEqual(content);
  expect(m.safeParse(Note, { name: "note", props: {}, children: [] }).output).toEqual({
    tone: "info",
    body: [],
  });
  expect(m.write(Note, { tone: "warn", body: [paragraph("Bring water.")] })).toBe(
    '::note{tone="warn"}\nBring water.\n::',
  );
  expect(m.prompt([Note])).toContain("Fragments: optional body (`body`).");
  expect(m.toJsonSchema(Note).properties).toEqual({
    tone: { type: "string", enum: ["info", "warn"], default: "info" },
  });

  // An empty record is a block that takes no content, and a declared fragment gets no default.
  const Divider = m.block("divider", { props: { label: m.string() }, fragments: {} });
  const Titled = m.block("titled", { fragments: { title: m.heading() } });
  const extra = [heading("Water"), paragraph("Bring water.")];
  expect(Divider.fragments).toEqual({});
  expect(m.safeParse(Divider, { name: "divider", props: { label: "A" }, children: extra })).toEqual(
    expect.objectContaining({
      output: { label: "A" },
      issues: [
        expect.objectContaining({
          code: "content-unexpected",
          node: { type: "heading", tag: "h2" },
        }),
        expect.objectContaining({
          code: "content-unexpected",
          message: 'divider "Water": the paragraph "Bring water." fits no fragment. Remove it.',
        }),
      ],
    }),
  );
  expect(
    m
      .safeParse(Titled, { name: "titled", props: {}, children: extra })
      .issues.map((one) => one.code),
  ).toEqual(["content-unexpected"]);

  // Each shape of a variant follows the same rule.
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["tip"]) } },
      { props: { type: m.picklist(["closed"]) }, fragments: {} },
    ]),
  );
  const notice = (type: string): m.Block => ({ name: "notice", props: { type }, children: extra });
  expect(m.safeParse(Notice, notice("tip"))).toMatchObject({
    success: true,
    output: { type: "tip", body: extra },
  });
  expect(m.safeParse(Notice, notice("closed")).issues.map((one) => one.code)).toEqual([
    "content-unexpected",
    "content-unexpected",
  ]);
  expect(m.write(Notice, { type: "tip", body: [paragraph("Bring water.")] })).toBe(
    '::notice{type="tip"}\nBring water.\n::',
  );

  // The body is a key of the flat output, so a prop cannot have its name.
  expect(() => m.block("card", { props: { body: m.string() } })).toThrow(
    'card has a prop named "body", which is where the content of a block with no fragments goes. Rename the prop, or write fragments: {} for a block that takes no content.',
  );
  expect(m.block("card", { props: { body: m.string() }, fragments: {} }).fragments).toEqual({});
});

test("a loose shape leaves out the props it does not name, and raises no issue", () => {
  const shape = { props: { tone: m.picklist(["info", "warn"]) }, fragments: {} };
  const Strict = m.block("note", shape);
  const Loose = m.block("note", { ...shape, loose: true });
  const note: m.Block = {
    name: "note",
    props: { tone: "warn", colour: "red", tags: ["a"] },
    children: [],
  };

  expect(m.safeParse(Strict, note).issues.map(({ code, path }) => [code, path])).toEqual([
    ["prop-unknown", ["colour"]],
    ["prop-unknown", ["tags"]],
  ]);
  expect(Loose.loose).toBe(true);
  expect(Strict).not.toHaveProperty("loose");
  expect(m.safeParse(Loose, note)).toEqual({
    success: true,
    output: { tone: "warn" },
    issues: [],
    pending: [],
  });
  // The props it names are still checked.
  expect(
    m
      .safeParse(Loose, { ...note, props: { tone: "loud", colour: "red" } })
      .issues.map(({ code, path }) => [code, path]),
  ).toEqual([["prop-invalid", ["tone"]]]);

  // Each shape of a variant says so for itself.
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["tip"]) }, loose: true },
      { props: { type: m.picklist(["closed"]) } },
    ]),
  );
  const codes = (type: string): string[] =>
    m
      .safeParse(Notice, { name: "notice", props: { type, colour: "red" }, children: [] })
      .issues.map((one) => one.code);
  expect(codes("tip")).toEqual([]);
  expect(codes("closed")).toEqual(["prop-unknown"]);
});

test("a rich text prop is one line of Markdown, read as nodes", () => {
  const Card = m.block("card", {
    props: { title: m.richText(), note: m.optional(m.richText()) },
    fragments: {},
  });
  const read = (props: Record<string, unknown>): m.Result<unknown> =>
    m.safeParse(Card, { name: "card", props, children: [] });
  const title = [text("Marmot "), strong("Ridge")];

  // A plain string is one text node: the core has no parser to read its Markdown with.
  expect(read({ title: "Marmot **Ridge**" })).toEqual({
    success: true,
    output: { title: [text("Marmot **Ridge**")] },
    issues: [],
    pending: [],
  });
  // An adapter that was given the schemas hands over the nodes.
  expect(read({ title, note: "" }).output).toEqual({ title, note: [] });
  expect(
    [{}, { title: 8 }, { title: [8] }, { title: true }].map((props) =>
      read(props).issues.map((issue) => issue.message),
    ),
  ).toEqual([
    ["card, title: the prop is missing. Add it to the block."],
    ["card, title: 8 is not text. Put it in quotes."],
    ["card, title: it is a list, not text. Write one line of text."],
    ["card, title: it has no value. Write one after it."],
  ]);

  expect(m.write(Card, { title })).toBe('::card{title="Marmot **Ridge**"}\n::');
  expect(m.toJsonSchema(Card).properties).toEqual({
    title: { type: "string", contentMediaType: "text/markdown" },
    note: { type: "string", contentMediaType: "text/markdown" },
  });
  expect(m.prompt([Card])).toContain(
    "Props: `title` (one line of Markdown), `note` (optional one line of Markdown).",
  );
});

/** What `safeParse` gives for the nodes, and again for what `write` prints from that output. */
async function twice<S extends m.BlockSchema>(
  schema: S,
  ...children: m.Node[]
): Promise<m.Result<unknown>> {
  const read = m.safeParse(schema, { name: schema.name, props: {}, children });
  const [again] = await comark().read(m.write(schema, read.output as m.InferInput<S>));
  expect(again && m.safeParse(schema, again).output).toEqual(read.output);
  return read;
}

test("a fragment keeps its side of the fragments declared around it", async () => {
  const fragments = {
    eyebrow: m.optional(m.paragraph(m.text())),
    title: m.heading(),
    description: m.optional(m.paragraph(m.text())),
  };
  const Intro = m.block("intro", { fragments });
  const title = heading("Gear list");

  expect(
    (await twice(Intro, paragraph("Before you go"), title, paragraph("Pack light."))).output,
  ).toEqual({ eyebrow: "Before you go", title: "Gear list", description: "Pack light." });
  expect((await twice(Intro, paragraph("Before you go"), title)).output).toEqual({
    eyebrow: "Before you go",
    title: "Gear list",
  });
  // The paragraph under the heading is never the eyebrow, though the eyebrow is declared first.
  expect(await twice(Intro, title, paragraph("Pack light."))).toEqual({
    success: true,
    output: { title: "Gear list", description: "Pack light." },
    issues: [],
    pending: [],
  });
  expect((await twice(Intro, title)).output).toEqual({ title: "Gear list" });

  // Each side has one fragment, so a second paragraph there is nobody's.
  const Story = m.block("story", { fragments: { ...fragments, body: m.richText() } });
  const more = paragraph("Check the forecast.");
  const last = paragraph("Tell someone your route.");
  const story = await twice(
    Story,
    paragraph("Before you go"),
    more,
    title,
    paragraph("Pack light."),
    last,
  );
  expect(story.output).toEqual({
    eyebrow: "Before you go",
    title: "Gear list",
    description: "Pack light.",
    body: [more, last],
  });
  expect(
    (await twice(Intro, title, paragraph("Pack light."), last)).issues.map(
      (issue) => issue.message,
    ),
  ).toEqual([
    'intro "Gear list": the paragraph "Tell someone your route." fits no fragment. Remove it.',
  ]);

  // A fragment that claimed no node holds no side: the two paragraphs are first and second again.
  const Loose = m.block("loose", {
    fragments: { ...fragments, title: m.optional(m.heading()) },
  });
  expect((await twice(Loose, paragraph("Pack light."))).output).toEqual({ eyebrow: "Pack light." });
  expect((await twice(Loose, paragraph("Before you go"), paragraph("Pack light."))).output).toEqual(
    { eyebrow: "Before you go", description: "Pack light." },
  );

  // The nested blocks hold a side as the heading does, at their first and their last node.
  const Tip = m.block("tip", { fragments: { text: m.paragraph(m.text()) } });
  const Tips = m.block("tips", {
    fragments: { ...fragments, tips: m.array(Tip), note: m.optional(m.paragraph(m.text())) },
  });
  const tip = (value: string): m.Node => ["tip", {}, paragraph(value)];
  expect(
    (await twice(Tips, title, tip("Wool socks."), tip("A spare lamp."), paragraph("Weigh it.")))
      .output,
  ).toEqual({
    title: "Gear list",
    tips: [{ text: "Wool socks." }, { text: "A spare lamp." }],
    note: "Weigh it.",
  });
});

test("a link or an image claims its paragraph before a paragraph fragment does", async () => {
  const text = m.paragraph(m.text());
  const action = paragraph(link("See the route", "/routes/marmot-ridge"));
  const output = {
    text: "Two days, one hut.",
    action: { href: "/routes/marmot-ridge", text: "See the route" },
  };

  for (const fragments of [
    { text, action: m.link() },
    { action: m.link(), text },
  ]) {
    const Cta = m.block("cta", { fragments });
    expect(await twice(Cta, action, paragraph("Two days, one hut."))).toEqual({
      success: true,
      output,
      issues: [],
      pending: [],
    });
    expect((await twice(Cta, paragraph("Two days, one hut."), action)).output).toEqual(output);
  }

  const photo: m.Node = ["img", { src: "/hut.jpg", alt: "The hut at dusk" }];
  const Shot = m.block("shot", { fragments: { caption: m.optional(text), photo: m.image() } });
  expect((await twice(Shot, paragraph(photo))).output).toEqual({
    photo: { src: "/hut.jpg", alt: "The hut at dusk" },
  });
  // With no link left to take it, a second link paragraph is a paragraph like any other.
  const Pair = m.block("pair", { fragments: { action: m.link(), text } });
  expect(m.safeParse(Pair, { name: "pair", props: {}, children: [action, action] }).output).toEqual(
    { action: output.action, text: "See the route" },
  );
});

test("a check gets the file of the block, on a prop and in a nested block too", () => {
  const seen: unknown[] = [];
  const note = (_: unknown, source: { file?: string }): boolean => seen.push(source.file) > 0;
  const Step = m.pipe(
    m.block("step", { props: { id: m.pipe(m.string(), m.check(note, "")) } }),
    m.check(note, ""),
  );
  const Guide = m.pipe(m.block("guide", { fragments: { step: Step } }), m.check(note, ""));
  const step: m.Node = ["step", { id: "a" }];

  m.safeParse(Guide, { name: "guide", props: {}, children: [step], file: "guides/a.md" });
  expect(seen).toEqual(["guides/a.md", "guides/a.md", "guides/a.md"]);
  // A block that no file holds, such as one a model streams, has none.
  m.safeParse(Guide, { name: "guide", props: {}, children: [step] });
  expect(seen.slice(3)).toEqual([undefined, undefined, undefined]);
});

test("empty text nodes do not satisfy a rich text content check", () => {
  const Card = m.block("card", {
    fragments: {
      body: m.pipe(
        m.richText(),
        m.check((nodes) => nodes.length > 0, "Add content."),
      ),
    },
  });
  const result = m.safeParse(Card, { name: "card", props: {}, children: [""] });
  expect(result.success).toBe(false);
  expect(m.nodesOf(result.output, "body")).toEqual([]);
});
