import { readFileSync } from "node:fs";
import { createMarkdownParser } from "comark";
import { expect, test } from "vite-plus/test";
import { comark, typeOf, type Element } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { safeParse } from "../src/index.ts";
import { blockOf } from "../src/nodes.ts";
import type { Block } from "../src/types.ts";
import { hasLine, paragraph, text } from "./nodes.ts";

const source = readFileSync(new URL("fixtures/trail-guide.comark.md", import.meta.url), "utf8");
const adapter = comark();

// Comark reuses the nodes of a streamed parse, so the adapter must never change one: the trees
// these tests feed it are frozen, and a write to one throws.
function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freeze(inner);
  }
  return value;
}

// The note `$.written` that the adapter leaves on a component, to compare what a parser read.
function bare<T>(value: T): T {
  if (Array.isArray(value)) return value.map(bare) as T;
  if (typeof value !== "object" || value === null) return value;
  const { $, ...rest } = value as { $?: Record<string, unknown> };
  const { written: _written, ...notes } = $ ?? {};
  const out = Object.fromEntries(Object.entries(rest).map(([key, inner]) => [key, bare(inner)]));
  return (Object.keys(notes).length > 0 ? { ...out, $: notes } : out) as T;
}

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
      ["h2", {}, text("Marmot Ridge")],
      paragraph(
        text("Download "),
        ["a", { href: "/maps/marmot.pdf" }, text("the map")],
        text(" before you lose signal."),
      ),
      [
        "ul",
        {},
        ["li", {}, paragraph(text("Distance: "), ["strong", {}, text("8")], text(" km"))],
        ["li", {}, paragraph(text("Climb: 320 m"))],
      ],
    ],
  });
  expect(blocks[3]?.props).toEqual({ href: "/routes/heron-lake" });
  for (const block of blocks) {
    expect(block.line).toBeUndefined();
    expect(block.open).toBeUndefined();
    expect(hasLine(block.children)).toBe(false);
  }
});

test("a nested fence is a component element in its parent's children, registered as its block", async () => {
  const [, tabs, item, card] = await adapter.read(source);

  expect(tabs?.children.map((node) => blockOf(node)?.name)).toEqual(["tabs-item", "tabs-item"]);
  expect(blockOf(tabs!.children[0]!)).toBe(item);
  expect(blockOf(item!.children[0]!)).toBe(card);
  // Its children are Comark's own, and the element is Comark's tuple.
  expect(typeOf(tabs!.children[0]!)).toBe("block");
  expect((item!.children[0] as Element).slice(2)).toEqual(card?.children);
});

test("a fence inside a code block is code, not a block", async () => {
  const blocks = await adapter.read(source);

  expect(blocks[4]?.children).toEqual([
    [
      "pre",
      { language: "md" },
      ["code", { class: "language-md" }, "::trail-card\n## Heron Lake\n::"],
    ],
  ]);
  expect(blockOf(blocks[4]!.children[0]!)).toBeUndefined();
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
    paragraph(text("Distance: "), ["strong", {}, text("3")]),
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
      directory: "C:\\maps\\",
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
  const unwrapped = freeze((await createMarkdownParser()(fence)).nodes[0] as Element);
  const kept = freeze(
    (await createMarkdownParser({ autoUnwrap: false })(fence)).nodes[0] as Element,
  );

  expect(unwrapped).toEqual(["trail-card", { variant: "outline" }, "Bring water."]);
  const bareBlock = adapter.from(unwrapped);
  expect(bareBlock.props).toEqual(read?.props);
  // The children are the node's own, not wrapped in a paragraph: that is the reader's work.
  expect(bareBlock.children).toEqual(["Bring water."]);
  expect(adapter.from(kept).children).toEqual(read?.children);
  expect(blockOf(unwrapped)).toBe(bareBlock);
});

test("`from` refuses a node that is not a component", () => {
  expect(() => adapter.from(freeze(["p", {}, "Bring water."]))).toThrow(
    "comark().from() takes a component node, not <p>.",
  );
});

