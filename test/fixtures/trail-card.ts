// The trail card of SPEC.md, and helpers that build neutral nodes by hand: the core has no parser.
import * as m from "../../src/index.ts";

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

export function text(value: string): m.Node {
  return { type: "text", value };
}

export function strong(value: string): m.Node {
  return { type: "strong", children: [text(value)] };
}

export function heading(value: string, depth = 2): m.Node {
  return { type: "heading", attrs: { depth }, children: [text(value)] };
}

export function paragraph(...children: (m.Node | string)[]): m.Node {
  return { type: "paragraph", children: children.map(inlineNode) };
}

export function list(...items: (m.Node[] | string)[]): m.Node {
  return {
    type: "list",
    attrs: { ordered: false },
    children: items.map((item) => ({
      type: "item",
      children: typeof item === "string" ? [text(item)] : item,
    })),
  };
}

export function link(label: string, href: string): m.Node {
  return { type: "link", attrs: { href }, children: [text(label)] };
}

export function block(
  name: string,
  props: Record<string, unknown>,
  ...children: m.Node[]
): m.Block {
  return { name, props, children };
}

function inlineNode(value: m.Node | string): m.Node {
  return typeof value === "string" ? text(value) : value;
}

/** The Markdown of the launch post: a heading, a paragraph, then two stats. */
export function marmotRidge(): m.Block {
  return block(
    "trail-card",
    { variant: "outline", href: "/routes/marmot-ridge" },
    heading("Marmot Ridge"),
    paragraph("Download ", link("the map", "/maps/marmot.pdf"), " before you lose signal."),
    list([text("Distance: "), strong("8"), text(" km")], "Climb: 320 m"),
  );
}
