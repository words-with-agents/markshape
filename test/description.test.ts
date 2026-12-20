import { readFileSync } from "node:fs";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { comark } from "../src/comark.ts";
import { fromDescription, toDescription, type BlockDescription } from "../src/description.ts";
import * as m from "../src/index.ts";
import { TrailCard, marmotRidge } from "./fixtures/trail-card.ts";

const spec = JSON.parse(
  readFileSync(new URL("../spec/block-description.schema.json", import.meta.url), "utf8"),
) as Record<string, unknown>;
const valid = z.fromJSONSchema(spec as never);
const wire = (schema: m.BlockSchema): BlockDescription =>
  JSON.parse(JSON.stringify(toDescription(schema)));

const Details = m.block("details", { props: { summary: m.string() } });
const Everything = m.block("everything", {
  title: "Everything",
  description: "One of each.",
  props: {
    name: m.pipe(
      m.string(),
      m.meta({ title: "Name" }),
      m.minLength(2),
      m.regex(/^[A-Z]/, "Cap.", { id: "cap" }),
    ),
    count: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1), m.maxValue(9)), 3),
    on: m.optional(m.boolean()),
    kind: m.picklist(["a", "b"]),
    log: m.optional(m.flag(m.picklist(["x", "y"]))),
    author: m.optional(m.bound(m.string())),
    tags: m.optional(m.array(m.string())),
    to: m.optional(m.pipe(m.string(), m.url())),
    note: m.optional(m.richText()),
  },
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    intro: m.paragraph(),
    stats: m.pipe(
      m.list(m.entry({ label: m.text(), value: m.richText() }, { separator: "=" })),
      m.maxLength(4),
    ),
    grid: m.table({ name: m.text() }, { rest: m.text() }),
    snippet: m.optional(m.code({ lang: ["ts", "js"] })),
    cover: m.optional(m.image()),
    more: m.optional(m.quote()),
    items: m.array(Details),
    free: m.pipe(
      m.richText({ blocks: ["details"] }),
      m.maxWords(50),
      m.missing("Write more.", { id: "more" }),
    ),
  },
});

test("descriptions round-trip every atom, validate against the shipped schema, and parse identically", () => {
  for (const schema of [TrailCard, Everything]) {
    const desc = wire(schema);
    expect(desc.markshape).toBe(0);
    expect(desc.partial).toBeUndefined();
    expect(valid.safeParse(desc).success).toBe(true);
    expect(wire(fromDescription(desc))).toEqual(desc);
  }
  expect(m.safeParse(fromDescription(wire(TrailCard)), marmotRidge())).toEqual(
    m.safeParse(TrailCard, marmotRidge()),
  );
  expect(valid.safeParse({ markshape: 1, name: "a" }).success).toBe(false);
});

test("describes variants, checks, Standard Schema props, recursive refs, and missing nested blocks", async () => {
  const Partial = m.pipe(
    m.block("page", {
      props: {
        id: z.string(),
        tags: toStandardJsonSchema(v.optional(v.array(v.string()))),
        since: z.date(),
      },
    }),
    m.check(() => false, "Never.", { id: "never" }),
  );
  const pDesc = wire(Partial);
  expect(pDesc.partial).toBe(true);
  expect(pDesc.pipe).toEqual([{ type: "check", fix: "Never.", id: "never" }]);
  const rebuilt = fromDescription(pDesc);
  expect(
    m.safeParse(rebuilt, { name: "page", props: { id: "a", since: 1 }, children: [] }).success,
  ).toBe(true);
  expect(m.safeParse(rebuilt, { name: "page", props: {}, children: [] }).success).toBe(false);

  const Entry = m.block("entry", {
    fragments: {
      label: m.paragraph(),
      children: m.optional(m.list("entry")),
      more: m.array("entry"),
    },
  });
  const eDesc = wire(Entry);
  expect(wire(fromDescription(eDesc))).toEqual(eDesc);
  const [read] = await comark().read("::entry\nsrc\n\n- a\n::");
  expect(m.safeParse(fromDescription(eDesc), read!).output).toEqual(
    m.safeParse(Entry, read!).output,
  );

  const missing = wire(Everything);
  delete missing.blocks;
  expect(() => fromDescription(missing)).toThrow(/nested block "details"/);
});
