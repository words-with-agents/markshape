import { describe, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import {
  Chart,
  MetricsTable,
  Tabs,
  TrailCard,
  createBlockSchemas,
  makeMetricsTable,
  makeTabs,
  makeTrailCard,
} from "./fixtures.ts";

const trailBlockSmall = makeTrailCard("small");
const tabsBlockMedium = makeTabs("medium");
const tableBlockLarge = makeMetricsTable("large");

const trailData = m.safeParse(TrailCard, trailBlockSmall);
const tabsData = m.safeParse(Tabs, tabsBlockMedium);
const tableData = m.safeParse(MetricsTable, tableBlockLarge);
if (!trailData.success || !tabsData.success || !tableData.success) {
  throw new Error("Fixture failed to parse");
}

const trailNodesSmall = makeTrailCard("small").children;
const trailNodesMedium = makeTrailCard("medium").children;
const trailNodesLarge = makeTrailCard("large").children;

const libSmall = m.library(createBlockSchemas(3));
const libMedium = m.library(createBlockSchemas(20));
const libLarge = m.library(createBlockSchemas(100));

const OPTS = { time: 300, warmupTime: 80 };

describe("tools: write, stringify, prompt, toJsonSchema", () => {
  test("write", async ({ bench }) => {
    await bench.compare(
      bench("small (trail-card)", () => {
        m.write(TrailCard, trailData.output);
      }),
      bench("medium (tabs, 12 routes)", () => {
        m.write(Tabs, tabsData.output);
      }),
      bench("large (table, 200 rows)", () => {
        m.write(MetricsTable, tableData.output);
      }),
      OPTS,
    );
  });

  test("stringify", async ({ bench }) => {
    await bench.compare(
      bench("small (trail-card nodes)", () => {
        m.stringify(trailNodesSmall);
      }),
      bench("medium (10 paragraphs + list)", () => {
        m.stringify(trailNodesMedium);
      }),
      bench("large (60 paragraphs + list)", () => {
        m.stringify(trailNodesLarge);
      }),
      OPTS,
    );
  });

  test("library().prompt()", async ({ bench }) => {
    await bench.compare(
      bench("small (3 blocks)", () => {
        libSmall.prompt();
      }),
      bench("medium (20 blocks)", () => {
        libMedium.prompt();
      }),
      bench("large (100 blocks)", () => {
        libLarge.prompt();
      }),
      OPTS,
    );
  });

  test("toJsonSchema", async ({ bench }) => {
    await bench.compare(
      bench("small (trail-card)", () => {
        m.toJsonSchema(TrailCard);
      }),
      bench("medium (tabs with $defs)", () => {
        m.toJsonSchema(Tabs);
      }),
      bench("large (chart variant + $defs)", () => {
        m.toJsonSchema(Chart);
      }),
      OPTS,
    );
  });
});
