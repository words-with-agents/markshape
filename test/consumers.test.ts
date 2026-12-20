// Representative consumer schemas (`diff`, `chart`, `pin`) exercising block checks, variants, and ports.
import { expect, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { paragraph, strong } from "./fixtures/trail-card.ts";

const adapter = comark();
const parse = async <S extends m.BlockSchema>(schema: S, ...lines: string[]) => {
  const [block] = await adapter.read(lines.join("\n"));
  return m.safeParse(schema, block ?? { name: schema.name, props: {}, children: [] });
};

const Diff = m.pipe(
  m.block("diff", {
    props: {
      file: m.optional(m.string()),
      line: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1))),
      label: m.optional(m.string()),
    },
    fragments: { before: m.code(), after: m.code() },
  }),
  m.check(
    (d) => d.before.lang !== "diff" && d.after.lang !== "diff",
    "Write before and after blocks.",
    {
      id: "unified-diff",
    },
  ),
  m.check(
    (d) => (d.file ?? d.before.filename ?? d.after.filename) !== undefined,
    "Name the file.",
    {
      id: "missing-file",
      path: ["file"],
    },
  ),
  m.check(({ before, after }) => before.lang === after.lang, "Match languages.", {
    id: "language-mismatch",
    path: ["after"],
  }),
  m.check(({ before, after }) => before.value !== after.value, "No change.", { id: "no-change" }),
);

test("diff: reads both code blocks, maps rule ids, and exposes nodesOf and unexpected node tags", async () => {
  const ok = await parse(
    Diff,
    '::diff{line=212 label="Suggested"}',
    "```ts [src/a.ts]",
    "a();",
    "```",
    "```ts",
    "b();",
    "```",
    "::",
  );
  expect(ok.success).toBe(true);
  expect(ok.output).toMatchObject({ line: 212, before: { filename: "src/a.ts" } });
  expect(m.nodesOf(ok.output, "before").map((n) => (typeof n === "string" ? n : n[0]))).toEqual([
    "pre",
  ]);

  const bad = await parse(Diff, "::diff{line=0}", "```diff", "-a();", "```", "- extra", "::");
  expect(bad.issues.map(({ code, rule, node }) => [code, rule, node?.tag])).toEqual([
    ["too-small", undefined, undefined],
    ["fragment-missing", undefined, undefined],
    ["content-unexpected", undefined, "ul"],
    ["check", "unified-diff", undefined],
  ]);
});

const Mark = m.block("annotation", {
  props: { at: m.string(), mark: m.optional(m.picklist(["box", "circle"]), "box") },
  fragments: { note: m.pipe(m.richText(), m.minLength(1)) },
});
const Chart = m.block(
  "chart",
  m.variant("spec", [
    m.pipe(
      {
        props: { title: m.optional(m.string()) },
        fragments: { data: m.table({}, { rest: m.text() }), spec: m.code({ lang: "vega-lite" }) },
      },
      m.check(({ spec }) => spec.value.trim().startsWith("{"), "Write JSON.", {
        id: "invalid-spec-json",
        path: ["spec"],
      }),
    ),
    m.pipe(
      {
        props: {
          title: m.optional(m.string()),
          log: m.optional(m.flag(m.picklist(["x", "y", "both"]))),
          labels: m.optional(m.boolean()),
        },
        fragments: { data: m.table({}, { rest: m.text() }), marks: m.array(Mark) },
      },
      m.check(({ data, marks }) => {
        const x = data.headers[0] ?? "";
        return marks.flatMap((mark, i) =>
          data.rows.some((r) => r.rest[x] === mark.at)
            ? []
            : [{ path: ["marks", i, "at"], received: mark.at }],
        );
      }, "Copy `at` from a row."),
    ),
  ]),
);

test("chart: switches on vega-lite variant and runs multi-issue mark checks", async () => {
  const ok = await parse(
    Chart,
    '::chart{title="Pigeons" labels log="both"}',
    "| day | count |",
    "| --- | --: |",
    "| Fri | 12 |",
    "",
    ':::annotation{at="Fri" mark="circle"}',
    "Bakery **closes**.",
    ":::",
    "::",
  );
  expect(ok.success).toBe(true);
  expect(ok.output).toMatchObject({
    labels: true,
    log: "both",
    marks: [{ at: "Fri", mark: "circle", note: [paragraph("Bakery ", strong("closes"), ".")] }],
  });

  const vega = await parse(
    Chart,
    "::chart",
    "| a | b |",
    "| - | - |",
    "| 1 | 2 |",
    "```vega-lite",
    "not-json",
    "```",
    "::",
  );
  expect(vega.issues.map(({ code, rule }) => [code, rule])).toEqual([
    ["check", "invalid-spec-json"],
  ]);
});

test("ports: bound prop, signed raw number check, closed richText, and unsafe href", async () => {
  const Pin = m.block("pin", {
    props: {
      author: m.bound(m.string()),
      x: m.pipe(
        m.number(),
        m.check((_, { raw }) => raw === undefined || !raw.startsWith("+"), "No leading +."),
      ),
      href: m.optional(m.string()),
    },
    fragments: { body: m.richText({ blocks: [] }) },
  });
  const [bad] = await adapter.read(
    '::pin{author="Ada" x="+5" href="javascript:alert(1)"}\n:::note\nHi\n:::\n::',
  );
  expect(m.safeParse(Pin, bad!).issues.map((i) => i.code)).toEqual([
    "prop-literal",
    "check",
    "prop-unsafe",
    "block-unknown",
  ]);
});
