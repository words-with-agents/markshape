import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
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
