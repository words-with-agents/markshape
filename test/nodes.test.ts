import { describe, expect, test } from "vite-plus/test";
import {
  alertOf,
  besideText,
  blockChildren,
  blockOf,
  checkedOf,
  codeOf,
  componentOf,
  inlineOf,
  lineOf,
  plainText,
  registerBlock,
  rowsOf,
  slotNode,
  slotOf,
  soundNodes,
  taskItem,
  tidyInline,
  typeOf,
} from "../src/nodes.ts";
import type { Block, Element, Node } from "../src/types.ts";

// Comark's tuples as `comark-shapes.md` measured them.
const checkbox = (checked: boolean): Element => [
  "input",
  {
    class: "task-list-item-checkbox",
    type: "checkbox",
    ":disabled": "true",
    ...(checked && { ":checked": "true" }),
  },
];
const task = (checked: boolean, ...text: Node[]): Element => [
  "li",
  { class: "task-list-item" },
  ["p", {}, checkbox(checked), ...text],
];
const pre: Element = [
  "pre",
  { language: "ts", filename: "file.ts", highlights: [1, 2, 4], meta: "meta" },
  ["code", { class: "language-ts" }, "const a = 1"],
];

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

describe("typeOf", () => {
  test.each<[Node, string]>([
    ["text", "text"],
    [[null, {}, " x "], "html"],
    [["div", { $: { html: 1, block: 1 } }, "raw"], "html"],
    [[null, { $: { html: 1 } }, "<raw>"], "html"],
    [["h2", {}, "T"], "heading"],
    [["p", {}, "T"], "paragraph"],
    [["ul", {}], "list"],
    [["ol", { start: 3 }], "list"],
    [["li", {}], "item"],
    [["table", {}], "table"],
    [["thead", {}], "table"],
    [["tr", {}], "row"],
    [["th", { style: "text-align:left" }], "cell"],
    [["td", {}], "cell"],
    [pre, "code"],
    [["blockquote", {}], "quote"],
    [["hr", {}], "rule"],
    [["strong", {}], "strong"],
    [["em", {}], "emphasis"],
    [["del", {}], "delete"],
    [["code", {}, "x"], "inlineCode"],
    [["br", {}], "break"],
    [["a", { href: "/" }], "link"],
    [["img", { src: "a.png", alt: "" }], "image"],
    [["blockquote", { as: "note" }], "block"],
    [["template", { name: "footer" }], "block"],
    [["card", { title: "T" }], "block"],
    [["badge", {}, "New"], "block"],
  ])("%j is read as %s", (node, type) => {
    expect(typeOf(node)).toBe(type);
  });
});

describe("inlineOf", () => {
  test("a heading, a paragraph and a cell give their children", () => {
    const children: Node[] = ["a ", ["strong", {}, "b"]];
    expect(inlineOf(["h2", {}, ...children])).toEqual(children);
    expect(inlineOf(["p", {}, ...children])).toEqual(children);
    expect(inlineOf(["td", {}, ...children])).toEqual(children);
    expect(inlineOf(["p", {}])).toEqual([]);
  });

  test("an item gives its first paragraph", () => {
    const item: Element = ["li", {}, ["p", {}, "one"], ["p", {}, "two"], ["ul", {}, ["li", {}]]];
    expect(inlineOf(item)).toEqual(["one"]);
  });

  test("an item built by hand may hold the text itself", () => {
    expect(inlineOf(["li", {}, "one", ["em", {}, "x"]])).toEqual(["one", ["em", {}, "x"]]);
    expect(inlineOf(["li", {}, ["ul", {}]])).toEqual([]);
  });

  test("a task drops its checkbox and the space after it", () => {
    expect(inlineOf(task(true, " done", ["em", {}, "!"]))).toEqual(["done", ["em", {}, "!"]]);
    expect(inlineOf(task(false, " "))).toEqual([]);
    expect(inlineOf(task(false, ["em", {}, "x"]))).toEqual([["em", {}, "x"]]);
  });

  test("a checkbox directly in the item is dropped too", () => {
    expect(inlineOf(["li", {}, checkbox(true), " done"])).toEqual(["done"]);
  });
});

