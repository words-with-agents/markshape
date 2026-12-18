import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import type { Block, Node } from "../src/types.ts";

// --- Node helpers (modelled on test/fixtures/trail-card.ts) ---

function text(value: string): Node {
  return { type: "text", value };
}

function strong(value: string): Node {
  return { type: "strong", children: [text(value)] };
}

function heading(value: string, depth = 2): Node {
  return { type: "heading", attrs: { depth }, children: [text(value)] };
}

function paragraph(...children: (Node | string)[]): Node {
  return {
    type: "paragraph",
    children: children.map((child) => (typeof child === "string" ? text(child) : child)),
  };
}

function link(label: string, href: string): Node {
  return { type: "link", attrs: { href }, children: [text(label)] };
}

function list(...items: (Node[] | string)[]): Node {
  return {
    type: "list",
    attrs: { ordered: false },
    children: items.map((item) => ({
      type: "item",
      children: [{ type: "paragraph", children: typeof item === "string" ? [text(item)] : item }],
    })),
  };
}

function tableNode(headers: readonly string[], rows: readonly (readonly string[])[]): Node {
  const row = (cells: readonly string[]): Node => ({
    type: "row",
    children: cells.map((cell) => ({ type: "cell", children: [text(cell)] })),
  });
  return {
    type: "table",
    children: [row(headers), ...rows.map(row)],
  };
}

function codeNode(value: string, lang = "ts", meta?: string): Node {
  return {
    type: "code",
    value,
    attrs: meta === undefined ? { lang } : { lang, meta },
  };
}

// --- Schemas (modelled on test/fixtures/ and test/consumers.test.ts) ---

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

const tabShape = {
  description: "One route: its name, then what to expect.",
  props: { label: m.string() },
  fragments: { body: m.richText() },
};

const Tab = m.block("tab", tabShape);
const Route = m.block("route", tabShape);
export const Tabs = m.block("tabs", {
  description: "Routes to pick from.",
  fragments: {
    title: m.heading(),
    lead: m.optional(Tab),
    tabs: m.pipe(m.array(Route), m.minLength(2)),
  },
  example: {
    title: "Routes",
    tabs: [
      { label: "Short", body: [paragraph("Two hours.")] },
      { label: "Long", body: [paragraph("Six hours.")] },
    ],
  },
});

export const MetricsTable = m.block("metrics", {
  description: "A table of trail metrics.",
  props: {
    title: m.optional(m.string()),
    unit: m.optional(m.picklist(["metric", "imperial"]), "metric"),
  },
  fragments: {
    rows: m.table({
      route: m.text(),
      distance: m.number(),
      climb: m.pipe(m.number(), m.integer(), m.minValue(0)),
      grade: m.picklist(["easy", "moderate", "hard"]),
      notes: m.optional(m.richText()),
    }),
  },
});

const CHART_TYPES = [
  "bar",
  "stacked",
  "line",
  "area",
  "scatter",
  "dumbbell",
  "waterfall",
  "pie",
] as const;

const NUMBER_PATTERN = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

const Mark = m.block("annotation", {
  props: {
    at: m.string(),
    series: m.optional(m.string()),
    mark: m.optional(m.picklist(["box", "circle", "underline", "highlight"]), "box"),
  },
  fragments: { note: m.pipe(m.richText(), m.minLength(1)) },
});

type FreeTable = { headers: string[]; rows: { rest: Record<string, string> }[] };

function columnsOf(chart: { x?: string; y?: string; data: FreeTable }): {
  x: string;
  series: string[];
} {
  const x = chart.x ?? chart.data.headers[0] ?? "";
  const named = chart.y?.split(",").map((part) => part.trim());
  return { x, series: named ?? chart.data.headers.filter((header) => header !== x) };
}

function namedColumns(chart: { x?: string; y?: string; data: FreeTable }): boolean {
  const { x, series } = columnsOf(chart);
  return [x, ...series].every((name) => chart.data.headers.includes(name));
}

const chartData = m.pipe(
  m.table({}, { rest: m.text() }),
  m.check(
    (table) => table.headers.length >= 2,
    "Write at least two columns, the x values first and then the numbers.",
  ),
  m.check((table) => table.rows.length > 0, "Add one row per point."),
);

