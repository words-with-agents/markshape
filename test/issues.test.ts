import { expect, test } from "vite-plus/test";
import * as v from "valibot";
import * as m from "../src/index.ts";
import {
  TrailCard,
  block,
  heading,
  list,
  marmotRidge,
  strong,
  text,
} from "./fixtures/trail-card.ts";

test("formats structured issues with label, path, file, line, rule, node, and typo hints", () => {
  const card = block(
    "trail-card",
    { href: "javascript:alert(1)", variant: "outlin", colour: "red" },
    heading("Marmot Ridge"),
    list([text("Distance: "), strong("8"), text(" km")], "Climb 320 m"),
  );
  const { issues, output } = m.safeParse(TrailCard, { ...card, file: "a.md", line: 1 });
  expect(issues.map(({ code, path, fix }) => [code, path, fix])).toEqual([
    ["url", ["href"], "Write an http, https or mailto URL, or a path."],
    ["prop-invalid", ["variant"], 'Did you mean "outline"?'],
    ["prop-unknown", ["colour"], "Remove it, or use one of href, variant."],
    ["entry-separator", ["stats", 1], 'Write it as "Climb: 320 m".'],
  ]);
  expect(output.stats).toHaveLength(1);
  expect(issues[0]).toMatchObject({ file: "a.md", line: 1, label: "Marmot Ridge" });

  const Callout = m.block("callout", {
    props: {
      title: m.string(),
      slug: m.pipe(
        m.string(),
        m.regex(/^[a-z]+$/, (s) => `Use "${s.toLowerCase()}".`, { id: "slug" }),
      ),
    },
    fragments: { intro: m.paragraph() },
  });
  const res = m.safeParse(
    Callout,
    block("callout", { title: "Fog", slug: "HI" }, heading("Extra")),
  );
  expect(res.issues).toMatchObject([
    { code: "regex", rule: "slug", fix: 'Use "hi".', label: "Extra" },
    { code: "fragment-missing", fix: "Add a paragraph." },
    { code: "content-unexpected", node: { type: "heading", tag: "h2" } },
  ]);
});

test.each([
  ["a letter left out", "arrw-left", ["arrow-right", "arrow-left"], "arrow-left"],
  ["a letter too many", "aarrow", ["arrow"], "arrow"],
  ["two letters swapped", "arorw", ["arrow"], "arrow"],
  ["an edit at each end", "xarro", ["arrow"], "arrow"],
  ["three edits", "xarrowxx", ["arrow"], undefined],
  ["another case", "ARROW", ["arrows", "Arrow"], "Arrow"],
  ["half the letters", "ab", ["ac"], undefined],
  ["a tie, first option wins", "cart", ["card", "cast"], "card"],
  ["a closer option after a near one", "charts", ["charred", "chart"], "chart"],
  ["half of an emoji", "go\u{1F600}", ["go\u{1F601}"], "go\u{1F601}"],
  ["a long value", "word ".repeat(2000), ["word", `${"word ".repeat(1999)}text`], undefined],
  ["a typo in a long value", `${"a".repeat(5000)}b`, ["a".repeat(5000)], "a".repeat(5000)],
])("suggests the nearest option: %s", (_, written, options, near) => {
  const Card = m.block("card", { props: { icon: m.picklist(options) } });
  const { issues } = m.safeParse(Card, block("card", { icon: written }));
  const listed = options.map((option) => `"${option}"`).join(" or ");
  expect(issues.map((issue) => issue.fix)).toEqual([
    near === undefined ? `Write ${listed}.` : `Did you mean "${near}"?`,
  ]);
});

test.each([
  undefined,
  null,
  "::trail-card",
  { name: "x", props: [], children: "bad" },
  { name: "x", props: { href: 3 }, children: [null, ["h2", "y"]] },
])("never throws on malformed input %j", (input) => {
  const result = m.safeParse(TrailCard, input as unknown as m.Block);
  expect(result.success).toBe(false);
  expect(result.issues.length).toBeGreaterThan(0);
});

test("never throws on revoked proxies or throwing getters", () => {
  const { proxy, revoke } = Proxy.revocable<Record<string, unknown>>({}, {});
  revoke();
  const Card = m.block("card", { props: { ink: m.string(), any: v.string() } });
  const props: Record<string, unknown> = { ink: proxy, any: proxy };
  Object.defineProperty(props, "extra", { enumerable: true, get: () => proxy.x });
  const res = m.safeParse(Card, { ...marmotRidge(), name: "card", props, children: [] });
  expect(res.issues.map((i) => i.code)).toEqual(["prop-invalid", "prop-invalid", "prop-unknown"]);
});