test("a frozen tree is read without a write to it, in `from` and in a full read", async () => {
  const parse = createMarkdownParser({ autoUnwrap: false, headingIds: false });
  const tree = freeze((await parse(source)).nodes);
  const first = (tree as Element[]).find((node) => node[0] === "trail-card")!;

  const block = adapter.from(first);
  expect(block.name).toBe("trail-card");
  expect(blockOf(first)).toBe(block);
  const Card = m.block("trail-card", {
    props: { variant: m.string() },
    fragments: { title: m.heading() },
  });
  expect(() => safeParse(Card, block)).not.toThrow();
  for (const node of tree) expect(Object.isFrozen(node)).toBe(true);
});

// The shapes of Comark 0.10 that markshape reads, measured. A bump of `comark` that renames a tag
// or an attribute fails here first, before the core reads a tree it no longer knows.
test("gives the rest of Comark's tree as Comark builds it", async () => {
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
      "> [!NOTE]",
      "> Mind the ice.",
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
      "",
      "<!-- aside -->",
      "::",
    ].join("\n"),
  );
  const box = (checked: boolean): Element => [
    "input",
    {
      class: "task-list-item-checkbox",
      type: "checkbox",
      ":disabled": "true",
      ...(checked && { ":checked": "true" }),
    },
  ];

  expect(bare(block?.children)).toEqual([
    [
      "ul",
      { class: "contains-task-list" },
      ["li", { class: "task-list-item" }, ["p", {}, box(true), " Pack ", ["em", {}, "light"]]],
      [
        "li",
        { class: "task-list-item" },
        ["p", {}, box(false), " Check ", ["del", {}, "snow"], " ", ["code", {}, "ice"]],
      ],
    ],
    ["ol", {}, ["li", {}, paragraph(text("Start"))]],
    ["blockquote", {}, paragraph(text("Stay on the path."))],
    ["blockquote", { as: "note" }, paragraph(text("Mind the ice."))],
    [
      "table",
      {},
      [
        "thead",
        {},
        [
          "tr",
          {},
          ["th", { style: "text-align:left" }, text("Stat")],
          ["th", { style: "text-align:right" }, text("Value")],
        ],
      ],
      [
        "tbody",
        {},
        [
          "tr",
          {},
          ["td", { style: "text-align:left" }, text("Climb")],
          ["td", { style: "text-align:right" }, text("320 m")],
        ],
      ],
    ],
    [
      "pre",
      { language: "ts", filename: "trail.ts", highlights: [1, 3, 4], meta: "twoslash" },
      ["code", { class: "language-ts" }, "const km = 8;"],
    ],
    ["hr", {}],
    paragraph(
      ["img", { src: "/ridge.png", alt: "Ridge", title: "At dawn" }],
      text(" and a "),
      ["badge", { color: "green" }, text("New")],
      ["br", {}],
      text("next line"),
    ),
    [
      "div",
      { class: "note", $: { html: 1, block: 1 } },
      "Raw ",
      ["b", { $: { html: 1, block: 0 } }, "HTML"],
    ],
    [null, {}, " aside "],
  ]);
  // Only a component is a block: not a list, an alert or a raw HTML element.
  expect(
    block?.children.map((node) => [typeOf(node), blockOf(node)?.name]).filter(([, name]) => name),
  ).toEqual([]);
  expect(block?.children.map(typeOf)).toEqual([
    "list",
    "list",
    "quote",
    "block",
    "table",
    "code",
    "rule",
    "paragraph",
    "html",
    "html",
  ]);
  expect(await adapter.read(adapter.write(block!))).toContainEqual(block);
});

// The tree `@comark/plugin-shiki` leaves: one `span.line` per line, tokens inside, each line break in its line.
const highlighted: Element = freeze([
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
]);

