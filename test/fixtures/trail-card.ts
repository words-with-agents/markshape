// The trail card schema and hand-built node helpers for core tests.
import * as m from "../../src/index.ts";

export const text = (value: string): m.Node => value;
export const strong = (value: string): m.Node => ["strong", {}, value];
export const heading = (value: string, depth = 2): m.Node => [`h${depth}`, {}, value];
export const paragraph = (...children: (m.Node | string)[]): m.Node => ["p", {}, ...children];
export const link = (label: string, href: string): m.Node => ["a", { href }, label];
export const list = (...items: (m.Node[] | string)[]): m.Node => [
  "ul",
  {},
  ...items.map((item): m.Node => ["li", {}, ...(typeof item === "string" ? [item] : item)]),
];
export const block = (
  name: string,
  props: Record<string, unknown>,
  ...children: m.Node[]
): m.Block => ({ name, props, children });

export const TrailCard = m.block("trail-card", {
  description: "Trail name, then one stat per line as Label: value.",
  props: {
    href: m.optional(m.pipe(m.string(), m.url())),
    variant: m.optional(m.picklist(["plain", "outline"]), "plain"),
  },
  fragments: {
    title: m.heading(),
    stats: m.pipe(
      m.list(m.entry({ label: m.text(), value: m.richText() })),
      m.minLength(1),
      m.maxLength(4),
    ),
    body: m.richText(),
  },
  example: {
    href: "/routes/marmot-ridge",
    variant: "outline",
    title: "Marmot Ridge",
    stats: [{ label: "Distance", value: [strong("8"), text(" km")] }],
    body: [],
  },
});

export const marmotRidge = (): m.Block =>
  block(
    "trail-card",
    { variant: "outline", href: "/routes/marmot-ridge" },
    heading("Marmot Ridge"),
    paragraph("Download ", link("the map", "/maps/marmot.pdf"), " before you lose signal."),
    list([text("Distance: "), strong("8"), text(" km")], "Climb: 320 m"),
  );
