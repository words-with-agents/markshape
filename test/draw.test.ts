import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import { componentOf } from "../src/nodes.ts";
import { draw } from "../src/draw.ts";
import type { Node } from "../src/types.ts";

const source = `::answer
## Marmot Ridge

:::trail-card{:variant="data.variant"}
A short **loop**.
:::

Pack water`;

function reader() {
  const adapter = comark();
  return async (text: string, data: Record<string, unknown> = { variant: "plain" }) => {
    const [block] = await adapter.read(text, { partial: true, data: { data } });
    return block!.children;
  };
}

test("a finished node keeps its drawing while the text after it streams", async () => {
  const read = reader();
  const before = draw(await read(source));
  const after = draw(await read(`${source} for the day`));
  expect(after.map((drawing, i) => drawing === before[i])).toEqual([true, true, false]);
  expect(after[2]?.drawn).toMatchObject({ tag: "p", children: ["Pack water for the day"] });
});

test("a kept node is drawn again when a binding inside it reads another value", async () => {
  const read = reader();
  const [, before] = draw(await read(source));
  const [, after] = draw(await read(source, { variant: "outline" }));
  expect(before?.drawn).toMatchObject({ props: { variant: "plain" } });
  expect(after?.drawn).toMatchObject({ props: { variant: "outline" } });
});

test("a block with an object as a prop is drawn on every render, because the object can change", async () => {
  const read = reader();
  const of = await read(source, { variant: ["plain"] });
  expect(draw(of)[1]).not.toBe(draw(of)[1]);
});

test("a change to the entries of a top-level node is drawn", () => {
  const node: Node = ["p", {}, "Pack"];
  const of = [node];
  expect(draw(of)[0]).toBe(draw(of)[0]);
  node[2] = "Pack water";
  expect(draw(of)[0]?.drawn).toMatchObject({ children: ["Pack water"] });
  node.push("!");
  expect(draw(of)[0]?.drawn).toMatchObject({ children: ["Pack water", "!"] });
});

test("a node with a reactive proxy inside is read on every render", () => {
  const live: Node = ["strong", {}, "water"];
  const of: Node[] = [["p", {}, "Pack ", live]];
  const isLive = (node: object) => node === live;
  expect(draw(of, isLive)[0]).not.toBe(draw(of, isLive)[0]);
});

test("a tight list item follows its reactive paragraph", () => {
  const paragraph: Node = ["p", {}, "first"];
  const of: Node[] = [["li", {}, paragraph]];
  const live = (value: unknown) => value === paragraph;
  draw(of);
  draw(of, live);
  paragraph[2] = "second";
  expect(draw(of, live)[0]?.drawn).toMatchObject({ children: ["second"] });
});

test("nested raw HTML follows reactive descendants", () => {
  const child: Node = ["b", {}, "first"];
  const of: Node[] = [["p", {}, ["span", { $: { html: true } }, child]]];
  const live = (value: object) => value === child;
  draw(of, live);
  child[2] = "second";
  expect(draw(of, live)[0]?.drawn).toMatchObject({ children: ["<span><b>second</b></span>"] });
});

test("a previous read cannot change the props of a reused drawing", async () => {
  const read = reader();
  const of = await read(source);
  const card = of[1]!;
  if (typeof card === "string" || card[0] === null) throw new Error("Expected a card");
  draw(of);
  const previous = componentOf(card);
  const next = await read(source + " today");
  previous.props.variant = "outline";
  expect(draw(next)[1]?.drawn).toMatchObject({ props: { variant: "plain" } });
});

test("undefined props still have distinct names", () => {
  const attrs: Record<string, unknown> = { first: undefined };
  const of: Node[] = [["trail-card", attrs]];
  draw(of);
  delete attrs.first;
  attrs.second = undefined;
  expect(draw(of)[0]?.drawn).toMatchObject({ props: { second: undefined } });
});

test("a renamed block uses its new component even when its props stay the same", async () => {
  const of = await reader()(source);
  const card = of[1]!;
  if (typeof card === "string" || card[0] === null) throw new Error("Expected a card");
  draw(of);
  componentOf(card).name = "route-card";
  expect(draw(of)[1]?.drawn).toMatchObject({ block: "route-card" });
});

test("a reused paragraph follows changes to a nested link and its text", () => {
  const link: Node = ["a", { href: "/first" }, "first"];
  const of: Node[] = [["p", {}, ["strong", {}, link]]];
  draw(of);
  link[1].href = "javascript:alert(1)";
  expect(draw(of)[0]?.drawn).toMatchObject({
    children: [{ children: [{ attrs: { href: undefined } }] }],
  });
  link[2] = "second";
  expect(draw(of)[0]?.drawn).toMatchObject({
    children: [{ children: [{ children: ["second"] }] }],
  });
});

test("a reused list follows a flattened paragraph and a comment made visible", () => {
  const note: Node = [null, { $: { html: false } }, "<b>"];
  const paragraph: Node = ["p", {}, "first", note];
  const of: Node[] = [["li", {}, paragraph]];
  draw(of);
  paragraph[2] = "second";
  expect(draw(of)[0]?.drawn).toMatchObject({ children: ["second"] });
  note[1].$!.html = true;
  expect(draw(of)[0]?.drawn).toMatchObject({ children: ["second", "<b>"] });
});