test("reads the source of a code block a highlighter already processed", () => {
  const block = adapter.from(highlighted);
  const [code] = block.children;

  // The tree is the highlighter's own, so a renderer finds the lines, the theme's `class` and `style`.
  expect(code).toBe(highlighted[2]);
  expect(safeParse(m.block("diff", { fragments: { before: m.code() } }), block).output).toEqual({
    before: {
      lang: "ts",
      meta: "[src/a.ts] {2}",
      filename: "src/a.ts",
      highlights: [2],
      value: "const a = 1;\nexport {};",
    },
  });
});

test("an output leads back to the Comark element of each fragment, and an issue to its tag", async () => {
  const Diff = m.block("diff", { fragments: { title: m.heading(), before: m.code() } });
  const [block] = await adapter.read(
    "::diff\n## Close\n\n```ts\na();\n```\n\n- One\n\n1. Two\n\n:::note\nThree\n:::\n\nFour\n::",
  );
  const { output, issues } = safeParse(Diff, block!);

  const tags = (nodes: m.Nodes): unknown[] => nodes.map((node) => (node as Element)[0]);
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
    bound: { title: "frontmatter.title", count: "stats.count" },
  });
  expect(safeParse(Card, bound!).output).toEqual({ title: "Marmot Ridge", count: 3, body: [] });
  expect(unbound).toEqual({
    name: "card",
    props: {},
    children: [],
    unbound: { title: "frontmatter.name" },
    written: [":title"],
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
  expect(result.output).toEqual({ body: [] });
});

test("`from` resolves the bound props of a node with the renderer's data", () => {
  const node: Element = ["card", { ":title": "data.trail.name", ":count": "2" }];

  expect(adapter.from(node, { data: { data: { trail: { name: "Marmot Ridge" } } } }).props).toEqual(
    { title: "Marmot Ridge", count: 2 },
  );
  expect(adapter.from(node)).toEqual({
    name: "card",
    props: { count: 2 },
    children: [],
    unbound: { title: "data.trail.name" },
    written: [":title", ":count"],
  });
});

test("keeps what did not resolve when a block with a nested one is written and read again", async () => {
  const Deck = m.block("deck", { fragments: { cards: m.array(Card) } });
  const [deck] = await adapter.read('::deck\n:::card{:title="frontmatter.name"}\n:::\n::');

  expect(safeParse(Deck, deck!).issues.map((issue) => issue.message)).toEqual([
    'deck, card 1, title: `:title` points at frontmatter.name, which is not in the data. Fix the path, or write title="…" with the value.',
  ]);
});

test("a binding whose data throws is unbound, `__proto__` stays a prop and an unsafe bound URL is noted", () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const data = { data: { v: proxy, deep: proxy } };
  const node: Element = [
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
  expect(block.unsafe).toEqual({ href: "javascript:alert(1)" });
  expect(() => safeParse(Card, block)).not.toThrow();
});

test("an output holds the Comark elements it was read from, loose text bare", () => {
  const Mark = m.block("mark", { props: { at: m.string() }, fragments: { note: m.richText() } });
  const Shot = m.block("shot", { fragments: { marks: m.array(Mark), caption: m.richText() } });
  // A renderer holds the unwrapped form: the lone paragraph of a block is its bare text.
  const node: Element = freeze([
    "shot",
    {},
    ["mark", { at: "x", bogus: "1" }, "Loose ", ["strong", {}, "text"]],
    ["p", {}, "A caption."],
    ["ul", {}, ["li", {}, "One"]],
  ]);
  const { output } = safeParse(Shot, adapter.from(node));
  const tags = (nodes: m.Nodes): unknown[] => nodes.map((one) => (one as Element)[0]);

  expect(tags(m.nodesOf(output, "caption"))).toEqual(["p", "ul"]);
  expect(tags(output.caption ?? [])).toEqual(["p", "ul"]);
  expect(m.nodesOf(output, "caption")).toEqual([node[3], node[4]]);
  expect(m.nodesOf(output, "caption")[0]).toBe(node[3]);
  expect(tags(m.nodesOf(output, "marks"))).toEqual(["mark"]);
  const [mark] = output.marks ?? [];
  // Loose text has no element of its own, so it stays as Comark holds it: with no paragraph.
  const note = m.nodesOf(mark!, "note");
  expect(note).toEqual(["Loose ", ["strong", {}, "text"]]);
  expect(note[1]).toBe((node[2] as Element)[3]);
});