describe("checkedOf", () => {
  test("reads the checkbox", () => {
    expect(checkedOf(task(true, " a"))).toBe(true);
    expect(checkedOf(task(false, " a"))).toBe(false);
    expect(checkedOf(["li", {}, checkbox(true), " a"])).toBe(true);
  });

  test("an item with no checkbox gives undefined", () => {
    expect(checkedOf(["li", {}, ["p", {}, "a"]])).toBeUndefined();
  });
});

describe("blockChildren", () => {
  test("a run of inline nodes becomes a paragraph", () => {
    expect(blockChildren(["New", ["strong", {}, "!"]])).toEqual([
      ["p", {}, "New", ["strong", {}, "!"]],
    ]);
  });

  test("each run between blocks becomes its own paragraph", () => {
    const list: Element = ["ul", {}];
    const card: Element = ["card", {}];
    expect(blockChildren(["a", list, "b ", ["a", { href: "/" }, "c"], card, "d"])).toEqual([
      ["p", {}, "a"],
      list,
      ["p", {}, "b ", ["a", { href: "/" }, "c"]],
      card,
      ["p", {}, "d"],
    ]);
  });

  test("blocks stay as they are, and blank text is no paragraph", () => {
    const p: Element = ["p", {}, "a"];
    const out = blockChildren(["\n", p, " "]);
    expect(out).toEqual([p]);
    expect(out[0]).toBe(p);
    expect(blockChildren([])).toEqual([]);
  });

  test("raw HTML is inline unless it is a block", () => {
    const div: Element = ["div", { $: { html: 1, block: 1 } }, "raw"];
    expect(blockChildren([[null, {}, " x "], div])).toEqual([["p", {}, [null, {}, " x "]], div]);
  });
});

describe("besideText", () => {
  test("gives the blocks after the text", () => {
    const nested: Element = ["ul", {}, ["li", {}, ["p", {}, "c"]]];
    const second: Element = ["p", {}, "two"];
    const item: Element = ["li", {}, ["p", {}, "one"], nested, second, pre];
    expect(besideText(item)).toEqual([nested, second, pre]);
    expect(besideText(["li", {}, ["p", {}, "one"]])).toEqual([]);
  });
});

describe("tidyInline", () => {
  test("joins texts, trims both ends and drops the empty ones", () => {
    expect(tidyInline([" a", "b ", ["em", {}, "c"], " ", "  "])).toEqual(["ab ", ["em", {}, "c"]]);
    expect(tidyInline(["  ", ["em", {}, "x"]])).toEqual([["em", {}, "x"]]);
    expect(tidyInline([])).toEqual([]);
  });
});

describe("plainText", () => {
  test("drops marks, reads an image as its alt and a break as a space", () => {
    expect(
      plainText([
        "a ",
        ["strong", {}, "b", ["em", {}, "c"]],
        ["br", {}],
        ["img", { src: "x", alt: "alt" }],
        ["code", {}, "d"],
        ["a", { href: "/" }, "e"],
      ]),
    ).toBe("a bc altde");
  });

  test("drops a comment and the checkbox, and the tags of raw HTML", () => {
    expect(plainText([[null, {}, " x "], "a", checkbox(true), "b"])).toBe("ab");
    expect(plainText([[null, { $: { html: 1 } }, "<b>x</b><br>y<!-- c -->"]])).toBe("x y");
    expect(plainText([["div", { $: { html: 1, block: 1 } }, "raw"]])).toBe("raw");
  });
});

