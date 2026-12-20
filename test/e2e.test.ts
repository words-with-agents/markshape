// Source to typed output, through a real adapter. The other core tests build nodes by hand; these
// prove that the core reads what the adapters produce.

import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import { TrailCard, marmotRidge } from "./fixtures/trail-card.ts";
import { withoutLines } from "./nodes.ts";

const expected = m.safeParse(TrailCard, marmotRidge());
test.each([comark(), markdown({ name: "trail-card" })])(
  "$name preserves the card and locates a bad stat",
  async (adapter) => {
    if (!expected.success) throw Error("Invalid trail fixture");
    const source = m.write(TrailCard, expected.output, { adapter });
    const read = async (input: string) => {
      const [block] = await adapter.read(input, { file: "card.md" });
      return m.safeParse(TrailCard, block!);
    };
    const result = await read(source);
    expect(result.issues).toEqual([]);
    if (!result.success) throw Error("Invalid round trip");
    const { body, stats } = result.output;
    expect({
      ...result.output,
      body: withoutLines(body),
      stats: stats.map(({ label, value }) => ({ label, value: withoutLines(value) })),
    }).toEqual(expected.output);
    const partial = await read(source.replace("Climb: 320", "Climb 320"));
    expect(partial.output.stats).toHaveLength(1);
    expect(partial.issues).toMatchObject([
      {
        code: "entry-separator",
        path: ["stats", 1],
        file: "card.md",
        fix: 'Write it as "Climb: 320 m".',
      },
    ]);
    if (adapter.name === "markdown")
      expect(partial.issues[0]?.line).toBe(
        source.split("\n").findIndex((line) => line.includes("Climb")) + 1,
      );
  },
);

test("a named slot is independent of order and retains the nodes it claimed", async () => {
  const schema = m.block("hero", {
    slots: ["title", "action"],
    fragments: { title: m.paragraph(m.text()), action: m.link() },
  });
  const read = async (slots: string) => {
    const [hero] = await comark().read("::hero\n" + slots + "\n::");
    return m.safeParse(schema, hero!);
  };
  const result = await read("#action\n[Go](/)\n\n#title\nHello");
  expect(result.output).toEqual({ title: "Hello", action: { text: "Go", href: "/" } });
  expect(m.nodesOf(result.output, "title")).toEqual([["p", {}, "Hello"]]);
  expect(result.success && m.write(schema, result.output)).toContain("#title\nHello");
  const bad = await read("#title\nHello\n\nTwice.\n\n#other\nNo.");
  expect(bad.issues.map((i) => i.path)).toEqual([[], ["title"], ["action"]]);
});

test("a section must name a block fragment", () => {
  expect(() =>
    m.block("steps", { sections: ["steps"], fragments: { steps: undefined as never } }),
  ).toThrow(
    /lists "steps" in sections, which takes the names of fragments that are a block schema/,
  );
});