test("gives the children Comark parsed, with a paragraph only where Comark keeps one", async () => {
  const Note = m.block("annotation", { fragments: { note: m.richText() } });
  const parse = createMarkdownParser();
  const read = async (source: string): Promise<[unknown[], unknown[]]> => {
    const [node] = (await parse(source)).nodes;
    freeze(node);
    const { output } = safeParse(Note, adapter.from(node as Element));
    return [[...m.nodesOf(output, "note")], (node as Element).slice(2)];
  };

  const [loose, own] = await read(":::annotation\nNote **b**\n:::");
  expect(own).toEqual(["Note ", ["strong", {}, "b"]]);
  expect(loose).toEqual(own);

  const [two, both] = await read(":::annotation\nNote **b**\n\nSecond\n:::");
  expect(both).toEqual([
    ["p", {}, "Note ", ["strong", {}, "b"]],
    ["p", {}, "Second"],
  ]);
  expect(two).toEqual(both);

  // `read` parses with every paragraph kept, so the paragraph is an element of the tree it read.
  const [block] = await adapter.read(":::annotation\nNote **b**\n:::");
  expect(m.nodesOf(safeParse(Note, block!).output, "note")).toEqual([["p", {}, ...own]]);
});

test("an unsafe bound value is a `prop-unsafe` issue and stays out of the output", async () => {
  const Shot = m.block("screenshot", {
    props: { src: m.string(), alt: m.string(), href: m.optional(m.string()) },
  });
  const fence = (attrs: string): string => `::screenshot{src="a.png" alt="A" ${attrs}}\n::`;
  const bound = `:href='"javascript:alert(1)"'`;

  const [block] = await adapter.read(fence(`href="https://safe.example" ${bound}`));
  expect(block?.unsafe).toEqual({ href: "javascript:alert(1)" });
  const beside = safeParse(Shot, block!);
  // The written value is what Comark's renderers pass on, so it stays.
  expect(beside.output).toEqual({
    src: "a.png",
    alt: "A",
    href: "https://safe.example",
    body: [],
  });
  expect(beside.issues).toEqual([
    {
      code: "prop-unsafe",
      message:
        'screenshot, href: `:href` gives "javascript:alert(1)", which Comark leaves out as unsafe. Bind an http or https URL, or a path.',
      path: ["href"],
      block: "screenshot",
      where: "href",
      problem: '`:href` gives "javascript:alert(1)", which Comark leaves out as unsafe.',
      fix: "Bind an http or https URL, or a path.",
      received: "javascript:alert(1)",
    },
  ]);

  // Alone it is the one issue: the prop is not also missing.
  const Linked = m.block("screenshot", {
    props: { src: m.string(), alt: m.string(), href: m.string() },
  });
  const [alone] = await adapter.read(fence(bound));
  const lone = safeParse(Linked, alone!);
  expect(lone.output).toEqual({ src: "a.png", alt: "A", body: [] });
  expect(lone.issues.map(({ code, path }) => [code, path])).toEqual([["prop-unsafe", ["href"]]]);

  // A path into the data is refused by the same rule, in a nested block and while streaming too.
  const Page = m.block("page", { fragments: { shots: m.array(Linked) } });
  const data = { data: { link: "javascript:alert(2)" } };
  const nested = `::page\n:::screenshot{src="a.png" alt="A" :href="data.link"}\n:::\n::`;
  for (const partial of [false, true]) {
    const [page] = await adapter.read(nested, { data, partial });
    const told = safeParse(Page, page!);
    expect(told.output).toEqual({ shots: [{ src: "a.png", alt: "A", body: [] }] });
    expect(told.issues.map(({ code, path, received }) => [code, path, received])).toEqual([
      ["prop-unsafe", ["shots", 0, "href"], "javascript:alert(2)"],
    ]);
  }
  // The nested block's node carries the note, so a parent read again from its nodes reports it.
  const [page] = await adapter.read(nested, { data });
  const [again] = safeParse(Page, { ...page!, children: [...page!.children] }).issues;
  expect(again?.code).toBe("prop-unsafe");

  // A safe binding leaves no note.
  const [safe] = await adapter.read(fence(`:href='"https://safe.example"'`));
  expect(safe?.unsafe).toBeUndefined();
  expect(safeParse(Linked, safe!).success).toBe(true);
});

