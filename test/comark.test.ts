import { readFileSync } from "node:fs";
import { createMarkdownParser } from "comark";
import { expect, test } from "vite-plus/test";
import { comark, sourceOf, type ComarkNode } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { safeParse } from "../src/index.ts";
import { hasLine, paragraph, text } from "./nodes.ts";

const source = readFileSync(new URL("fixtures/trail-guide.comark.md", import.meta.url), "utf8");
const adapter = comark();

test("reads every fence, nested ones included, with attributes as props and no line", async () => {
  const blocks = await adapter.read(source, { file: "docs/trails.md" });

  expect(blocks.map((block) => block.name)).toEqual([
    "trail-card",
    "tabs",
    "tabs-item",
    "trail-card",
    "tabs-item",
  ]);
  expect(blocks[0]).toEqual({
    name: "trail-card",
    file: "docs/trails.md",
    // A quoted attribute is a string, a bare one is `true`, and a `:` one holds JSON.
    props: { variant: "outline", href: "/routes/marmot-ridge", featured: true, stars: 4 },
    children: [
      { type: "heading", attrs: { depth: 2 }, children: [text("Marmot Ridge")] },
      paragraph(
        text("Download "),
        { type: "link", attrs: { href: "/maps/marmot.pdf" }, children: [text("the map")] },
        text(" before you lose signal."),
      ),
      {
        type: "list",
        attrs: { ordered: false },
        children: [
          {
            type: "item",
            children: [
              paragraph(text("Distance: "), { type: "strong", children: [text("8")] }, text(" km")),
            ],
          },
          { type: "item", children: [paragraph(text("Climb: 320 m"))] },
        ],
      },
    ],
  });
  expect(blocks[3]?.props).toEqual({ href: "/routes/heron-lake" });
  for (const block of blocks) {
    expect(block.line).toBeUndefined();
    expect(block.open).toBeUndefined();
    expect(hasLine(block.children)).toBe(false);
  }
});

test("a nested fence is a block node in its parent's children", async () => {
  const [, tabs, item, card] = await adapter.read(source);

  expect(tabs?.children.map((node) => node.attrs?.name)).toEqual(["tabs-item", "tabs-item"]);
  expect(tabs?.children[0]?.children).toBe(item?.children);
  expect(item?.children).toEqual([
    { type: "block", attrs: { name: "trail-card", props: card?.props }, children: card?.children },
  ]);
});

test("a fence inside a code block is code, not a block", async () => {
  const blocks = await adapter.read(source);

  expect(blocks[4]?.children).toEqual([
    { type: "code", attrs: { lang: "md" }, value: "::trail-card\n## Heron Lake\n::" },
  ]);
});

test("an unclosed fence read with `partial` is open", async () => {
  const streamed =
    '::tabs\n:::tabs-item{label="Card"}\n::::trail-card\n## Heron Lake\n::::\n\nDistance: **3';
  const blocks = await adapter.read(streamed, { partial: true });

  expect(blocks.map((block) => [block.name, block.open])).toEqual([
    ["tabs", true],
    ["tabs-item", true],
    ["trail-card", undefined],
  ]);
  // Comark's auto-close ends the bold a model has not finished.
  expect(blocks[1]?.children.at(-1)).toEqual(
    paragraph(text("Distance: "), { type: "strong", children: [text("3")] }),
  );
});

test("a growing source keeps its open block until the closer arrives", async () => {
  const stream = comark();
  const whole = "::trail-card\n## Marmot Ridge\n\n- Distance: 8 km\n::\n";
  const open: unknown[] = [];
  // The cuts: inside the heading, after it, inside the item, on half a closer, and the end.
  for (const end of [14, 30, 40, 48, whole.length]) {
    const [block] = await stream.read(whole.slice(0, end), { partial: true });
    open.push(block?.open);
  }

  expect(open).toEqual([true, true, true, true, undefined]);
});