describe("soundNodes", () => {
  test("drops undefined entries even before another repair", () => {
    expect(soundNodes(["a", undefined, null, "b"])).toEqual(["a", "b"]);
    expect(soundNodes([["p", {}, undefined]])).toEqual([["p", {}]]);
  });

  test("a sound list is returned as it is", () => {
    const nodes: Node[] = ["a", ["p", {}, "b", ["em", {}, "c"]], [null, {}, "x"]];
    expect(soundNodes(nodes)).toBe(nodes);
    expect((soundNodes(nodes)[1] as Element)[2]).toBe("b");
  });

  test("what is not a node is dropped, in a child too", () => {
    const keep: Element = ["em", {}, "c"];
    const out = soundNodes([
      1,
      null,
      { type: "text" },
      ["p"],
      ["p", "attrs"],
      [3, {}],
      [null, {}, 5],
      ["p", {}, "a", 7, keep, ["x", []]],
      "z",
    ]);
    expect(out).toEqual([["p", {}, "a", keep], "z"]);
    expect((out[0] as Element)[3]).toBe(keep);
  });

  test("a value that is no list gives none", () => {
    expect(soundNodes("a")).toEqual([]);
    expect(soundNodes(undefined)).toEqual([]);
  });
});

describe("slots", () => {
  test("slotNode builds what slotOf reads", () => {
    const children: Node[] = [["p", {}, "x"]];
    const slot = slotNode("footer", children);
    expect(slot).toEqual(["template", { name: "footer" }, ["p", {}, "x"]]);
    expect(slotOf(slot)).toBe("footer");
    expect(slotOf(["template", { name: "footer", $: { written: ["name"] } }])).toBe("footer");
  });

  test("a template with another attribute or a name `#` cannot write is no slot", () => {
    expect(slotOf(["template", { name: "a", id: "b" }])).toBeUndefined();
    expect(slotOf(["template", { name: "a b" }])).toBeUndefined();
    expect(slotOf(["template", {}])).toBeUndefined();
    expect(slotOf(["div", { name: "a" }])).toBeUndefined();
    expect(slotOf("template")).toBeUndefined();
    expect(slotOf(undefined)).toBeUndefined();
  });
});

describe("lineOf", () => {
  test("reads the start line markshape kept", () => {
    expect(lineOf(["p", { $: { start: 7, line: 9 } }, "x"])).toBe(7);
    expect(lineOf([null, { $: { start: 2 } }, "x"])).toBe(2);
  });

  test("Comark's own $.line is the end line and is not read", () => {
    expect(lineOf(["p", { $: { line: 9 } }, "x"])).toBeUndefined();
    expect(lineOf(["p", {}, "x"])).toBeUndefined();
    expect(lineOf("x")).toBeUndefined();
  });
});

describe("block registry", () => {
  test("finds the block of an element a reader registered", () => {
    const element: Element = ["card", { ":n": "2" }];
    const block: Block = { name: "card", props: { n: 2 }, children: [] };
    registerBlock(element, block);
    expect(blockOf(element)).toBe(block);
    expect(blockOf(["card", { ":n": "2" }])).toBeUndefined();
    expect(blockOf("text")).toBeUndefined();
    expect(blockOf([null, {}, "x"])).toBeUndefined();
  });

  test("works on a frozen element", () => {
    const element = freeze<Element>(["card", {}]);
    const block: Block = { name: "card", props: {}, children: [] };
    registerBlock(element, block);
    expect(blockOf(element)).toBe(block);
  });
});

describe("code", () => {
  test("reads the language, file, highlights and the deep text", () => {
    expect(codeOf(pre)).toEqual({
      lang: "ts",
      filename: "file.ts",
      highlights: [1, 2, 4],
      meta: "[file.ts] {1-2,4} meta",
      value: "const a = 1",
    });
  });

  test("reads the text of a highlighter's spans", () => {
    const spans: Element = [
      "pre",
      { language: "ts" },
      [
        "code",
        {},
        ["span", { class: "line" }, ["span", {}, "const"], ["span", {}, " a\n"]],
        ["span", { class: "line" }, ["span", {}, "b"]],
      ],
    ];
    expect(codeOf(spans)).toEqual({ lang: "ts", value: "const a\nb" });
  });

  test("a bare fence has the text alone", () => {
    expect(codeOf(["pre", {}, ["code", {}, "x"]])).toEqual({ value: "x" });
    expect(codeOf(["pre", {}])).toEqual({ value: "" });
    expect(codeOf(["pre", { meta: "" }])).toEqual({ value: "" });
  });
});