test("a static unsafe value is a `prop-unsafe` issue, and issues follow the order of the fence", async () => {
  const Shot = m.block("screenshot", {
    props: { src: m.string(), width: m.optional(m.number()), href: m.optional(m.string()) },
  });
  const source =
    '::screenshot{colour="red" href="javascript:alert(1)" width="wide" :src="frontmatter.shot"}\n::';
  const [block] = await adapter.read(source);

  expect(block).toEqual({
    name: "screenshot",
    props: { colour: "red", width: "wide" },
    children: [],
    unbound: { src: "frontmatter.shot" },
    unsafe: { href: "javascript:alert(1)" },
    written: ["colour", "href", "width", ":src"],
  });
  const result = safeParse(Shot, block!);
  expect(result.output).toEqual({ body: [] });
  expect(result.issues.map(({ code, message }) => [code, message])).toEqual([
    [
      "prop-unknown",
      "screenshot, colour: the block has no such prop. Remove it, or use one of src, width, href.",
    ],
    [
      "prop-unsafe",
      'screenshot, href: `href` is "javascript:alert(1)", which Comark leaves out as unsafe. Write an http or https URL, or a path.',
    ],
    ["prop-invalid", 'screenshot, width: "wide" is not a number. Write a number such as 8.'],
    [
      "prop-unbound",
      'screenshot, src: `:src` points at frontmatter.shot, which is not in the data. Fix the path, or write src="…" with the value.',
    ],
  ]);

  // A handler is left out by the same rule, and a safe fence has no note at all.
  const [handler] = await adapter.read('::screenshot{src="a.png" onclick="steal()"}\n::');
  expect(safeParse(Shot, handler!).issues.map(({ code, path }) => [code, path])).toEqual([
    ["prop-unsafe", ["onclick"]],
  ]);
  const [safe] = await adapter.read('::screenshot{src="a.png" href="/a"}\n::');
  expect(safe).toEqual({ name: "screenshot", props: { src: "a.png", href: "/a" }, children: [] });
});

test("a prop that must be bound reads a binding and refuses a value, and `write` reads back", async () => {
  const Byline = m.block("byline", {
    props: { author: m.bound(m.string()), role: m.optional(m.string()) },
  });
  const page = (attrs: string): string => `---\nauthor: Ada\n---\n\n::byline{${attrs}}\n::`;

  const [bound] = await adapter.read(page(':author="frontmatter.author" role="Guide"'));
  expect(bound).toEqual({
    name: "byline",
    props: { author: "Ada", role: "Guide" },
    children: [],
    bound: { author: "frontmatter.author" },
  });
  expect(safeParse(Byline, bound!)).toMatchObject({ success: true, output: { author: "Ada" } });

  // Text, and JSON in a `:prop`, are both a value written in the fence.
  for (const attrs of ['author="Ada"', `:author='"Ada"'`]) {
    const [literal] = await adapter.read(page(attrs));
    expect(safeParse(Byline, literal!).issues.map(({ code, path }) => [code, path])).toEqual([
      ["prop-literal", ["author"]],
    ]);
  }
  // A binding that names nothing is unbound, and not also a literal or missing.
  const [lost] = await adapter.read(page(':author="frontmatter.writer"'));
  expect(safeParse(Byline, lost!).issues.map(({ code }) => code)).toEqual(["prop-unbound"]);

  // Inside a parent the note travels with the node.
  const Post = m.block("post", { fragments: { by: Byline } });
  const [post] = await adapter.read(
    `---\nauthor: Ada\n---\n\n::post\n:::byline{:author="frontmatter.author"}\n:::\n::`,
  );
  expect(safeParse(Post, post!)).toMatchObject({
    success: true,
    output: { by: { author: "Ada" } },
  });

  const written = m.write(Byline, { author: "Ada", role: "Guide", body: [] });
  expect(written).toBe('::byline{:author="author" role="Guide"}\n::');
  const [back] = await adapter.read(written, { data: { author: "Ada" } });
  expect(safeParse(Byline, back!)).toMatchObject({
    success: true,
    output: { author: "Ada", role: "Guide" },
  });
});