function isJsonObject(source: string): boolean {
  try {
    const value: unknown = JSON.parse(source);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

export const Chart = m.block(
  "chart",
  m.variant("spec", [
    m.pipe(
      {
        description: "A chart drawn from a Vega-Lite spec.",
        props: { title: m.optional(m.string()), description: m.optional(m.string()) },
        fragments: { data: chartData, spec: m.code({ lang: "vega-lite" }) },
      },
      m.check(({ spec }) => isJsonObject(spec.value), "Write the spec as one JSON object.", {
        id: "invalid-spec-json",
        path: ["spec"],
      }),
    ),
    m.pipe(
      {
        description: "A chart of the table inside it.",
        props: {
          type: m.optional(m.picklist(CHART_TYPES)),
          x: m.optional(m.string()),
          y: m.optional(m.string()),
          title: m.optional(m.string()),
          description: m.optional(m.string()),
          unit: m.optional(m.string()),
          log: m.optional(m.flag(m.picklist(["x", "y", "both"]))),
          better: m.optional(m.picklist(["higher", "lower"])),
          labels: m.optional(m.boolean()),
          horizontal: m.optional(m.boolean()),
        },
        fragments: { data: chartData, marks: m.array(Mark) },
      },
      m.check(
        (chart) => chart.data.headers.includes(columnsOf(chart).x),
        (chart) => `The table has no column "${chart.x ?? ""}".`,
        { path: ["x"] },
      ),
      m.check(
        (chart) => columnsOf(chart).series.every((name) => chart.data.headers.includes(name)),
        "Name the series columns.",
        { path: ["y"] },
      ),
      m.check((chart) => {
        if (!namedColumns(chart)) return true;
        return chart.data.rows.flatMap((row, index) =>
          columnsOf(chart)
            .series.filter((name) => !NUMBER_PATTERN.test(row.rest[name] ?? "0"))
            .map((name) => ({
              path: ["data", index, name],
              received: row.rest[name],
              fix: `"${row.rest[name] ?? ""}" is not a number.`,
            })),
        );
      }, "Write a number."),
      m.check((chart) => {
        if (!namedColumns(chart)) return true;
        const { x } = columnsOf(chart);
        return chart.marks.flatMap((mark, index) =>
          chart.data.rows.some((row) => row.rest[x] === mark.at)
            ? []
            : [{ path: ["marks", index, "at"], received: mark.at }],
        );
      }, "Copy `at` from the x column."),
    ),
  ]),
);

export const PropVariant = m.block(
  "callout",
  m.variant("kind", [
    {
      description: "A note callout.",
      props: {
        kind: m.picklist(["note", "tip"]),
        title: m.optional(m.string()),
      },
      fragments: { body: m.richText() },
    },
    {
      description: "A warning callout.",
      props: {
        kind: m.picklist(["warning", "danger"]),
        title: m.string(),
        dismissible: m.optional(m.boolean(), false),
      },
      fragments: { body: m.pipe(m.richText(), m.minLength(1)) },
    },
  ]),
);

export const Diff = m.pipe(
  m.block("diff", {
    description: "Old lines in the first code block and new lines in the second.",
    props: {
      file: m.optional(m.string()),
      line: m.optional(m.pipe(m.number(), m.integer(), m.minValue(1))),
      label: m.optional(m.string()),
    },
    fragments: { before: m.code(), after: m.code() },
  }),
  m.check(
    (diff) => diff.before.lang !== "diff" && diff.after.lang !== "diff",
    "Write old and new lines in separate code blocks.",
    { id: "unified-diff" },
  ),
  m.check(
    (diff) => (diff.file ?? diff.before.filename ?? diff.after.filename) !== undefined,
    "Name the file.",
    { id: "missing-file", path: ["file"] },
  ),
  m.check(
    ({ before, after }) => before.lang === after.lang,
    "Give both code blocks the same language.",
    { id: "language-mismatch", path: ["after"] },
  ),
  m.check(
    ({ before, after }) => before.value !== after.value,
    "Edit the after block so there is a change.",
    { id: "no-change" },
  ),
);

// --- Builders for small / medium / large inputs ---

export function makeTrailCard(size: "small" | "medium" | "large"): Block {
  const bodyCount = size === "small" ? 1 : size === "medium" ? 10 : 60;
  const statCount = size === "small" ? 2 : 4;
  const stats = Array.from({ length: statCount }, (_, i) => [
    text(`Stat ${i + 1}: `),
    strong(String((i + 1) * 4)),
    text(" km"),
  ]);
  const body: Node[] = [];
  for (let i = 0; i < bodyCount; i++) {
    body.push(
      paragraph(
        `Section ${i + 1}: Download `,
        link("the trail map", `/maps/marmot-${i}.pdf`),
        " and check ",
        strong("weather"),
        " before heading out.",
      ),
    );
  }
  return {
    name: "trail-card",
    props: { variant: "outline", href: "/routes/marmot-ridge" },
    children: [heading("Marmot Ridge"), list(...stats), ...body],
  };
}

export function makeTabs(size: "small" | "medium" | "large"): Block {
  const routeCount = size === "small" ? 2 : size === "medium" ? 12 : 50;
  const parasPerRoute = size === "small" ? 1 : size === "medium" ? 2 : 4;
  const routes: Node[] = Array.from({ length: routeCount }, (_, i) => ({
    type: "block",
    attrs: { name: "route", props: { label: `Route ${i + 1}` } },
    children: Array.from({ length: parasPerRoute }, (_, p) =>
      paragraph(
        `Leg ${p + 1} of route ${i + 1}: `,
        strong(`${i + p + 2} hours`),
        " across the pass.",
      ),
    ),
  }));
  return {
    name: "tabs",
    props: {},
    children: [
      heading("Routes"),
      {
        type: "block",
        attrs: { name: "tab", props: { label: "Start here" } },
        children: [paragraph("Park at the hut.")],
      },
      ...routes,
    ],
  };
}

export function makeMetricsTable(size: "small" | "medium" | "large"): Block {
  const rowCount = size === "small" ? 5 : size === "medium" ? 50 : 200;
  const grades = ["easy", "moderate", "hard"] as const;
  const rows = Array.from({ length: rowCount }, (_, i) => [
    `Route ${i + 1}`,
    String(Math.round((4.2 + i * 0.35) * 10) / 10),
    String(120 + i * 15),
    grades[i % 3] ?? "easy",
    i % 4 === 0 ? "" : `Pass #${i + 1}`,
  ]);
  return {
    name: "metrics",
    props: { title: "Alpine routes", unit: "metric" },
    children: [tableNode(["Route", "Distance", "Climb", "Grade", "Notes"], rows)],
  };
}

export function makeChart(size: "small" | "medium" | "large"): Block {
  const rowCount = size === "small" ? 5 : size === "medium" ? 50 : 200;
  const markCount = size === "small" ? 1 : size === "medium" ? 5 : 20;
  const rows = Array.from({ length: rowCount }, (_, i) => [
    `Q${i + 1}`,
    String(100 + i * 7),
    String(120 + i * 9),
    String(80 + i * 5),
  ]);
  const marks: Node[] = Array.from({ length: markCount }, (_, i) => ({
    type: "block",
    attrs: {
      name: "annotation",
      props: { at: `Q${i * Math.floor(rowCount / markCount) + 1}`, mark: "highlight" },
    },
    children: [paragraph(`Peak at milestone ${i + 1}.`)],
  }));
  return {
    name: "chart",
    props: {
      type: "line",
      x: "Quarter",
      y: "Before, After",
      title: "Latency over time",
      labels: "true",
      log: "y",
    },
    children: [tableNode(["Quarter", "Before", "After", "Target"], rows), ...marks],
  };
}

export function makePropVariant(size: "small" | "medium" | "large"): Block {
  const paraCount = size === "small" ? 1 : size === "medium" ? 10 : 50;
  return {
    name: "callout",
    props: { kind: "warning", title: "Exposed ridge", dismissible: "true" },
    children: Array.from({ length: paraCount }, (_, i) =>
      paragraph(`Advisory ${i + 1}: turn back if lightning is visible.`),
    ),
  };
}

export function makeDiff(size: "small" | "medium" | "large"): Block {
  const lines = size === "small" ? 5 : size === "medium" ? 50 : 250;
  const beforeLines = Array.from({ length: lines }, (_, i) => `const v${i} = compute(${i});`);
  const afterLines = [
    ...beforeLines.slice(0, -1),
    `const v${lines - 1} = computeFast(${lines - 1});`,
  ];
  return {
    name: "diff",
    props: { line: "42", label: "Speed up compute" },
    children: [
      codeNode(beforeLines.join("\n"), "ts", "[src/compute.ts] {1,3-4}"),
      codeNode(afterLines.join("\n"), "ts"),
    ],
  };
}

export function makePartialBlock(full: Block): Block {
  const half = Math.max(1, Math.ceil(full.children.length / 2));
  return {
    ...full,
    open: true,
    children: full.children.slice(0, half),
  };
}

// --- Streaming fence document (1 fence split into N increments) ---

export function makeStreamingSource(linesCount = 120): string {
  const lines = [
    '::trail-card{variant="outline" href="/routes/marmot-ridge"}',
    "## Marmot Ridge Traverse",
    "",
    "- Distance: **18.4** km",
    "- Climb: 1,120 m",
    "- Grade: alpine",
    "- Season: July to October",
    "",
  ];
  for (let i = 0; i < linesCount; i++) {
    lines.push(
      `Waypoint ${i + 1}: Follow the cairns past **Ridge ${i + 1}** and check [the map](/maps/wp-${i + 1}.pdf) before crossing the scree field.`,
    );
    if (i % 4 === 3) lines.push("");
  }
  lines.push("::");
  return lines.join("\n");
}

export function splitIncrements(source: string, steps: number): string[] {
  const out: string[] = [];
  for (let i = 1; i <= steps; i++) {
    const end = Math.max(1, Math.round((source.length * i) / steps));
    out.push(source.slice(0, end));
  }
  return out;
}

// --- Adapter documents (~5 KB / 10, ~20 KB / 40, ~50 KB / 100 fences or sections) ---

export function makeComarkDocument(fenceCount: number): string {
  const blocks: string[] = ["# Trail Guide\n\nCompiled routes for the season.\n"];
  for (let i = 0; i < fenceCount; i++) {
    blocks.push(
      [
        `::trail-card{variant="outline" href="/routes/trail-${i + 1}"}`,
        `## Trail ${i + 1}: Marmot Ridge Segment`,
        "",
        `Download [the map](/maps/trail-${i + 1}.pdf) before you lose signal on the upper traverse. Carry **2L of water**, trekking poles, and a shell jacket for afternoon storms along the exposed col.`,
        "",
        `The trail leaves the valley floor through larch forest, climbs steadily past the old stone shelter at kilometer four, and follows cairns across granite slabs to the ridge crest overlooking the basin.`,
        "",
        `- Distance: **${(6 + (i % 15) * 0.8).toFixed(1)}** km`,
        `- Climb: ${280 + (i % 12) * 65} m`,
        `- Grade: ${i % 3 === 0 ? "easy" : i % 3 === 1 ? "moderate" : "hard"}`,
        "::",
      ].join("\n"),
    );
  }
  return blocks.join("\n\n");
}

export function makeMarkdownSectionsDocument(sectionCount: number): string {
  const sections: string[] = ["# Trail Guide\n\nCompiled routes for the season.\n"];
  for (let i = 0; i < sectionCount; i++) {
    sections.push(
      [
        `## Trail ${i + 1}: Marmot Ridge Segment`,
        "",
        `Download [the map](/maps/trail-${i + 1}.pdf) before you lose signal on the upper traverse. Carry **2L of water**, trekking poles, and a shell jacket for afternoon storms along the exposed col.`,
        "",
        `The trail leaves the valley floor through larch forest, climbs steadily past the old stone shelter at kilometer four, and follows cairns across granite slabs to the ridge crest overlooking the basin.`,
        "",
        `Refill bottles at the glacier stream below the saddle before starting the descent back to the trailhead parking lot.`,
        "",
        `- Distance: **${(6 + (i % 15) * 0.8).toFixed(1)}** km`,
        `- Climb: ${280 + (i % 12) * 65} m`,
        `- Grade: ${i % 3 === 0 ? "easy" : i % 3 === 1 ? "moderate" : "hard"}`,
      ].join("\n"),
    );
  }
  return sections.join("\n\n");
}

// --- Define-time factory (100 block schemas) ---

export function createBlockSchemas(count: number): m.BlockSchema[] {
  const schemas: m.BlockSchema[] = [];
  for (let i = 0; i < count; i++) {
    schemas.push(
      m.block(`component-${i}`, {
        description: `Component ${i}: heading, stats list, and optional body.`,
        props: {
          href: m.optional(m.pipe(m.string(), m.url())),
          variant: m.optional(m.picklist(["plain", "outline", "accent"]), "plain"),
          count: m.optional(m.pipe(m.number(), m.integer(), m.minValue(0))),
          featured: m.optional(m.boolean(), false),
        },
        fragments: {
          title: m.heading(m.text(), { depth: 2 }),
          stats: m.pipe(
            m.list(m.entry({ label: m.text(), value: m.richText() })),
            m.minLength(1),
            m.maxLength(5),
          ),
          body: m.richText(),
        },
        example: {
          href: `/items/${i}`,
          variant: "outline",
          count: i,
          featured: true,
          title: `Component ${i}`,
          stats: [{ label: "Score", value: [strong(String(i))] }],
          body: [paragraph(`Example body for component ${i}.`)],
        },
      }),
    );
  }
  return schemas;
}

// --- Pre-parsed blocks for adapters benchmark ---

export async function preParseComark(source: string): Promise<Block[]> {
  return comark().read(source);
}

export function preParseMarkdown(source: string): Block[] {
  return markdown({ name: "trail-card", split: "h2" }).read(source);
}
