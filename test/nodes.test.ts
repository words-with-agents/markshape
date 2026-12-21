import { describe, expect, test } from "vite-plus/test";
import {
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
} from "../src/nodes.ts";
import { typeOf } from "../src/comark.ts";
import type { Block, Element, Node } from "../src/types.ts";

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
    [["pre", {}], "code"],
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

test("drops undefined entries even before another repair", () => {
  expect(soundNodes(["a", undefined, null, "b"])).toEqual(["a", "b"]);
  expect(soundNodes([["p", {}, undefined]])).toEqual([["p", {}]]);
});

describe("inlineOf and checkedOf", () => {
  test("reads inline content of headings, items, and hand-built items", () => {
    const children: Node[] = ["a ", ["strong", {}, "b"]];
    expect(inlineOf(["h2", {}, ...children])).toEqual(children);
    expect(inlineOf(["p", {}])).toEqual([]);
    expect(inlineOf(["li", {}, ["p", {}, "one"], ["p", {}, "two"], ["ul", {}]])).toEqual(["one"]);
    expect(inlineOf(["li", {}, "one", ["em", {}, "x"]])).toEqual(["one", ["em", {}, "x"]]);
    expect(inlineOf(["li", {}, ["ul", {}]])).toEqual([]);
  });

  test("strips task checkboxes and reads checked state directly in items", () => {
    expect(inlineOf(task(true, " done", ["em", {}, "!"]))).toEqual(["done", ["em", {}, "!"]]);
    expect(inlineOf(task(false, " "))).toEqual([]);
    expect(inlineOf(task(false, ["em", {}, "x"]))).toEqual([["em", {}, "x"]]);
    expect(inlineOf(["li", {}, checkbox(true), " done"])).toEqual(["done"]);
    expect(checkedOf(["li", {}, checkbox(true), " a"])).toBe(true);
    expect(checkedOf(["li", {}, ["p", {}, "a"]])).toBeUndefined();
  });
});

describe("blockChildren and besideText", () => {
  test("wraps inline runs between blocks and skips blank text", () => {
    const list: Element = ["ul", {}];
    const div: Element = ["div", { $: { html: 1, block: 1 } }, "raw"];
    expect(blockChildren(["a", list, "b ", ["a", { href: "/" }, "c"]])).toEqual([
      ["p", {}, "a"],
      list,
      ["p", {}, "b ", ["a", { href: "/" }, "c"]],
    ]);
    expect(blockChildren(["\n", div, " "])).toEqual([div]);
    expect(blockChildren([[null, {}, " x "], div])).toEqual([["p", {}, [null, {}, " x "]], div]);
    expect(blockChildren([])).toEqual([]);
  });

  test("besideText returns blocks after the item's first paragraph", () => {
    const nested: Element = ["ul", {}, ["li", {}, ["p", {}, "c"]]];
    const second: Element = ["p", {}, "two"];
    expect(besideText(["li", {}, ["p", {}, "one"], nested, second])).toEqual([nested, second]);
    expect(besideText(["li", {}, ["p", {}, "one"]])).toEqual([]);
  });
});

describe("tidyInline and plainText", () => {
  test("joins neighbouring strings, trims ends, and drops empty strings", () => {
    expect(tidyInline([" a", "b ", ["em", {}, "c"], " ", "  "])).toEqual(["ab ", ["em", {}, "c"]]);
    expect(tidyInline(["  ", ["em", {}, "x"]])).toEqual([["em", {}, "x"]]);
    expect(tidyInline([])).toEqual([]);
  });

  test("drops marks, comments, checkboxes, and HTML tags; keeps alt text and breaks", () => {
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

  test("returns a sound list unchanged and drops invalid nodes recursively", () => {
    const nodes: Node[] = ["a", ["p", {}, "b", ["em", {}, "c"]], [null, {}, "x"]];
    expect(soundNodes(nodes)).toBe(nodes);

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
    expect(soundNodes("a")).toEqual([]);
    expect(soundNodes(undefined)).toEqual([]);
  });
});

describe("slots and lineOf", () => {
  test("validates slot names and ignores extra attributes", () => {
    const slot = slotNode("footer", [["p", {}, "x"]]);
    expect(slot).toEqual(["template", { name: "footer" }, ["p", {}, "x"]]);
    expect(slotOf(slot)).toBe("footer");
    expect(slotOf(["template", { name: "footer", $: { written: ["name"] } }])).toBe("footer");
    expect(slotOf(["template", { name: "a", id: "b" }])).toBeUndefined();
    expect(slotOf(["template", { name: "a b" }])).toBeUndefined();
    expect(slotOf(["template", {}])).toBeUndefined();
    expect(slotOf(["div", { name: "a" }])).toBeUndefined();
    expect(slotOf("template")).toBeUndefined();
    expect(slotOf(undefined)).toBeUndefined();
  });

  test("lineOf reads $.start and ignores Comark's $.line", () => {
    expect(lineOf(["p", { $: { start: 7, line: 9 } }, "x"])).toBe(7);
    expect(lineOf([null, { $: { start: 2 } }, "x"])).toBe(2);
    expect(lineOf(["p", { $: { line: 9 } }, "x"])).toBeUndefined();
    expect(lineOf("x")).toBeUndefined();
  });
});

describe("componentOf and codeOf", () => {
  test("componentOf prefers registered blocks and parses unregistered attributes", () => {
    const registered: Element = ["card", { ":n": "2" }];
    const block: Block = { name: "card", props: { n: 9 }, children: [] };
    registerBlock(registered, block);
    expect(componentOf(registered)).toBe(block);
    expect(blockOf("text")).toBeUndefined();
    expect(blockOf([null, {}, "x"])).toBeUndefined();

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
    expect(componentOf(["blockquote", { as: "note" }]).props).toEqual({});
  });

  test("codeOf handles bare fences and highlights after title in meta", () => {
    expect(codeOf(["pre", {}, ["code", {}, "x"]])).toEqual({ value: "x" });
    expect(codeOf(["pre", {}])).toEqual({ value: "" });
    expect(codeOf(["pre", { meta: "" }])).toStrictEqual({ value: "" });
    expect(
      codeOf(["pre", { language: "ts", meta: 'title="a.ts" {1,3-4}' }, ["code", {}, "x"]]),
    ).toMatchObject({ filename: "a.ts", highlights: [1, 3, 4], meta: 'title="a.ts" {1,3-4}' });
  });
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