test("`write` puts a list or an object prop in the block's YAML props, and reads it back", async () => {
  const inner: Block = {
    name: "code-sample",
    props: { ignore: ["items", "ui.content"], collapse: true },
    children: [],
  };
  const block: Block = {
    name: "code-sample",
    props: {
      title: "Menu",
      ignore: ["items", "ui.content"],
      props: { items: [[{ label: "Ada", "max width": 3 }], []], on: "yes", note: "a: b" },
      empty: {},
      stars: 4,
    },
    children: [
      ["p", {}, "Body."],
      [inner.name, { ...inner.props }, ...inner.children],
    ],
  };
  const written = adapter.write(block);

  expect(written).toBe(
    [
      '::code-sample{title="Menu" :stars="4"}',
      "---",
      "ignore:",
      "  - items",
      "  - ui.content",
      "props:",
      "  items:",
      "    - - label: Ada",
      "        max width: 3",
      "    - []",
      '  "on": "yes"',
      '  note: "a: b"',
      "empty: {}",
      "---",
      "Body.",
      "",
      ":::code-sample{collapse}",
      "---",
      "ignore:",
      "  - items",
      "  - ui.content",
      "---",
      ":::",
      "::",
    ].join("\n"),
  );
  // A nested component keeps Comark's raw attributes: a bare flag is `:collapse="true"`, a list is a `:` binding.
  const raw: Element = [inner.name, { ":collapse": "true", ":ignore": ["items", "ui.content"] }];
  const again = await adapter.read(adapter.write((await adapter.read(written))[0]!));
  for (const [read] of [await adapter.read(written), again]) {
    const nested = bare(read!.children[1]!) as Element;
    expect(bare(read!.children[0])).toEqual(["p", {}, "Body."]);
    expect(nested).toEqual(raw);
    expect(adapter.from(nested).props).toEqual(inner.props);
  }
});

test("an inline component keeps a list prop in its attributes", async () => {
  const [block] = await adapter.read(`::card\nSee :tag-list{:tags='["hut","pass"]'} here.\n::`);

  expect(adapter.write(block!)).toBe(`::card\nSee :tag-list{:tags='["hut","pass"]'} here.\n::`);
});