test("without `partial` an unclosed fence is read as written and is not open", async () => {
  const [block] = await adapter.read("::trail-card\nDistance: **3");

  expect(block?.open).toBeUndefined();
  expect(block?.children).toEqual([paragraph(text("Distance: **3"))]);
});

test("`write` gives a fence that reads back as the same block", async () => {
  for (const block of await adapter.read(source)) {
    expect(await adapter.read(adapter.write(block))).toContainEqual(block);
  }
  const [card] = await adapter.read(source);
  expect(adapter.write(card!)).toBe(
    [
      '::trail-card{variant="outline" href="/routes/marmot-ridge" featured :stars="4"}',
      "## Marmot Ridge",
      "",
      "Download [the map](/maps/marmot.pdf) before you lose signal.",
      "",
      "- Distance: **8** km",
      "- Climb: 320 m",
      "::",
    ].join("\n"),
  );
});

test("props of every JSON type survive `write`", async () => {
  const block = {
    name: "trail-card",
    props: {
      title: 'The "long" way',
      note: "it's steep",
      both: `"it's"`,
      lines: "one\ntwo",
      path: "C:\\maps",
      stars: 4,
      open: false,
      featured: true,
      tags: ["ridge", "lake"],
      empty: "",
    },
    children: [],
  };

  expect(await adapter.read(adapter.write(block))).toEqual([block]);
});

test("`from` reads the node a renderer holds, with or without Comark's unwrapping", async () => {
  const fence = '::trail-card{variant="outline"}\nBring water.\n::';
  const [read] = await adapter.read(fence);
  // Comark's default parse hands a renderer the block's only paragraph as bare text.
  const unwrapped = (await createMarkdownParser()(fence)).nodes[0] as ComarkNode;
  const kept = (await createMarkdownParser({ autoUnwrap: false })(fence)).nodes[0] as ComarkNode;

  expect(unwrapped).toEqual(["trail-card", { variant: "outline" }, "Bring water."]);
  expect(adapter.from(unwrapped)).toEqual(read);
  expect(adapter.from(kept)).toEqual(read);
});

test("`from` refuses a node that is not a component", () => {
  expect(() => adapter.from(["p", {}, "Bring water."])).toThrow(
    "comark().from() takes a component node, not <p>.",
  );
});

test("maps the rest of Comark's tree to neutral nodes", async () => {
  const [block] = await adapter.read(
    [
      "::guide",
      "- [x] Pack *light*",
      "- [ ] Check ~~snow~~ `ice`",
      "",
      "1. Start",
      "",
      "> Stay on the path.",
      "",
      "| Stat | Value |",
      "| :-- | --: |",
      "| Climb | 320 m |",
      "",
      "```ts [trail.ts] {1,3-4} twoslash",
      "const km = 8;",
      "```",
      "",
      "***",
      "",
      '![Ridge](/ridge.png "At dawn") and a :badge[New]{color="green"}\\',
      "next line",
      "",
      '<div class="note">Raw <b>HTML</b></div>',
      "::",
    ].join("\n"),
  );

  expect(block?.children).toEqual([
    {
      type: "list",
      attrs: { ordered: false },
      children: [
        {
          type: "item",
          attrs: { checked: true },
          children: [paragraph(text("Pack "), { type: "emphasis", children: [text("light")] })],
        },
        {
          type: "item",
          attrs: { checked: false },
          children: [
            paragraph(text("Check "), { type: "delete", children: [text("snow")] }, text(" "), {
              type: "inlineCode",
              value: "ice",
            }),
          ],
        },
      ],
    },
    {
      type: "list",
      attrs: { ordered: true },
      children: [{ type: "item", children: [paragraph(text("Start"))] }],
    },
    { type: "quote", children: [paragraph(text("Stay on the path."))] },
    {
      type: "table",
      children: [
        {
          type: "row",
          children: [
            { type: "cell", attrs: { align: "left" }, children: [text("Stat")] },
            { type: "cell", attrs: { align: "right" }, children: [text("Value")] },
          ],
        },
        {
          type: "row",
          children: [
            { type: "cell", attrs: { align: "left" }, children: [text("Climb")] },
            { type: "cell", attrs: { align: "right" }, children: [text("320 m")] },
          ],
        },
      ],
    },
    {
      type: "code",
      attrs: { lang: "ts", meta: "[trail.ts] {1,3-4} twoslash" },
      value: "const km = 8;",
    },
    { type: "rule" },
    paragraph(
      { type: "image", attrs: { src: "/ridge.png", alt: "Ridge", title: "At dawn" } },
      text(" and a "),
      {
        type: "block",
        attrs: { name: "badge", props: { color: "green" } },
        children: [text("New")],
      },
      { type: "break" },
      text("next line"),
    ),
    { type: "html", value: '<div class="note">Raw <b>HTML</b></div>' },
  ]);
  expect(await adapter.read(adapter.write(block!))).toContainEqual(block);
});

