import { expect, test } from "vite-plus/test";
import { parseMarkdown } from "comark";
import { comark } from "../src/comark.ts";
import { markdown } from "../src/markdown.ts";
import { childrenOf, typeOf } from "../src/nodes.ts";
import { stringify, stringifyPlain } from "../src/stringify.ts";
import type { Node, NodeType } from "../src/types.ts";
import { paragraph, text, withoutLines } from "./nodes.ts";

const file = markdown({ name: "doc" });
const fences = comark();

const strong = (...children: Node[]): Node => ["strong", {}, ...children];
const emphasis = (...children: Node[]): Node => ["em", {}, ...children];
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
const block = (name: string, props: Record<string, unknown>, ...children: Node[]): Node => [
  name,
  { ...props },
  ...children,
];

// One document that holds every node type, with the Markdown `stringify` gives for it.
const everyType: Node[] = [
  ["h2", {}, text("Marmot Ridge")],
  paragraph(
    text("Download "),
    ["a", { href: "/maps/marmot.pdf", title: "The map" }, text("the "), strong(text("map"))],
    text(", "),
    emphasis(text("then")),
    text(" "),
    ["del", {}, text("run")],
    text(" walk to "),
    ["code", {}, "N 46.5"],
    text("."),
    ["br", {}],
    ["img", { src: "/ridge.png", alt: "The ridge" }],
  ),
  list(
    false,
    item(paragraph(text("Distance: "), strong(text("8")), text(" km"))),
    item(paragraph(text("Climb: 320 m"))),
  ),
  list(
    true,
    item(paragraph(text("Start"))),
    item(paragraph(text("Summit")), list(false, item(paragraph(text("Rest"))))),
  ),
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
    [
      "li",
      { class: "task-list-item" },
      [
        "p",
        {},
        ["input", { class: "task-list-item-checkbox", type: "checkbox", ":disabled": "true" }],
        " Water",
      ],
    ],
  ],
  [
    "table",
    {},
    ["thead", {}, row(cell("Stat", "left", "th"), cell("Value", "right", "th"))],
    ["tbody", {}, row(cell("Climb", "left"), cell("320 m", "right"))],
  ],
  [
    "pre",
    { language: "ts", filename: "trail.ts" },
    ["code", { class: "language-ts" }, "const km = 8;\n\nexport default km;"],
  ],
  ["blockquote", {}, paragraph(text("Stay on the path.")), paragraph(text("Always."))],
  ["hr", {}],
  [null, { $: { html: 1 } }, '<div class="note">Raw</div>'],
];

const everyTypeMarkdown = `## Marmot Ridge

Download [the **map**](/maps/marmot.pdf "The map"), *then* ~~run~~ walk to \`N 46.5\`.\\
![The ridge](/ridge.png)

- Distance: **8** km
- Climb: 320 m

1. Start
2. Summit
   - Rest

- [x] Map
- [ ] Water

| Stat | Value |
| :-- | --: |
| Climb | 320 m |

\`\`\`ts [trail.ts]
const km = 8;

export default km;
\`\`\`

> Stay on the path.
>
> Always.

***

<div class="note">Raw</div>`;

function types(nodes: readonly Node[]): NodeType[] {
  return nodes.flatMap((node) => [typeOf(node), ...types(childrenOf(node))]);
}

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

test("writes every node type", () => {
  const all: NodeType[] = [
    "heading", "paragraph", "list", "item", "table", "row", "cell", "code", "quote", "rule", "html", "block",
    "text", "strong", "emphasis", "delete", "inlineCode", "link", "image", "break",
  ]; // prettier-ignore
  const nested = block("trail-card", {}, ...everyType);

  expect(new Set(types([nested]))).toEqual(new Set(all));
  expect(stringify(everyType)).toBe(everyTypeMarkdown);
});

test("what it writes reads back as the same nodes, as plain Markdown and inside a fence", async () => {
  expect(throughMarkdown(everyType)).toEqual(everyType);
  // Comark reads a raw block as an element, where the plain reader keeps its source.
  const raw: Node = ["div", { class: "note", $: { html: 1, block: 1 } }, "Raw"];
  expect(await throughComark(everyType)).toEqual([...everyType.slice(0, -1), raw]);
  expect(stringify([raw])).toBe('<div class="note">Raw</div>');
});

