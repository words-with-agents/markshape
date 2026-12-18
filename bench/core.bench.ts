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

const trailSmall = makeTrailCard("small");
const trailMedium = makeTrailCard("medium");
const trailLarge = makeTrailCard("large");

const tabsSmall = makeTabs("small");
const tabsMedium = makeTabs("medium");
const tabsLarge = makeTabs("large");

const tableSmall = makeMetricsTable("small");
const tableMedium = makeMetricsTable("medium");
const tableLarge = makeMetricsTable("large");

const chartSmall = makeChart("small");
const chartMedium = makeChart("medium");
const chartLarge = makeChart("large");

const propVarSmall = makePropVariant("small");
const propVarMedium = makePropVariant("medium");
const propVarLarge = makePropVariant("large");

const diffSmall = makeDiff("small");
const diffMedium = makeDiff("medium");
const diffLarge = makeDiff("large");

const trailPartialSmall = makePartialBlock(trailSmall);
const trailPartialMedium = makePartialBlock(trailMedium);
const trailPartialLarge = makePartialBlock(trailLarge);

const tabsPartialSmall = makePartialBlock(tabsSmall);
const tabsPartialMedium = makePartialBlock(tabsMedium);
const tabsPartialLarge = makePartialBlock(tabsLarge);

const tablePartialSmall = makePartialBlock(tableSmall);
const tablePartialMedium = makePartialBlock(tableMedium);
const tablePartialLarge = makePartialBlock(tableLarge);

const chartPartialSmall = makePartialBlock(chartSmall);
const chartPartialMedium = makePartialBlock(chartMedium);
const chartPartialLarge = makePartialBlock(chartLarge);

const diffPartialSmall = makePartialBlock(diffSmall);
const diffPartialMedium = makePartialBlock(diffMedium);
const diffPartialLarge = makePartialBlock(diffLarge);

const OPTS = { time: 300, warmupTime: 80 };

describe("core: safeParse", () => {
  test("trail-card", async ({ bench }) => {
    await bench.compare(
      bench("small", () => {
        m.safeParse(TrailCard, trailSmall);
      }),
      bench("medium", () => {
        m.safeParse(TrailCard, trailMedium);
      }),
      bench("large", () => {
        m.safeParse(TrailCard, trailLarge);
      }),
      OPTS,
    );
  });

  test("nested children (tabs)", async ({ bench }) => {
    await bench.compare(
      bench("small (2 routes)", () => {
        m.safeParse(Tabs, tabsSmall);
      }),
      bench("medium (12 routes)", () => {
        m.safeParse(Tabs, tabsMedium);
      }),
      bench("large (50 routes)", () => {
        m.safeParse(Tabs, tabsLarge);
      }),
      OPTS,
    );
  });

  test("table", async ({ bench }) => {
    await bench.compare(
      bench("small (5 rows)", () => {
        m.safeParse(MetricsTable, tableSmall);
      }),
      bench("medium (50 rows)", () => {
        m.safeParse(MetricsTable, tableMedium);
      }),
      bench("large (200 rows)", () => {
        m.safeParse(MetricsTable, tableLarge);
      }),
      OPTS,
    );
  });

  test("variant (prop)", async ({ bench }) => {
    await bench.compare(
      bench("small", () => {
        m.safeParse(PropVariant, propVarSmall);
      }),
      bench("medium", () => {
        m.safeParse(PropVariant, propVarMedium);
      }),
      bench("large", () => {
        m.safeParse(PropVariant, propVarLarge);
      }),
      OPTS,
    );
  });

  test("variant + pipe(custom) (chart)", async ({ bench }) => {
    await bench.compare(
      bench("small (5 rows, 1 mark)", () => {
        m.safeParse(Chart, chartSmall);
      }),
      bench("medium (50 rows, 5 marks)", () => {
        m.safeParse(Chart, chartMedium);
      }),
      bench("large (200 rows, 20 marks)", () => {
        m.safeParse(Chart, chartLarge);
      }),
      OPTS,
    );
  });

  test("pipe(block, custom) (diff)", async ({ bench }) => {
    await bench.compare(
      bench("small (5 lines)", () => {
        m.safeParse(Diff, diffSmall);
      }),
      bench("medium (50 lines)", () => {
        m.safeParse(Diff, diffMedium);
      }),
      bench("large (250 lines)", () => {
        m.safeParse(Diff, diffLarge);
      }),
      OPTS,
    );
  });
});

describe("core: safeParse { partial: true }", () => {
  test("trail-card (partial)", async ({ bench }) => {
    await bench.compare(
      bench("small", () => {
        m.safeParse(TrailCard, trailPartialSmall, { partial: true });
      }),
      bench("medium", () => {
        m.safeParse(TrailCard, trailPartialMedium, { partial: true });
      }),
      bench("large", () => {
        m.safeParse(TrailCard, trailPartialLarge, { partial: true });
      }),
      OPTS,
    );
  });

  test("nested children (partial)", async ({ bench }) => {
    await bench.compare(
      bench("small", () => {
        m.safeParse(Tabs, tabsPartialSmall, { partial: true });
      }),
      bench("medium", () => {
        m.safeParse(Tabs, tabsPartialMedium, { partial: true });
      }),
      bench("large", () => {
        m.safeParse(Tabs, tabsPartialLarge, { partial: true });
      }),
      OPTS,
    );
  });

  test("table (partial)", async ({ bench }) => {
    await bench.compare(
      bench("small", () => {
        m.safeParse(MetricsTable, tablePartialSmall, { partial: true });
      }),
      bench("medium", () => {
        m.safeParse(MetricsTable, tablePartialMedium, { partial: true });
      }),
      bench("large (200 rows)", () => {
        m.safeParse(MetricsTable, tablePartialLarge, { partial: true });
      }),
      OPTS,
    );
  });

  test("variant + custom (chart partial)", async ({ bench }) => {
    await bench.compare(
      bench("small", () => {
        m.safeParse(Chart, chartPartialSmall, { partial: true });
      }),
      bench("medium", () => {
        m.safeParse(Chart, chartPartialMedium, { partial: true });
      }),
      bench("large", () => {
        m.safeParse(Chart, chartPartialLarge, { partial: true });
      }),
      OPTS,
    );
  });

  test("pipe(block, custom) (diff partial)", async ({ bench }) => {
    await bench.compare(
      bench("small", () => {
        m.safeParse(Diff, diffPartialSmall, { partial: true });
      }),
      bench("medium", () => {
        m.safeParse(Diff, diffPartialMedium, { partial: true });
      }),
      bench("large", () => {
        m.safeParse(Diff, diffPartialLarge, { partial: true });
      }),
      OPTS,
    );
  });
});