// The tree `@comark/plugin-shiki` leaves: one `span.line` per line, tokens inside, each line break in its line.
const highlighted: ComarkNode = [
  "diff",
  {},
  [
    "pre",
    { language: "ts", filename: "src/a.ts", highlights: [2], class: "shiki github-light" },
    [
      "code",
      { class: "language-ts" },
      ["span", { class: "line" }, ["span", { style: "color:#D73A49" }, "const"], " a = 1;", "\n"],
      ["span", { class: "line highlight" }, ["span", { style: "color:#D73A49" }, "export"], " {};"],
    ],
  ],
];

test("reads the source of a code block a highlighter already processed", () => {
  const block = adapter.from(highlighted);
  const [code] = block.children;

  expect(code).toEqual({
    type: "code",
    value: "const a = 1;\nexport {};",
    attrs: { lang: "ts", meta: "[src/a.ts] {2}" },
  });
  expect(safeParse(m.block("diff", { fragments: { before: m.code() } }), block).output).toEqual({
    before: {
      lang: "ts",
      meta: "[src/a.ts] {2}",
      filename: "src/a.ts",
      highlights: [2],
      value: "const a = 1;\nexport {};",
    },
  });
  // The highlighted lines stay reachable for a renderer that draws them.
  expect(code && sourceOf(code)).toBe(highlighted[2]);
});

test("an output leads back to the Comark element of each fragment, and an issue to its tag", async () => {
  const Diff = m.block("diff", { fragments: { title: m.heading(), before: m.code() } });
  const [block] = await adapter.read(
    "::diff\n## Close\n\n```ts\na();\n```\n\n- One\n\n1. Two\n\n:::note\nThree\n:::\n\nFour\n::",
  );
  const { output, issues } = safeParse(Diff, block!);

  const tags = (nodes: m.Nodes): unknown[] => nodes.map((node) => sourceOf(node)?.[0]);
  expect(tags(m.nodesOf(output, "before"))).toEqual(["pre"]);
  expect(tags(m.nodesOf(output, "title"))).toEqual(["h2"]);
  expect(issues.map((issue) => [issue.code, issue.node])).toEqual([
    ["content-unexpected", { type: "list", tag: "ul" }],
    ["content-unexpected", { type: "list", tag: "ol" }],
    ["content-unexpected", { type: "block", tag: "note" }],
    ["content-unexpected", { type: "paragraph", tag: "p" }],
  ]);
});

const Card = m.block("card", {
  props: { title: m.string(), count: m.optional(m.number()) },
});
const page = [
  "---",
  "title: Marmot Ridge",
  "---",
  "",
  '::card{:title="frontmatter.title" :count="stats.count"}',
  "::",
  "",
  '::card{:title="frontmatter.name"}',
  "::",
].join("\n");

test("resolves a bound prop from the front matter and from the data it is given", async () => {
  const [bound, unbound] = await adapter.read(page, { data: { stats: { count: 3 } } });

  expect(bound).toEqual({
    name: "card",
    props: { title: "Marmot Ridge", count: 3 },
    children: [],
  });
  expect(safeParse(Card, bound!).output).toEqual({ title: "Marmot Ridge", count: 3 });
  expect(unbound).toEqual({
    name: "card",
    props: {},
    children: [],
    unbound: { title: "frontmatter.name" },
  });
});