test("a nested block is a fence with one more colon than its parent", async () => {
  const tabs = block(
    "tabs",
    {},
    block(
      "tabs-item",
      { label: "Card" },
      block("trail-card", { ":featured": "true", ":stars": "4" }, paragraph(text("Heron Lake"))),
    ),
    block("tabs-item", { label: "Empty" }),
  );

  expect(stringify([tabs])).toBe(
    [
      "::tabs",
      ':::tabs-item{label="Card"}',
      '::::trail-card{featured :stars="4"}',
      "Heron Lake",
      "::::",
      ":::",
      "",
      ':::tabs-item{label="Empty"}',
      ":::",
      "::",
    ].join("\n"),
  );
  expect(await throughComark([tabs])).toEqual([tabs]);
});

test("a block inside a sentence is an inline component", async () => {
  const nodes = [
    paragraph(
      text("Now "),
      block("badge", { color: "green" }, text("open")),
      text(" and "),
      block("dot", {}),
      text("."),
    ),
  ];

  expect(stringify(nodes)).toBe('Now :badge[open]{color="green"} and :dot.');
  expect(await throughComark(nodes)).toEqual(nodes);
});

test("inline nodes side by side are one paragraph", () => {
  expect(stringify([text("Distance: "), strong(text("8")), text(" km")])).toBe(
    "Distance: **8** km",
  );
  expect(
    stringify([
      text("Press "),
      [null, { $: { html: 1 } }, "<kbd>"],
      text("M"),
      [null, { $: { html: 1 } }, "</kbd>"],
    ]),
  ).toBe("Press <kbd>M</kbd>");
  expect(stringify([])).toBe("");
});

test("an item, a row or a cell on its own is written as its list, table or text", () => {
  expect(stringify([item(paragraph(text("Climb: 320 m")))])).toBe("- Climb: 320 m");
  expect(stringify([row(cell("Stat"), cell("Value"))])).toBe("| Stat | Value |\n| --- | --- |");
  expect(stringify([cell("320 m")])).toBe("320 m");
});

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

test("leaves ordinary prose as it is", () => {
  const prose = "Label: value, snake_case, 10:30, 50% (approx.), it's 3 - 2 = 1! #1 a.b@";

  expect(stringify([text(prose)])).toBe(prose);
});

const shapes: [name: string, nodes: Node[]][] = [
  [
    "strong around emphasis",
    [paragraph(strong(emphasis(text("x"))), text(" and "), emphasis(strong(text("y"))))],
  ],
  ["code with backticks", [paragraph(["code", {}, "a `` b"], text(" "), ["code", {}, "`tick`"])]],
  [
    "a code block that holds a fence",
    [
      [
        "pre",
        { language: "md" },
        ["code", { class: "language-md" }, "```ts\nconst a = 1;\n```\n\n::trail-card\n::"],
      ],
    ],
  ],
  ["a code block with no language", [["pre", {}, ["code", {}, "plain"]]]],
  [
    "two lists in a row",
    [
      list(false, item(paragraph(text("a")))),
      list(false, item(paragraph(text("b")))),
      list(false, item(paragraph(text("c")))),
    ],
  ],
  [
    "two ordered lists in a row",
    [list(true, item(paragraph(text("a")))), list(true, item(paragraph(text("b"))))],
  ],
  [
    "an item with two paragraphs, code and a quote",
    [
      list(
        true,
        item(paragraph(text("one")), paragraph(text("more")), [
          "pre",
          { language: "sh" },
          ["code", { class: "language-sh" }, "ls\n\n  -a"],
        ]),
        item([
          "blockquote",
          {},
          paragraph(text("quoted")),
          list(false, item(paragraph(text("deep")))),
        ]),
      ),
    ],
  ],
  [
    "a link with a title that has quotes",
    [paragraph(["a", { href: "/a(b)", title: 'the "map"' }, text("map")])],
  ],
  [
    "an image with a title",
    [paragraph(["img", { src: "/a.png", alt: "The ridge at dawn", title: "t" }])],
  ],
  [
    "a table cell with marks",
    [["table", {}, ["thead", {}, ["tr", {}, ["th", {}, strong(text("a")), text(" | b")]]]]],
  ],
  [
    "every heading depth",
    [1, 2, 3, 4, 5, 6].map((depth) => [`h${depth}`, {}, text(`Depth ${depth}`)] as Node),
  ],
  ["a rule first", [["hr", {}], paragraph(text("after"))]],
];

test.each(shapes)("round-trips %s", async (_, nodes) => {
  expect(throughMarkdown(nodes)).toEqual(nodes);
  expect(await throughComark(nodes)).toEqual(nodes);
});

