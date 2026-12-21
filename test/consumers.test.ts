import { createMarkdownParser } from "comark";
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

const messages = (result: { issues: m.Issue[] }): string[] => result.issues.map((i) => i.message);

const percent = m.pipe(m.number(), m.minValue(0), m.maxValue(100));
const size = m.pipe(
  m.number(),
  m.check((v) => v > 0, "Write a width or a height above 0."),
  m.maxValue(100),
);
const color = m.optional(
  m.pipe(
    m.string(),
    m.regex(
      /^(?:red|amber|green|blue|violet|gray|#(?:[\da-f]{3}|[\da-f]{6}))$/i,
      "Write a colour name or hex.",
    ),
  ),
);
const Annotation = m.pipe(
  m.block("annotation", {
    props: {
      x: percent,
      y: percent,
      w: size,
      h: size,
      mark: m.optional(
        m.picklist([
          "none",
          "box",
          "circle",
          "underline",
          "line",
          "highlight",
          "bracket",
          "cross",
          "check",
        ]),
        "box",
      ),
      color,
      side: m.optional(m.picklist(["left", "right", "top", "bottom"])),
    },
    fragments: { note: m.pipe(m.richText(), m.minLength(1)) },
  }),
  m.check(
    (b) => b.x + b.w <= 100.5 && b.y + b.h <= 100.5,
    "The box runs past the image edge. Keep x + w and y + h within 100.",
  ),
  m.check(
    (b) => b.mark !== "none" || b.side !== undefined,
    'mark="none" draws nothing. Add a side, as in side="top", or write a mark such as box.',
    { path: ["mark"] },
  ),
);
const Screenshot = m.block("screenshot", {
  props: {
    src: m.pipe(m.string(), m.url()),
    alt: m.string(),
    href: m.optional(m.string()),
    viewport: m.optional(
      m.pipe(
        m.string(),
        m.regex(/^\d+\s*[x×]\s*\d+$/i, "Write the capture size in pixels, as in 1440x900."),
      ),
    ),
  },
  fragments: { annotations: m.array(Annotation), caption: m.richText() },
});
const Compare = m.pipe(
  m.block("compare", {
    props: { mode: m.optional(m.picklist(["columns", "slider"]), "columns") },
    fragments: { shots: m.pipe(m.array(Screenshot), m.minLength(2), m.maxLength(2)) },
  }),
  m.check(
    ({ shots: [before, after] }) => [
      ...(before?.src === after?.src ? [{ path: ["shots", 1, "src"] }] : []),
      ...(before?.viewport?.replaceAll(" ", "") === after?.viewport?.replaceAll(" ", "")
        ? []
        : [
            {
              id: "compare-viewport-mismatch",
              path: ["shots", 1, "viewport"],
              fix: `The first was captured at ${before?.viewport ?? "no size"} and the second at ${after?.viewport ?? "no size"}. Capture both at the same size.`,
            },
          ]),
    ],
    "Both screenshots show the same image, so there is no change to see. Point the second one at the new capture.",
    { id: "compare-same-image" },
  ),
);

const compare = [
  "::compare",
  ':::screenshot{src="/before.png" alt="Filter toolbar wrapping" viewport="640x250"}',
  '::::annotation{x=4.5 y=28.7 w=90.9 h=44.4 color="red"}\nToolbar wraps.\n::::',
  '::::annotation{x=22.4 y=50.4 w=13.3 h=20.6 mark="none" side="top"}\n**Apply** sits lower.\n::::',
  ":::",
  ':::screenshot{#after src="/after.png" alt="Filter toolbar on one row" viewport="640x250"}',
  '::::annotation{x=82.5 y=33.1 w=10.9 h=16 mark="check" color="green"}\n**Apply** lines up.\n::::',
  "\nThe toolbar after the fix.\n:::\n::",
].join("\n");

test("annotate: reads compare, checks pair beside nested issues, keeps sound mark keys, and reads Comark notes", async () => {
  const ok = await parse(Compare, compare);
  expect(ok.issues).toEqual([]);
  expect(ok.success && ok.output.shots.map((s) => s.annotations.length)).toEqual([2, 1]);
  expect(ok.output.shots?.[1]?.caption).toEqual([paragraph("The toolbar after the fix.")]);

  const wrong = (from: string, to: string) => parse(Compare, compare.replace(from, to));
  expect(messages(await wrong("w=90.9", "w=99"))).toEqual([
    "compare, screenshot 1, annotation 1: The box runs past the image edge. Keep x + w and y + h within 100.",
  ]);
  expect(messages(await wrong(' side="top"', ""))).toEqual([
    'compare, screenshot 1, annotation 2, mark: mark="none" draws nothing. Add a side, as in side="top", or write a mark such as box.',
  ]);

  const far = await wrong("x=4.5", "x=104.5");
  expect(far.issues[0]?.code).toBe("too-large");
  const [mark] = far.output.shots?.[0]?.annotations ?? [];
  expect(mark).toMatchObject({ y: 28.7, w: 90.9, color: "red" });
  expect(mark?.x).toBeUndefined();
  expect(far.output.shots?.[0]?.annotations).toHaveLength(2);

  // Compares both screenshots in one pass beside an issue inside screenshot 2.
  const pairIssues = await parse(
    Compare,
    compare
      .replace('src="/after.png"', 'src="/before.png"')
      .replace("x=82.5", "x=182.5")
      .replace('one row" viewport="640x250"', 'one row" viewport="1280x500"'),
  );
  expect(pairIssues.issues.map(({ code, rule, path }) => [code, rule, path])).toEqual([
    ["too-large", undefined, ["shots", 1, "annotations", 0, "x"]],
    ["check", "compare-same-image", ["shots", 1, "src"]],
    ["check", "compare-viewport-mismatch", ["shots", 1, "viewport"]],
  ]);

  const [node] = (
    await createMarkdownParser()(
      '::screenshot{src="/after.png" alt="A"}\n:::annotation{x=82.5 y=33.1 w=10.9 h=16 mark="check"}\n**Apply** lines up.\n:::\n::',
    )
  ).nodes;
  const fromNode = m.safeParse(Screenshot, adapter.from(node as m.Element));
  expect(fromNode.issues).toEqual([]);
  expect(fromNode.output.annotations?.[0]?.note).toEqual([["strong", {}, "Apply"], " lines up."]);

  const linked = await parse(
    Screenshot,
    `::screenshot{src="/after.png" alt="A" href="https://safe.example" :href='"javascript:alert(1)"'}\n::`,
  );
  expect(linked.output.href).toBe("https://safe.example");
  expect(linked.issues.map(({ code, path, received }) => [code, path, received])).toEqual([
    ["prop-unsafe", ["href"], "javascript:alert(1)"],
  ]);
});
