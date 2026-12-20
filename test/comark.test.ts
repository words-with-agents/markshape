import { readFileSync } from "node:fs";

import { expect, test } from "vite-plus/test";
import { comark, typeOf, type Element } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { safeParse } from "../src/index.ts";
import { blockOf } from "../src/nodes.ts";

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

test("a nested fence is a component element in its parent's children, registered as its block", async () => {
  const [, tabs, item, card] = await adapter.read(source);

  expect(tabs?.children.map((node) => blockOf(node)?.name)).toEqual(["tabs-item", "tabs-item"]);
  expect(blockOf(tabs!.children[0]!)).toBe(item);
  expect(blockOf(item!.children[0]!)).toBe(card);
  // Its children are Comark's own, and the element is Comark's tuple.
  expect(hasLine(tabs!.children)).toBe(false);
  expect(typeOf(tabs!.children[0]!)).toBe("block");
  expect((item!.children[0] as Element).slice(2)).toEqual(card?.children);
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

  expect(result.issues.map(({ code }) => code)).toEqual([
    "prop-unknown",
    "prop-unsafe",
    "prop-invalid",
    "prop-unbound",
  ]);
});
test("a value removed by Comark security still has its binding", async () => {
  const schema = m.block("card", { props: { href: m.string() } });
  const [block] = await adapter.read(`::card{:href='"javascript:alert(1)"'}\n::`);
  expect(m.safeParse(schema, block!).issues[0]?.code).toBe("prop-unsafe");
});

test("a growing fence reads like a fresh parse across chunk boundaries", async () => {
  const stream = comark();
  let input = "::note\n";
  for (const chunk of ["Word.\n\n".repeat(75), "More.\n\n".repeat(80), "**End", "**\n::"]) {
    input += chunk;
    const options = { partial: true };
    const blocks = await stream.read(input, options);
    expect(blocks).toEqual(await comark().read(input, options));
    for (const block of blocks) freeze(block.children);
  }
});

test("concurrent streams keep their own completed paragraphs", async () => {
  const stream = comark();
  const sources = ["Ridge", "Lake"].map((word) => "::note\n" + (word + ".\n\n").repeat(100));
  const read = (adapter: ReturnType<typeof comark>, source: string) =>
    adapter.read(source, { partial: true });
  const results = await Promise.all(sources.map((source) => read(stream, source)));
  expect(results).toEqual(await Promise.all(sources.map((source) => read(comark(), source))));
});