test("spaces at the edge of a mark move outside it, where the mark still reads", () => {
  const nodes = [paragraph(text("a"), strong(text(" b ")), emphasis(text("c ")), text("d"))];

  expect(stringify(nodes)).toBe("a **b** *c* d");
});

test("an image's text is escaped for CommonMark", () => {
  const nodes = [paragraph(["img", { src: "/a.png", alt: "a [b] *c* snake_case" }])];

  expect(stringify(nodes)).toBe("![a \\[b\\] \\*c\\* snake_case](/a.png)");
  expect(throughMarkdown(nodes)).toEqual(nodes);
});

test("code fences handle many separate backtick runs", () => {
  const value = "`x".repeat(200_000) + "```";
  expect(stringify([["pre", {}, ["code", {}, value]]])).toBe(["````", value, "````"].join("\n"));
});

test("inline code gets the shortest run of backticks its value does not hold", () => {
  const nodes = [
    paragraph(text("Run "), ["code", {}, "a ` b `` c"], text(" or "), ["code", {}, "``"]),
  ];

  expect(stringify(nodes)).toBe("Run ```a ` b `` c``` or ` `` `");
  expect(throughMarkdown(nodes)).toEqual(nodes);
});

test("a link target with a space is wrapped in angle brackets", () => {
  const nodes = [paragraph(["a", { href: "/my maps/a.pdf" }, text("map")])];

  expect(stringify(nodes)).toBe("[map](</my maps/a.pdf>)");
  expect(throughMarkdown(nodes)).toEqual(nodes);
});

test("a block with a fence inside a quote and an item reads back", async () => {
  const nodes = [
    block(
      "guide",
      {},
      [
        "blockquote",
        {},
        paragraph(text("q")),
        block("tip", { tone: "calm" }, paragraph(text("hi"))),
      ],
      list(false, item(paragraph(text("item")), block("tip", {}, paragraph(text("yo"))))),
    ),
  ];

  expect(await throughComark(nodes)).toEqual(nodes);
});

test("for Comark it escapes an alert's marker, a footnote and a `{`, which Comark reads as its own syntax", async () => {
  const nodes: Node[] = [
    paragraph(text("Set {{ config }} first.[^1]")),
    ["blockquote", {}, paragraph(text("[!NOTE]\nThe default is 3000."))],
    paragraph(text("[^1]: Or pass a flag.")),
  ];

  expect(stringify(nodes)).toBe(
    [
      "Set \\{\\{ config }} first.\\[^1\\]",
      "",
      "> \\[!NOTE\\]",
      "> The default is 3000.",
      "",
      "\\[^1\\]: Or pass a flag.",
    ].join("\n"),
  );
  expect(await throughComark(nodes)).toEqual(nodes);
  // Plain Markdown reads the same quote as an alert, a block named `note`.
  expect(throughMarkdown(nodes)[1]).toEqual([
    "blockquote",
    { as: "note" },
    paragraph(text("The default is 3000.")),
  ]);
});

test("an alert is a quote with a kind, in Comark and in plain Markdown", () => {
  const alert: Node = ["blockquote", { as: "note" }, paragraph(text("Careful."))];

  expect(stringify([alert])).toBe("> [!NOTE]\n> Careful.");
  expect(stringifyPlain([alert])).toBe("> [!NOTE]\n> Careful.");
  // A block named after a kind is an alert in a plain file and a fence in Comark's.
  expect(stringifyPlain([block("note", {}, paragraph(text("Careful.")))])).toBe(
    "> [!NOTE]\n> Careful.",
  );
  expect(stringify([block("note", {}, paragraph(text("Careful.")))])).toBe("::note\nCareful.\n::");
});

test("a comment, a list's start and a slot", () => {
  expect(stringify([[null, {}, " x "]])).toBe("<!-- x -->");
  expect(stringify([[null, { $: { html: 1 } }, "<!-- y -->"]])).toBe("<!-- y -->");
  expect(
    stringify([["ol", { start: "3" }, item(paragraph(text("a"))), item(paragraph(text("b")))]]),
  ).toBe("3. a\n4. b");
  expect(
    stringify([
      block("card", {}, paragraph(text("body")), [
        "template",
        { name: "footer" },
        paragraph(text("foot")),
      ]),
    ]),
  ).toBe("::card\nbody\n\n#footer\nfoot\n::");
});

// The sample of the plan, less its footnote, which Comark does not parse.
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
