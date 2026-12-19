import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import { markdown } from "../src/markdown.ts";
import { stringify } from "../src/stringify.ts";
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
// TODO(tuples)
const cell = (value: string, align?: string): Node => ({
  type: "cell",
  ...(align && { attrs: { align } }),
  children: [text(value)],
});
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
  list(
    false,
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
        " ",
        paragraph(text("Map")),
      ],
    ],
    [
      "li",
      { class: "task-list-item" },
      [
        "p",
        {},
        ["input", { class: "task-list-item-checkbox", type: "checkbox", ":disabled": "true" }],
        " ",
        paragraph(text("Water")),
      ],
    ],
  ),
  // TODO(tuples)
  {
    type: "table",
    children: [
      // TODO(tuples)
      { type: "row", children: [cell("Stat", "left"), cell("Value", "right")] },
      // TODO(tuples)
      { type: "row", children: [cell("Climb", "left"), cell("320 m", "right")] },
    ],
  },
  [
    "pre",
    { language: "ts", meta: "[trail.ts]" },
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
  return nodes.flatMap((node) => [node.type, ...types(node.children ?? [])]);
}

async function throughComark(nodes: Node[]): Promise<Node[] | undefined> {
  const [read] = await fences.read(fences.write({ name: "doc", props: {}, children: nodes }));
  return read?.children;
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
  expect(await throughComark(everyType)).toEqual(everyType);
});

test("a nested block is a fence with one more colon than its parent", async () => {
  const tabs = block(
    "tabs",
    {},
    block(
      "tabs-item",
      { label: "Card" },
      block("trail-card", { featured: true, stars: 4 }, paragraph(text("Heron Lake"))),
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
  // TODO(tuples)
  expect(stringify([{ type: "row", children: [cell("Stat"), cell("Value")] }])).toBe(
    "| Stat | Value |\n| --- | --- |",
  );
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
      // TODO(tuples)
      {
        type: "table",
        children: [
          // TODO(tuples)
          { type: "row", children: [cell(value), cell("b")] },
          // TODO(tuples)
          { type: "row", children: [cell("c"), cell(value)] },
        ],
      },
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
  expect(throughMarkdown(nodes)[1]).toEqual(["note", {}, paragraph(text("The default is 3000."))]);
});
