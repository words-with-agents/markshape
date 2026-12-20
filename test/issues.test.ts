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
  card.children[2] = ["ul", { $: { start: 9 } }, ["li", {}, ["p", {}, "Climb 320 m"]]];
  delete card.props.href;
  card.props.colour = "red";

  expect(m.safeParse(TrailCard, card).issues).toMatchObject([
    { code: "prop-unknown", path: ["colour"], file: "trails/marmot-ridge.md", line: 1 },
    { code: "entry-separator", path: ["stats", 0], file: "trails/marmot-ridge.md", line: 9 },
  ]);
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
