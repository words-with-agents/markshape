import { expect, test } from "vite-plus/test";
import { parseMarkdown } from "comark";
import { comark } from "../src/comark.ts";
import { markdown } from "../src/markdown.ts";
import { stringify } from "../src/stringify.ts";
import type { Node } from "../src/types.ts";
import { paragraph, text, withoutLines } from "./nodes.ts";

const file = markdown({ name: "doc" });
const fences = comark();

const strong = (...children: Node[]): Node => ["strong", {}, ...children];
const item = (...children: Node[]): Node => ["li", {}, ...children];
const list = (ordered: boolean, ...children: Node[]): Node => [
  ordered ? "ol" : "ul",
  {},
  ...children,
];
const cell = (value: string, align?: string, tag = "td"): Node => [
  tag,
  align ? { style: `text-align:${align}` } : {},
  text(value),
];
const row = (...cells: Node[]): Node => ["tr", {}, ...cells];
// The note `$.written` that the Comark adapter leaves on a component is not part of what was written.
function bare<T>(value: T): T {
  if (Array.isArray(value)) return value.map(bare) as T;
  if (typeof value !== "object" || value === null) return value;
  const { $, ...rest } = value as { $?: Record<string, unknown> };
  const { written: _written, ...notes } = $ ?? {};
  const out = Object.fromEntries(Object.entries(rest).map(([key, inner]) => [key, bare(inner)]));
  return (Object.keys(notes).length > 0 ? { ...out, $: notes } : out) as T;
}

async function throughComark(nodes: Node[]): Promise<Node[] | undefined> {
  const [read] = await fences.read(fences.write({ name: "doc", props: {}, children: nodes }));
  return read && bare(read.children);
}

function throughMarkdown(nodes: Node[]): Node[] {
  return withoutLines(file.read(stringify(nodes))[0]?.children ?? []);
}

const literal: [name: string, value: string][] = [
  ["marks", "2 * 3 * 4, snake_case, _private_, __init__, a ~ b ~~ c, `tick`, back\\slash"],
  [
    "links and tags",
    "[not a link](/x) ![not an image](/y) <b>not a tag</b> <!-- nor a comment --> a < b",
  ],
  ["entities", "AT&T &amp; &copy; &#35; fish & chips"],
  ["a table pipe", "left | right"],
  ["a heading", "# not a heading"],
  ["a slot", "#not-a-slot"],
  ["a quote", "> not a quote"],
  ["a bullet", "- not an item"],
  ["a plus", "+ not an item"],
  ["a number", "1. not an item, nor 2) this"],
  ["a negative number", "-5 degrees and +3"],
  ["a rule", "---"],
  ["an underline", "Title\n==="],
  ["a dash underline", "Title\n---"],
  ["a fence", "::not-a-fence{a=1}"],
  ["a closer", "text\n::"],
  ["an inline component", "see :badge and :badge[New]{color=green}, at 10:30, Label: value"],
  ["attributes", "word{.class} and [span]{#id}"],
  ["a task", "[x] not a task"],
  ["a code fence", "```\nnot code\n```"],
  ["a URL", "see https://example.com, www.example.com and trail@example.com"],
  ["a footnote", "note[^1]"],
  ["soft line breaks", "first\nsecond\n# third"],
  ["a closing hash", "C#"],
];

test.each(literal)("escapes %s in a paragraph", async (_, value) => {
  const nodes = [paragraph(text(value))];

  expect(throughMarkdown(nodes)).toEqual(nodes);
  expect(await throughComark(nodes)).toEqual(nodes);
});