describe("alertOf", () => {
  test("gives the kind of an alert", () => {
    expect(alertOf(["blockquote", { as: "note" }, ["p", {}, "x"]])).toBe("note");
    expect(alertOf(["blockquote", {}])).toBeUndefined();
    expect(alertOf(["div", { as: "note" }])).toBeUndefined();
    expect(alertOf("x")).toBeUndefined();
  });
});

describe("no mutation", () => {
  test("every read leaves a frozen tree as it was", () => {
    const tree = freeze<Node[]>([
      ["h2", {}, "T"],
      ["blockquote", { as: "note" }, ["p", {}, "a"], "loose"],
      [
        "ul",
        { class: "contains-task-list" },
        task(true, " one"),
        ["li", {}, ["p", {}, "two"], pre],
      ],
      ["card", { title: "T", $: { start: 3 } }, "New", ["template", { name: "footer" }, "x"]],
      [null, {}, "c"],
    ]);
    const copy = structuredClone(tree);
    for (const node of tree) {
      typeOf(node);
      lineOf(node);
      alertOf(node);
      slotOf(node);
      checkedOf(node);
      besideText(node);
      inlineOf(node);
      blockOf(node);
    }
    blockChildren(tree);
    tidyInline(tree);
    plainText(tree);
    soundNodes(tree);
    codeOf(pre);
    expect(soundNodes(tree)).toBe(tree);
    expect(tree).toEqual(copy);
  });
});

describe("componentOf", () => {
  test("gives the block a reader registered", () => {
    const element: Element = ["card", { ":n": "2" }];
    const block: Block = { name: "card", props: { n: 9 }, children: [] };
    registerBlock(element, block);

    expect(componentOf(element)).toBe(block);
  });

  test("reads the attributes of an unregistered element as written", () => {
    const element: Element = [
      "card",
      {
        $: { line: 3 },
        title: "Hut",
        ":n": "2",
        ":tags": ["a"],
        ":path": "page.title",
        ":on": true,
      },
    ];

    expect(componentOf(element)).toEqual({
      name: "card",
      props: { title: "Hut", n: 2, tags: ["a"], on: true },
      children: [],
      unbound: { path: "page.title" },
    });
  });

  test("leaves an alert's `as` out of the props", () => {
    expect(componentOf(["blockquote", { as: "note" }]).props).toEqual({});
  });
});

test("code reads the highlighted lines Comark left in the meta behind a title", () => {
  expect(
    codeOf(["pre", { language: "ts", meta: 'title="a.ts" {1,3-4}' }, ["code", {}, "x"]]),
  ).toMatchObject({ filename: "a.ts", highlights: [1, 3, 4], meta: 'title="a.ts" {1,3-4}' });
});

test("parsing reads one section level while rendering follows nested wrappers", () => {
  const row: Element = ["tr", {}, ["td", {}, "A"]];
  const nested: Element = ["tr", {}, ["td", {}, "B"]];
  const table: Element = ["table", {}, ["group", {}, row], ["tbody", {}, ["table", {}, nested]]];
  expect(rowsOf(table, "parse")).toEqual([row]);
  expect(rowsOf(table, "stringify")).toEqual([row, nested]);
});

test("task items preserve source paragraph attributes only when reading Markdown", () => {
  const notes = { $: { start: 2 } };
  const paragraph: Element = ["p", notes, "label"];
  expect(taskItem(true, [paragraph], notes)[2]).toEqual(["p", notes, expect.anything(), " label"]);
  expect(taskItem(true, [paragraph])[2]).toEqual(["p", {}, expect.anything(), " label"]);
});
