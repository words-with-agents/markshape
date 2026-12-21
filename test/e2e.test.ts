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

const first = (blocks: m.Block[]): m.Block => blocks[0] ?? { name: "", props: {}, children: [] };
const ok = (output: unknown) => ({ success: true, output, issues: [], pending: [] });

function unlined(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, inner: unknown) => {
      if (key !== "$" || typeof inner !== "object" || inner === null) return inner;
      const { start: _, ...notes } = inner as Record<string, unknown>;
      return Object.keys(notes).length > 0 ? notes : undefined;
    }),
  );
}

async function roundTrip<S extends m.BlockSchema>(
  schema: S,
  fenceSrc: string,
  fileSrc: string,
  expected: m.InferInput<S>,
) {
  const plain = markdown({ name: schema.name });
  expect(m.safeParse(schema, first(await comark().read(fenceSrc)))).toEqual(ok(expected));
  expect(unlined(m.safeParse(schema, first(plain.read(fileSrc))))).toEqual(ok(expected));
  const writtenFence = m.write(schema, expected);
  expect(m.safeParse(schema, first(await comark().read(writtenFence)))).toEqual(ok(expected));
  const writtenFile = m.write(schema, expected, { adapter: plain });
  expect(unlined(m.safeParse(schema, first(plain.read(writtenFile))))).toEqual(ok(expected));
  return { writtenFence, writtenFile };
}

test("list of a block schema: items, task boxes, issues with lines, and prop rejection", async () => {
  const Step = m.block("step", {
    fragments: {
      text: m.paragraph(m.text()),
      code: m.optional(m.code({ lang: "ts" })),
      notes: m.optional(m.list(m.text())),
    },
  });
  const Guide = m.block("guide", { fragments: { steps: m.list(Step, { ordered: true }) } });
  const guideSrc =
    "1. Create the config file.\n\n   ```ts\n   export default {};\n   ```\n\n2. Pass its path to the plugin.\n   - In dev\n   - In build";
  await roundTrip(Guide, `::guide\n${guideSrc}\n::`, guideSrc, {
    steps: [
      { text: "Create the config file.", code: { lang: "ts", value: "export default {};" } },
      { text: "Pass its path to the plugin.", notes: ["In dev", "In build"] },
    ],
  });

  const Task = m.block("task", {
    props: { checked: m.boolean() },
    fragments: { text: m.paragraph(m.text()) },
  });
  const Checklist = m.block("checklist", { fragments: { tasks: m.list(Task) } });
  const taskSrc = "- [x] Tag the release\n- [ ] Publish the package";
  await roundTrip(Checklist, `::checklist\n${taskSrc}\n::`, taskSrc, {
    tasks: [
      { checked: true, text: "Tag the release" },
      { checked: false, text: "Publish the package" },
    ],
  });

  const badSrc =
    "1. Create the config file.\n\n   ```sh\n   touch config.ts\n   ```\n\n2. > Pass its path.\n3. Run the build.";
  const readBad = m.safeParse(Guide, first(markdown({ name: "guide" }).read(badSrc)));
  expect(readBad.issues.map(({ code, path, line }) => [code, path, line])).toEqual([
    ["content-unexpected", ["steps", 0], 3],
    ["fragment-missing", ["steps", 1, "text"], 7],
    ["content-unexpected", ["steps", 1], 7],
  ]);
  expect(readBad.output.steps).toEqual([
    { text: "Create the config file." },
    {},
    { text: "Run the build." },
  ]);
  expect(
    m.safeParse(Checklist, first(markdown({ name: "checklist" }).read("- Tag the release"))).issues,
  ).toMatchObject([{ code: "prop-missing", path: ["tasks", 0, "checked"] }]);
  expect(() => m.list(m.block("named", { props: { title: m.string() }, fragments: {} }))).toThrow(
    TypeError,
  );
});