test("incremental streaming matches a fresh parse on every increment", async () => {
  const lines = [
    '::trail-card{variant="outline" href="/routes/marmot-ridge"}',
    "## Marmot Ridge",
    "",
    "- Distance: **8** km",
    "- Climb: 320 m",
    "",
  ];
  for (let i = 0; i < 16; i++) {
    lines.push(
      `Waypoint ${i + 1}: Follow the cairns past **Ridge ${i + 1}** and check [the map](/maps/${i + 1}.pdf).`,
    );
    if (i % 3 === 2) lines.push("");
  }
  lines.push(
    "",
    "```ts",
    "const x = 1;",
    "",
    "const y = 2;",
    "```",
    "",
    ':::note{label="Water"}',
    "Refill at the stream.",
    ":::",
    "",
    "Final descent to the trailhead.",
    "::",
    "",
    "::after-block",
    "Outside text.",
    "::",
  );
  const full = lines.join("\n");
  const incremental = comark();
  const steps = 60;
  for (let i = 1; i <= steps; i++) {
    const slice = full.slice(0, Math.round((full.length * i) / steps));
    const got = await incremental.read(slice, { partial: true });
    const expected = await comark().read(slice, { partial: true });
    expect(got, `step ${i}`).toEqual(expected);
    // The next parse reuses these nodes, so it must not need to write to them.
    for (const block of got) freeze(block.children);
  }

  // The children kept from the committed prefix are Comark's nodes, and the block is their parent's.
  const finalBlocks = await incremental.read(full, { partial: true });
  expect(blockOf(finalBlocks[0]!.children[0]!)).toBeUndefined();
  expect(finalBlocks[0]!.children[0]).toEqual(["h2", {}, "Marmot Ridge"]);

  // A reference link definition arriving late falls back cleanly without stale output.
  const withRef = [
    "::trail-card",
    "## Ridge",
    "",
    "Paragraph one with [the map][m] and enough text to trigger the prefix cache.",
    "",
    "Paragraph two with more prose about the alpine pass and trail conditions.",
    "",
    "Paragraph three with even more prose about the climb to the summit ridge.",
    "",
    "Paragraph four before the link reference.",
    "",
    "[m]: /maps/ridge.pdf",
    "::",
  ].join("\n");
  const refAdapter = comark();
  const prefixBeforeRef = withRef.slice(0, withRef.indexOf("[m]:"));
  await refAdapter.read(prefixBeforeRef, { partial: true });
  expect(await refAdapter.read(withRef, { partial: true })).toEqual(
    await comark().read(withRef, { partial: true }),
  );
});

test("`whole` gives the file first, as one block with the front matter as props", async () => {
  const Page = m.block("page", { props: { title: m.string(), lead: m.richText() } });
  const page = [
    "---",
    "title: Trails",
    "lead: Pick a **short** one.",
    "---",
    "",
    "# Trails",
    "",
    "::trail-card",
    "## Heron Lake",
    "::",
    "",
  ].join("\n");
  const [file, card, ...others] = await adapter.read(page, { file: "trails.md", whole: Page });

  expect(file).toEqual({
    name: "page",
    file: "trails.md",
    line: 1,
    props: {
      title: "Trails",
      lead: [text("Pick a "), ["strong", {}, text("short")], text(" one.")],
    },
    children: [
      ["h1", {}, text("Trails")],
      ["trail-card", {}, ["h2", {}, text("Heron Lake")]],
    ],
  });
  // The fence follows, and holds the children of its node in the page.
  expect(card?.name).toBe("trail-card");
  expect(blockOf(file!.children[1]!)).toBe(card);
  expect(others).toEqual([]);
});

test("a schema reads a whole Comark page: its props, its prose and its nested blocks", async () => {
  const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });
  const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
  const Page = m.block("page", {
    props: { title: m.string() },
    fragments: { sections: m.array([Hero, Cta]) },
  });
  const page = '---\ntitle: Home\n---\n\n::hero\n# Plan the week\n::\n\n::cta{to="/start"}\n::\n';
  const [file] = await adapter.read(page, { whole: Page });

  expect(m.safeParse(Page, file!)).toEqual({
    success: true,
    output: {
      title: "Home",
      sections: [
        { block: "hero", title: "Plan the week" },
        { block: "cta", to: "/start" },
      ],
    },
    issues: [],
    pending: [],
  });
});

test("an alert that opens with a list reads as the block it is", async () => {
  const Note = m.block("note", { fragments: { items: m.list(m.text()) } });
  const Card = m.block("card", { fragments: { note: Note } });
  const [card] = await comark().read("::card\n> [!NOTE]\n> - a\n> - b\n::");
  const result = safeParse(Card, card as Block);

  expect(result.issues).toEqual([]);
  expect(result.output).toEqual({ note: { items: ["a", "b"] } });
});