test("names the path of a bound prop that is not in the data", async () => {
  const [, unbound] = await adapter.read(page);
  const result = safeParse(Card, unbound!);

  // One issue: the prop is not also reported as missing.
  expect(result.issues).toEqual([
    {
      code: "prop-unbound",
      message:
        'card, title: `:title` points at frontmatter.name, which is not in the data. Fix the path, or write title="…" with the value.',
      path: ["title"],
      block: "card",
      where: "title",
      problem: "`:title` points at frontmatter.name, which is not in the data.",
      fix: 'Fix the path, or write title="…" with the value.',
      received: "frontmatter.name",
    },
  ]);
  expect(result.output).toEqual({});
});

test("`from` resolves the bound props of a node with the renderer's data", () => {
  const node: ComarkNode = ["card", { ":title": "data.trail.name", ":count": "2" }];

  expect(adapter.from(node, { data: { data: { trail: { name: "Marmot Ridge" } } } }).props).toEqual(
    { title: "Marmot Ridge", count: 2 },
  );
  expect(adapter.from(node)).toEqual({
    name: "card",
    props: { count: 2 },
    children: [],
    unbound: { title: "data.trail.name" },
  });
});

test("keeps what did not resolve when a block with a nested one is written and read again", async () => {
  const Deck = m.block("deck", { fragments: { cards: m.children(Card) } });
  const [deck] = await adapter.read('::deck\n:::card{:title="frontmatter.name"}\n:::\n::');

  expect(safeParse(Deck, deck!).issues.map((issue) => issue.message)).toEqual([
    'deck, card 1, title: `:title` points at frontmatter.name, which is not in the data. Fix the path, or write title="…" with the value.',
  ]);
});

test("a binding whose data throws is unbound, `__proto__` stays a prop and an unsafe bound URL is left out", () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const data = { data: { v: proxy, deep: proxy } };
  const node: ComarkNode = [
    "card",
    {
      ":ink": "data.v",
      ":size": "data.deep.x",
      ":__proto__": '"y"',
      href: "/a",
      ":href": '"javascript:alert(1)"',
      ":src": '"/b.png"',
    },
  ];

  const block = adapter.from(node, { data });

  expect(Object.keys(block.props)).toEqual(["ink", "__proto__", "href", "src"]);
  expect(block.props.href).toBe("/a");
  expect(block.unbound).toEqual({ size: "data.deep.x" });
  expect(() => safeParse(Card, block)).not.toThrow();
});

test("leads from the rest and from a nested block's output to their Comark elements", () => {
  const Mark = m.block("mark", { props: { at: m.string() }, fragments: { note: m.rest() } });
  const Shot = m.block("shot", { fragments: { marks: m.children(Mark), caption: m.rest() } });
  // A renderer holds the unwrapped form: the lone paragraph of a block is its bare text.
  const node: ComarkNode = [
    "shot",
    {},
    ["mark", { at: "x", bogus: "1" }, "Loose ", ["strong", {}, "text"]],
    ["p", {}, "A caption."],
    ["ul", {}, ["li", {}, "One"]],
  ];
  const { output } = safeParse(Shot, adapter.from(node));
  const tags = (nodes: m.Nodes): unknown[] => nodes.map((one) => sourceOf(one)?.[0]);

  expect(tags(m.nodesOf(output, "caption"))).toEqual(["p", "ul"]);
  expect(tags(output.caption ?? [])).toEqual(["p", "ul"]);
  expect(tags(m.nodesOf(output, "marks"))).toEqual(["mark"]);
  const [mark] = output.marks ?? [];
  expect(m.nodesOf(mark!, "note").map((one) => sourceOf(one))).toEqual([
    ["p", {}, "Loose ", ["strong", {}, "text"]],
  ]);
});
