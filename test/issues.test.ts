import { expect, test } from "vite-plus/test";
import * as v from "valibot";
import * as m from "../src/index.ts";
import {
  TrailCard,
  block,
  heading,
  list,
  marmotRidge,
  paragraph,
  strong,
  text,
} from "./fixtures/trail-card.ts";

test("keeps what is valid and names the fix when a stat has no colon", () => {
  const card = block(
    "trail-card",
    {},
    heading("Marmot Ridge"),
    list([text("Distance: "), strong("8"), text(" km")], "Climb 320 m"),
  );
  const result = m.safeParse(TrailCard, card);

  expect(result.success).toBe(false);
  expect(result.issues).toEqual([
    {
      code: "entry-separator",
      message:
        'trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".',
      path: ["stats", 1],
      block: "trail-card",
      label: "Marmot Ridge",
      where: "stats item 2",
      problem: '"Climb 320 m" has no colon.',
      fix: 'Write it as "Climb: 320 m".',
      received: "Climb 320 m",
    },
  ]);
  expect(result.output).toEqual({
    variant: "plain",
    title: "Marmot Ridge",
    stats: [{ label: "Distance", value: [strong("8"), text(" km")] }],
    body: [],
  });
});

test("carries the file and the line when the adapter knows them", () => {
  const card = { ...marmotRidge(), file: "trails/marmot-ridge.md", line: 1 };
  card.children[2] = { ...list("Climb 320 m"), line: 9 };
  delete card.props.href;
  card.props.colour = "red";

  expect(m.safeParse(TrailCard, card).issues).toMatchObject([
    { code: "prop-unknown", path: ["colour"], file: "trails/marmot-ridge.md", line: 1 },
    { code: "entry-separator", path: ["stats", 0], file: "trails/marmot-ridge.md", line: 9 },
  ]);
});

test("reports each kind of problem with one sentence", () => {
  const card = block(
    "trail-card",
    { href: "javascript:alert(1)", variant: "dotted", colour: "red", id: "marmot", class: "wide" },
    paragraph("No heading here."),
  );
  const { issues, output } = m.safeParse(TrailCard, card);

  expect(issues.map((issue) => issue.message)).toEqual([
    'trail-card, href: "javascript:alert(1)" is not a link a page can use. Write an http, https or mailto URL, or a path.',
    'trail-card, variant: "dotted" is not an option. Write "plain" or "outline".',
    "trail-card, colour: the block has no such prop. Remove it, or use one of href, variant.",
    "trail-card, title: the heading is missing. Add a heading.",
    "trail-card, stats: the list is missing. Add a list.",
  ]);
  expect(issues.map((issue) => issue.code)).toEqual([
    "url",
    "prop-invalid",
    "prop-unknown",
    "fragment-missing",
    "fragment-missing",
  ]);
  expect(output).toEqual({ body: [paragraph("No heading here.")] });
});

test("falls back to the title prop to name the block", () => {
  const Callout = m.block("callout", {
    props: { title: m.string(), tone: m.picklist(["note", "tip"]) },
  });
  const { issues } = m.safeParse(
    Callout,
    block("callout", { title: "Before you go", tone: "loud" }),
  );

  expect(issues[0]?.message).toBe(
    'callout "Before you go", tone: "loud" is not an option. Write "note" or "tip".',
  );
});

test("reports content that no fragment takes", () => {
  const Title = m.block("title", { fragments: { title: m.heading() } });
  const { issues } = m.safeParse(
    Title,
    block("title", {}, heading("Marmot Ridge"), paragraph("Bring water.")),
  );

  expect(issues).toEqual([
    {
      code: "content-unexpected",
      message: 'title "Marmot Ridge": the paragraph "Bring water." fits no fragment. Remove it.',
      path: [],
      block: "title",
      label: "Marmot Ridge",
      where: "",
      problem: 'the paragraph "Bring water." fits no fragment.',
      fix: "Remove it.",
      node: { type: "paragraph" },
    },
  ]);
});

test("an issue names the check that raised it, at any depth", () => {
  const Stop = m.pipe(
    m.block("stop", {
      props: {
        code: m.pipe(m.string(), m.pattern(/^[A-Z]{3}$/, "Write three capitals.", { id: "code" })),
        km: m.pipe(
          m.number(),
          m.custom((km) => km > 0, "Write a distance above zero."),
        ),
      },
    }),
    m.custom((stop) => stop.code !== "XXX", "Name a real stop.", { id: "real", path: ["code"] }),
  );
  const Route = m.block("route", { fragments: { stops: m.children(Stop) } });
  const stop = (code: string, km: number): m.Node => ({
    type: "block",
    attrs: { name: "stop", props: { code, km } },
  });
  const { issues } = m.safeParse(
    Route,
    block("route", {}, stop("abc", 0), stop("XXX", 2), list("Loose")),
  );

  expect(issues.map(({ code, rule, path, node }) => ({ code, rule, path, node }))).toEqual([
    { code: "pattern", rule: "code", path: ["stops", 0, "code"] },
    // A check with no id has no rule.
    { code: "custom", path: ["stops", 0, "km"] },
    { code: "custom", rule: "real", path: ["stops", 1, "code"] },
    { code: "content-unexpected", path: [], node: { type: "list" } },
  ]);
  expect(Object.hasOwn(issues[1] ?? {}, "rule")).toBe(false);
});

