import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import { markdown } from "../src/markdown.ts";
import { childrenOf, typeOf } from "../src/nodes.ts";
import { stringify, stringifyPlain } from "../src/stringify.ts";
import type { Node, NodeType } from "../src/types.ts";
import { paragraph, text, withoutLines } from "./nodes.ts";

const file = markdown({ name: "doc" });
const fences = comark();
const strong = (...c: Node[]): Node => ["strong", {}, ...c];
const item = (...c: Node[]): Node => ["li", {}, ...c];
const cell = (v: string, align?: string, tag = "td"): Node => [
  tag,
  align ? { style: `text-align:${align}` } : {},
  text(v),
];
const row = (...c: Node[]): Node => ["tr", {}, ...c];
const block = (name: string, props: Record<string, unknown>, ...c: Node[]): Node => [
  name,
  { ...props },
  ...c,
];

const bare = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map(bare) as T;
  if (typeof value !== "object" || value === null) return value;
  const { $, ...rest } = value as { $?: Record<string, unknown> };
  const { written: _, ...notes } = $ ?? {};
  const out = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, bare(v)]));
  return (Object.keys(notes).length > 0 ? { ...out, $: notes } : out) as T;
};
const throughComark = async (nodes: Node[]) => {
  const [read] = await fences.read(fences.write({ name: "doc", props: {}, children: nodes }));
  return read && bare(read.children);
};
const throughMarkdown = (nodes: Node[]) =>
  withoutLines(file.read(stringify(nodes))[0]?.children ?? []);

const everyType: Node[] = [
  ["h2", {}, text("Marmot Ridge")],
  paragraph(
    text("See "),
    ["a", { href: "/m.pdf", title: "Map" }, text("the "), strong(text("map"))],
    text(", "),
    ["em", {}, text("then")],
    text(" "),
    ["del", {}, text("run")],
    text(" to "),
    ["code", {}, "N 46.5"],
    ["br", {}],
    ["img", { src: "/r.png", alt: "Ridge" }],
  ),
  ["ul", {}, item(paragraph(text("Distance: "), strong(text("8")), text(" km")))],
  ["ol", { start: "3" }, item(paragraph(text("Start")), ["ul", {}, item(paragraph(text("Rest")))])],
  [
    "ul",
    { class: "contains-task-list" },
    [
      "li",
      { class: "task-list-item" },
      [
        "p",
        {},
        [
          "input",
          {
            class: "task-list-item-checkbox",
            type: "checkbox",
            ":disabled": "true",
            ":checked": "true",
          },
        ],
        " Map",
      ],
    ],
  ],
  [
    "table",
    {},
    ["thead", {}, row(cell("Stat", "left", "th"), cell("Val", "right", "th"))],
    ["tbody", {}, row(cell("Climb", "left"), cell("320 m", "right"))],
  ],
  [
    "pre",
    { language: "ts", filename: "trail.ts" },
    ["code", { class: "language-ts" }, "const km = 8;"],
  ],
  ["blockquote", {}, paragraph(text("Stay on the path."))],
  ["hr", {}],
  [null, { $: { html: 1 } }, '<div class="note">Raw</div>'],
];

test("writes every node type and round-trips through Markdown and Comark", async () => {
  const types = (nodes: readonly Node[]): NodeType[] =>
    nodes.flatMap((n) => [typeOf(n), ...types(childrenOf(n))]);
  expect(new Set(types([block("card", {}, ...everyType)])).size).toBe(20);
  expect(throughMarkdown(everyType)).toEqual(everyType);
  const raw: Node = ["div", { class: "note", $: { html: 1, block: 1 } }, "Raw"];
  expect(await throughComark(everyType)).toEqual([...everyType.slice(0, -1), raw]);
});

test("nests fences with deeper colons, writes inline components, and keeps backslashes/bars safe", async () => {
  const tabs = block(
    "tabs",
    {},
    block("tab", { label: "A", path: "C:\\\\a", ":n": "2" }, paragraph(text("Hi"))),
  );
  expect(await throughComark([tabs])).toEqual([tabs]);

  const inline = [
    paragraph(text("Now "), block("badge", { color: "green" }, text("open")), text(".")),
  ];
  expect(stringify(inline)).toBe('Now :badge[open]{color="green"}.');
  expect(await throughComark(inline)).toEqual(inline);

  expect(
    stringifyPlain([
      ["h2", { id: "setup" }, "Setup"],
      ["p", {}, "Use {{ x }}[^1]"],
    ]),
  ).toBe("## Setup {#setup}\n\nUse {{ x }}[^1]");
});

test.each([
  "2 * 3 * 4, _private_, ~~c~~, `tick`, back\\slash",
  "[not link](/x) <b>tag</b> &amp; left | right",
  "# not heading",
  "> not quote",
  "- not item",
  "1. not item",
  "---",
  "::not-fence{a=1}",
  "see :badge and https://example.com and a@b.com",
  "word{.class} and C#",
])("escapes %j across paragraph, heading, list, and cell", async (value) => {
  const nodes: Node[] = [
    paragraph(text(value)),
    ["h3", {}, text(value)],
    ["ul", {}, item(paragraph(text(value)))],
    [
      "table",
      {},
      ["thead", {}, row(cell(value, undefined, "th"))],
      ["tbody", {}, row(cell(value))],
    ],
  ];
  expect(throughMarkdown(nodes)).toEqual(nodes);
  expect(await throughComark(nodes)).toEqual(nodes);
});

test("code fences handle many separate backtick runs", () => {
  const value = "`x".repeat(200_000) + "```";
  expect(stringify([["pre", {}, ["code", {}, value]]])).toBe(["````", value, "````"].join("\n"));
});

test("bars in links and images stay in their table cell", async () => {
  const table = String.raw`| Item | Count |
| --- | --- |
| [a\|b](/a\|b "x\|y") | 16 |
| ![a\|b](/b\|c "x\|y") | 17 |
| [path](/d\\\|e "x\\\|y") | 18 |
| [stuff]{key="x\|y"} | 19 |`;

  const [doc] = file.read(table);
  const [card] = await fences.read(`::card\n${table}\n::`);
  expect(file.read(file.write(doc!))[0]?.children).toEqual(doc?.children);
  expect((await fences.read(fences.write(card!)))[0]?.children).toEqual(card?.children);
});

test("Comark keeps a backslash before a bar in code and image text", async () => {
  const [card] = await fences.read(
    "::card\n| Item | Count |\n| --- | --- |\n| `a\\\\|b` | 16 |\n| ![a\\\\|b](/foo) | 17 |\n::",
  );
  expect((await fences.read(fences.write(card!)))[0]?.children).toEqual(card?.children);
});
