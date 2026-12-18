import * as m from "markshape";

// A Comark fence, checked wherever it appears.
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
    stats: [
      {
        label: "Distance",
        value: [
          { type: "strong", children: [{ type: "text", value: "8" }] },
          { type: "text", value: " km" },
        ],
      },
    ],
    body: [],
  },
});

// A whole file: the front matter is the props, the body is the fragments.
export const RouteGuide = m.block("route-guide", {
  description: "One route: its name, a short summary, then one row per stage.",
  props: {
    region: m.string(),
    days: m.number(),
    difficulty: m.picklist(["easy", "moderate", "hard"]),
  },
  fragments: {
    title: m.heading(m.text(), { depth: 1 }),
    summary: m.pipe(m.paragraph(), m.maxWords(40)),
    stages: m.pipe(m.table({ stage: m.text(), distance: m.text() }), m.minLength(1)),
    notes: m.richText(),
  },
  example: {
    region: "North valley",
    days: 1,
    difficulty: "moderate",
    title: "Marmot Ridge",
    summary: [{ type: "text", value: "A ridge walk above the tree line." }],
    stages: [{ stage: "Car park to the hut", distance: "4 km" }],
    notes: [],
  },
});

// A file where only the front matter matters, such as an agent skill.
export const Skill = m.frontmatter({
  name: m.pipe(m.string(), m.regex(/^[a-z0-9-]+$/, "Use lowercase letters, digits and dashes.")),
  description: m.pipe(m.string(), m.maxLength(200)),
});

export default m.defineConfig({
  blocks: [TrailCard],
  files: {
    "routes/*.md": RouteGuide,
    "skills/*/SKILL.md": Skill,
  },
});