test.each([
  ["nothing", undefined],
  ["null", null],
  ["a string", "::trail-card"],
  ["no children", { name: "trail-card", props: {} }],
  ["props that are a list", { name: "trail-card", props: [], children: [] }],
  ["children that are text", { name: "trail-card", props: {}, children: "## Marmot Ridge" }],
  [
    "broken nodes",
    {
      name: "trail-card",
      props: { href: 3 },
      children: [
        null,
        7,
        { type: 1 },
        { type: "heading", children: "x", attrs: "y" },
        { type: "list", children: [{ type: "item", children: [{ type: "text", value: 5 }] }] },
      ],
    },
  ],
])("never throws on %s", (_name, input) => {
  // A block can come from another adapter or a half-written stream, so the cast stands in for that.
  const result = m.safeParse(TrailCard, input as m.Block);

  expect(result.success).toBe(false);
  expect(result.issues.length).toBeGreaterThan(0);
  expect(result.issues.every((issue) => issue.block === "trail-card")).toBe(true);
});

test("suggests the name a typo meant, for a prop and for an option", () => {
  const Callout = m.block("callout", {
    props: { title: m.string(), tone: m.optional(m.picklist(["note", "warning"])) },
  });
  const messages = (props: Record<string, unknown>): string[] =>
    m.safeParse(Callout, block("callout", props)).issues.map((issue) => issue.message);

  expect(messages({ title: "Fog", titel: "Fog", tone: "warnin" })).toEqual([
    'callout "Fog", titel: the block has no such prop. Did you mean `title`?',
    'callout "Fog", tone: "warnin" is not an option. Did you mean "warning"?',
  ]);
  // Nothing close enough: the fix lists what there is.
  expect(messages({ title: "Fog", colour: "red", tone: "loud" })).toEqual([
    'callout "Fog", colour: the block has no such prop. Remove it, or use one of title, tone.',
    'callout "Fog", tone: "loud" is not an option. Write "note" or "warning".',
  ]);
  expect(
    m
      .safeParse(m.block("rule", {}), block("rule", { size: 2 }))
      .issues.map((issue) => issue.message),
  ).toEqual(["rule, size: the block takes no props. Remove it."]);
});

test("builds the fix from the value that failed", () => {
  const slug = (value: string): string => value.toLowerCase().replaceAll(" ", "-");
  const Page = m.block("page", {
    props: {
      slug: m.pipe(
        m.string(),
        m.pattern(/^[a-z-]+$/, (value) => `Write it as "${slug(value)}".`),
      ),
      owner: m.pipe(
        m.string(),
        m.custom(
          (value) => value.startsWith("@"),
          (value) => `Write "@${value}".`,
        ),
      ),
    },
  });
  const { issues } = m.safeParse(Page, block("page", { slug: "Marmot Ridge", owner: "maxi" }));

  expect(issues).toEqual([
    {
      code: "pattern",
      message: 'page, slug: "Marmot Ridge" does not match. Write it as "marmot-ridge".',
      path: ["slug"],
      block: "page",
      where: "slug",
      problem: '"Marmot Ridge" does not match.',
      fix: 'Write it as "marmot-ridge".',
      received: "Marmot Ridge",
    },
    {
      code: "custom",
      message: 'page, owner: Write "@maxi".',
      path: ["owner"],
      block: "page",
      where: "owner",
      problem: "",
      fix: 'Write "@maxi".',
      received: "maxi",
    },
  ]);
});

test("says what a missing fragment is and where it goes", () => {
  const Guide = m.block("guide", {
    fragments: {
      title: m.heading(m.text(), { depth: 2 }),
      intro: m.paragraph(),
      steps: m.list(m.text(), { ordered: true }),
      sample: m.code({ lang: "ts" }),
      prices: m.table({ hut: m.text(), price: m.number() }),
      map: m.image(),
    },
  });
  const messages = (...children: m.Node[]): string[] =>
    m.safeParse(Guide, block("guide", {}, ...children)).issues.map((issue) => issue.message);

  expect(messages(paragraph("Start early."))).toEqual([
    "guide, title: the heading is missing. Add a level 2 heading before the paragraph.",
    "guide, steps: the list is missing. Add a numbered list after the paragraph.",
    "guide, sample: the code block is missing. Add a ```ts code block after the paragraph.",
    "guide, prices: the table is missing. Add a table with the columns hut, price after the paragraph.",
    "guide, map: the image is missing. Add an image after the paragraph.",
  ]);
  expect(
    messages(heading("Marmot Ridge"), { type: "code", attrs: { lang: "ts" }, value: "" }),
  ).toEqual([
    'guide "Marmot Ridge", intro: the paragraph is missing. Add a paragraph after the heading.',
    'guide "Marmot Ridge", steps: the list is missing. Add a numbered list after the heading.',
    'guide "Marmot Ridge", prices: the table is missing. Add a table with the columns hut, price after the code block.',
    'guide "Marmot Ridge", map: the image is missing. Add an image after the code block.',
  ]);
});

test("a bound value that throws when it is read is an issue, and nothing throws", () => {
  const { proxy, revoke } = Proxy.revocable<Record<string, unknown>>({}, {});
  revoke();
  const Card = m.block("card", {
    props: { ink: m.string(), size: m.number(), mode: m.picklist(["a", "b"]), any: v.string() },
  });
  const props = { ink: proxy, size: proxy, mode: proxy, any: proxy };
  Object.defineProperty(props, "extra", { enumerable: true, get: () => proxy.x });

  const result = m.safeParse(Card, { name: "card", props, children: [] });

  expect(result.issues.map((issue) => [issue.code, issue.path[0]])).toEqual([
    ["prop-invalid", "ink"],
    ["prop-invalid", "size"],
    ["prop-invalid", "mode"],
    ["prop-invalid", "any"],
    ["prop-unknown", "extra"],
  ]);
  expect(result.issues[0]?.message).toBe(
    "card, ink: a value that cannot be read is not text. Put it in quotes.",
  );
});
