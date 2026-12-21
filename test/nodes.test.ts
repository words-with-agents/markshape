import { expect, test } from "vite-plus/test";
import {
  alertOf,
  besideText,
  blockChildren,
  blockOf,
  checkedOf,
  childrenOf,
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
  withoutNotes,
} from "../src/nodes.ts";
import type { Element, Node } from "../src/types.ts";

test.each<[Node, string]>([
  ["hi", "text"],
  [["h2", {}, "T"], "heading"],
  [["p", {}, "x"], "paragraph"],
  [["ul", {}], "list"],
  [["ol", {}], "list"],
  [["li", {}], "item"],
  [["table", {}], "table"],
  [["tr", {}], "row"],
  [["td", {}], "cell"],
  [["pre", {}, ["code", {}, "x"]], "code"],
  [["blockquote", {}], "quote"],
  [["blockquote", { as: "note" }], "block"],
  [["hr", {}], "rule"],
  [["strong", {}, "a"], "strong"],
  [["em", {}, "a"], "emphasis"],
  [["del", {}, "a"], "delete"],
  [["code", {}, "a"], "inlineCode"],
  [["a", { href: "/" }, "a"], "link"],
  [["img", { src: "/x" }], "image"],
  [["br", {}], "break"],
  [[null, { $: { html: 1 } }, "<b>"], "html"],
  [["div", { $: { html: 1 } }], "html"],
  [["trail-card", {}], "block"],
])("typeOf(%j) is %s", (node, expected) => {
  expect(typeOf(node)).toBe(expected);
});

test("tree utilities read children, lines, slots, alerts, and checkboxes", () => {
  const el: Element = ["p", { $: { start: 4 } }, "a", ["strong", {}, "b"]];
  expect(childrenOf(el)).toEqual(["a", ["strong", {}, "b"]]);
  expect(childrenOf("x")).toEqual([]);
  expect(lineOf(el)).toBe(4);
  expect(lineOf("x")).toBeUndefined();
  expect(withoutNotes(el)).toEqual(["p", {}, "a", ["strong", {}, "b"]]);

  const slot = slotNode("title", [el]);
  expect(slotOf(slot)).toBe("title");
  expect(slotOf(["template", { name: "title", extra: "1" }])).toBeUndefined();
  expect(alertOf(["blockquote", { as: "tip" }])).toBe("tip");
  expect(alertOf(["blockquote", {}])).toBeUndefined();

  const checked: Element = [
    "li",
    {},
    ["p", {}, ["input", { type: "checkbox", ":checked": "true" }], " Done"],
    ["ul", {}],
  ];
  expect(checkedOf(checked)).toBe(true);
  expect(inlineOf(checked)).toEqual(["Done"]);
  expect(besideText(checked)).toEqual([["ul", {}]]);
  expect(blockChildren(["hi", ["strong", {}, "!"], ["hr", {}]])).toEqual([
    ["p", {}, "hi", ["strong", {}, "!"]],
    ["hr", {}],
  ]);
  const raw: Element = ["div", { $: { html: 1, block: 1 } }, "raw"];
  expect(blockChildren(["\n", raw, " "])).toEqual([raw]);
  expect(inlineOf(["li", {}, ["p", {}, "one"], ["p", {}, "two"]])).toEqual(["one"]);
  expect(tidyInline(["  a", "b", "  "])).toEqual(["ab"]);
  expect(
    plainText(["A", ["br", {}], ["img", { alt: "B" }], [null, { $: { html: 1 } }, "<br>C"]]),
  ).toBe("A B C");
});

test("soundNodes, componentOf, blockOf, and codeOf handle valid and malformed nodes", () => {
  const valid: Element = ["p", {}, "ok"];
  expect(soundNodes(["a", undefined, null, "b"])).toEqual(["a", "b"]);
  expect(soundNodes([["p", {}, undefined]])).toEqual([["p", {}]]);
  expect(codeOf(["pre", { meta: "" }])).toEqual({ value: "" });
  expect(soundNodes([valid, null, 7, ["h2", "bad"]])[0]).toBe(valid);

  const comp: Element = ["card", { title: "Hi", ":n": "2", ":ref": "data.x" }, valid];
  expect(componentOf(comp)).toEqual({
    name: "card",
    props: { title: "Hi", n: 2 },
    unbound: { ref: "data.x" },
    children: [valid],
  });
  const registered = { name: "card", props: { title: "Reg" }, children: [] };
  registerBlock(comp, registered);
  expect(blockOf(comp)).toBe(registered);
  expect(componentOf(comp)).toBe(registered);

  expect(
    codeOf([
      "pre",
      { language: "ts", filename: "a.ts", highlights: [1, 2, 4], meta: "x" },
      ["code", {}, "v"],
    ]),
  ).toEqual({
    lang: "ts",
    meta: "[a.ts] {1-2,4} x",
    filename: "a.ts",
    highlights: [1, 2, 4],
    value: "v",
  });
  expect(codeOf(["pre", { meta: 'title="b.ts" {2-3}' }, ["code", {}, "v"]])).toEqual({
    meta: 'title="b.ts" {2-3}',
    filename: "b.ts",
    highlights: [2, 3],
    value: "v",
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
