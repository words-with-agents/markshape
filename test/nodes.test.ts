import { describe, expect, test } from "vite-plus/test";
import { typeOf } from "../src/comark.ts";
import type { Node } from "../src/types.ts";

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