test.each(literal.filter(([, value]) => !value.includes("\n")))(
  "escapes %s in a heading, an item and a cell",
  async (_, value) => {
    const nodes: Node[] = [
      ["h3", {}, text(value)],
      list(false, item(paragraph(text(value)))),
      [
        "table",
        {},
        ["thead", {}, row(cell(value, undefined, "th"), cell("b", undefined, "th"))],
        ["tbody", {}, row(cell("c"), cell(value))],
      ],
      ["blockquote", {}, paragraph(text(value))],
      paragraph(strong(text(value)), text(" "), ["a", { href: "/x" }, text(value)]),
    ];

    expect(throughMarkdown(nodes)).toEqual(nodes);
    expect(await throughComark(nodes)).toEqual(nodes);
  },
);
const sample = `# Title **bold** *em* ~~del~~ \`code\`

Text with [link](/to "T") and ![alt](/i.png "IT")  
after break.

- a
- [x] done

1. one

> quote

> [!NOTE]
> alert

***

| A | B |
| :- | -: |
| 1 | 2 |

\`\`\`ts [file.ts] {1-2} meta
const a = 1
\`\`\`

<div>raw</div>

::card{title="T" :n="2"}
#footer
foot
::

Inline :badge[New]{color="green"} here.
`;

test("the sample reads back as the same tree after stringify", async () => {
  const options = { autoUnwrap: false, headingIds: false };
  const { nodes } = await parseMarkdown(sample, options);
  const again = await parseMarkdown(stringify(nodes), options);

  expect(again.nodes).toEqual(nodes);
});

// What Comark reads, written and read again, is the same tree.
test.each([
  ["a styled span alone on a line", "[docs]{.hint}"],
  ["a span with text around it", "See [docs]{.hint} first."],
  ["raw HTML with a quote in an attribute", '<div title="a&quot;b">x</div>'],
  ["raw HTML with escaped markup in its text", "<div>&lt;script&gt;alert(1)&lt;/script&gt;</div>"],
  ["raw HTML with an ampersand", '<div title="a&amp;b">x &amp; y</div>'],
  ["a heading with an id and a class", "## H {#id .big}"],
  ["marks with attributes", '**b**{.x} *e*{#q} ~~d~~{.z} `c`{.k} and **f**{key="v"}'],
  ["a link with a target", '[l](/u "T"){target="_blank"}'],
  ["an image with a width", '![a](/b.png){width="3"}'],
  ["an inline component alone", ":badge[x]"],
  ["an inline component with props alone", ':badge[x]{color="green"}'],
  ["an inline component in a fence", "::card\n:badge[x]\n::"],
  ["two trailing backslashes", String.raw`[file]{path="maps\\"}`],
  ["a Windows path in a span", String.raw`[file]{path="C:\work\agent"}`],
  ["a pattern in an inline component", String.raw`Try :badge[x]{pattern="\d+"} here.`],
  [
    "a backslash before a bar in a span",
    String.raw`| Item | Count |
| --- | --- |
| [x]{key="a\\|b"} | 16 |`,
  ],
  ["a bar in inline code in a cell", "| a |\n| --- |\n| `a\\|b` |"],
])("%s reads back as the same tree", async (_, source) => {
  const options = { autoUnwrap: false, headingIds: false };
  const { nodes } = await parseMarkdown(source, options);
  const written = stringify(nodes);
  const again = await parseMarkdown(written, options);

  expect(again.nodes).toEqual(nodes);
});

test("raw HTML text and attributes are written escaped", async () => {
  const written = stringify([["div", { $: { html: 1, block: 1 }, title: 'a"b' }, "<script>"]]);

  expect(written).toBe('<div title="a&quot;b">&lt;script&gt;</div>');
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

test("a bar in inline code in a cell is escaped", () => {
  const written = stringify([
    [
      "table",
      {},
      ["thead", {}, ["tr", {}, ["th", {}, "a"]]],
      ["tbody", {}, ["tr", {}, ["td", {}, ["code", {}, "a|b"]]]],
    ],
  ]);

  expect(written).toContain("`a\\|b`");
});

test("code fences handle many separate backtick runs", () => {
  const value = "`x".repeat(200_000) + "```";
  expect(stringify([["pre", {}, ["code", {}, value]]])).toBe(["````", value, "````"].join("\n"));
});
