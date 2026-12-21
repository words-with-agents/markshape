import { describe, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import {
  Chart,
  Diff,
  MetricsTable,
  PropVariant,
  Tabs,
  TrailCard,
  makeChart,
  makeDiff,
  makeMetricsTable,
  makePartialBlock,
  makePropVariant,
  makeTabs,
  makeTrailCard,
} from "./fixtures.ts";

const sizes = ["small", "medium", "large"] as const;
type Size = (typeof sizes)[number];

function makeInputs(make: (size: Size) => m.Block) {
  return sizes.map((size) => ({ size, block: make(size) }));
}

type Case = {
  title: string;
  schema: m.BlockSchema;
  inputs: ReturnType<typeof makeInputs>;
  labels?: Partial<Record<Size, string>>;
  partialTitle?: string;
  partialLabels?: Partial<Record<Size, string>>;
};

const cases: Case[] = [
  {
    title: "trail-card",
    schema: TrailCard,
    inputs: makeInputs(makeTrailCard),
    partialTitle: "trail-card (partial)",
  },
  {
    title: "nested children (tabs)",
    schema: Tabs,
    inputs: makeInputs(makeTabs),
    labels: { small: "small (2 routes)", medium: "medium (12 routes)", large: "large (50 routes)" },
    partialTitle: "nested children (partial)",
  },
  {
    title: "table",
    schema: MetricsTable,
    inputs: makeInputs(makeMetricsTable),
    labels: { small: "small (5 rows)", medium: "medium (50 rows)", large: "large (200 rows)" },
    partialTitle: "table (partial)",
    partialLabels: { large: "large (200 rows)" },
  },
  {
    title: "variant (prop)",
    schema: PropVariant,
    inputs: makeInputs(makePropVariant),
  },
  {
    title: "variant + pipe(custom) (chart)",
    schema: Chart,
    inputs: makeInputs(makeChart),
    labels: {
      small: "small (5 rows, 1 mark)",
      medium: "medium (50 rows, 5 marks)",
      large: "large (200 rows, 20 marks)",
    },
    partialTitle: "variant + custom (chart partial)",
  },
  {
    title: "pipe(block, custom) (diff)",
    schema: Diff,
    inputs: makeInputs(makeDiff),
    labels: { small: "small (5 lines)", medium: "medium (50 lines)", large: "large (250 lines)" },
    partialTitle: "pipe(block, custom) (diff partial)",
  },
];

const OPTS = { time: 300, warmupTime: 80 };

describe("core: safeParse", () => {
  for (const { title, schema, inputs, labels } of cases) {
    test(title, async ({ bench }) => {
      const runs = inputs.map(({ size, block }) =>
        bench(labels?.[size] ?? size, () => {
          m.safeParse(schema, block);
        }),
      );
      await bench.compare(...runs, OPTS);
    });
  }
});

describe("core: safeParse { partial: true }", () => {
  for (const { partialTitle, schema, inputs, partialLabels } of cases) {
    if (!partialTitle) continue;
    const blocks = inputs.map(({ size, block }) => ({ size, block: makePartialBlock(block) }));
    test(partialTitle, async ({ bench }) => {
      const runs = blocks.map(({ size, block }) =>
        bench(partialLabels?.[size] ?? size, () => {
          m.safeParse(schema, block, { partial: true });
        }),
      );
      await bench.compare(...runs, OPTS);
    });
  }
});
