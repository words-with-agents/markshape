import { describe, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { TrailCard, makeStreamingSource, splitIncrements } from "./fixtures.ts";

// Small (~2 KB, 40 increments), medium (~6 KB, 100 increments), large (~15 KB, 200 increments)
const smallSource = makeStreamingSource(16);
const mediumSource = makeStreamingSource(50);
const largeSource = makeStreamingSource(120);

const smallSteps = splitIncrements(smallSource, 40);
const mediumSteps = splitIncrements(mediumSource, 100);
const largeSteps = splitIncrements(largeSource, 200);

// Single-increment slices at 25%, 50%, 75%, 100% of the large document to measure growth with length
const slice25 = largeSteps[49] ?? largeSource;
const slice50 = largeSteps[99] ?? largeSource;
const slice75 = largeSteps[149] ?? largeSource;
const slice100 = largeSteps[199] ?? largeSource;

const STREAM_OPTS = { time: 400, warmupTime: 50, iterations: 3 };
const SLICE_OPTS = { time: 300, warmupTime: 80 };

describe("streaming: comark().read({ partial: true }) + safeParse({ partial: true })", () => {
  test("full stream (total time across increments)", async ({ bench }) => {
    await bench.compare(
      bench(`small (40 increments, ${smallSource.length} B)`, async () => {
        const adapter = comark();
        for (const chunk of smallSteps) {
          const [block] = await adapter.read(chunk, { partial: true });
          if (block) m.safeParse(TrailCard, block, { partial: true });
        }
      }),
      bench(`medium (100 increments, ${mediumSource.length} B)`, async () => {
        const adapter = comark();
        for (const chunk of mediumSteps) {
          const [block] = await adapter.read(chunk, { partial: true });
          if (block) m.safeParse(TrailCard, block, { partial: true });
        }
      }),
      bench(`large (200 increments, ${largeSource.length} B)`, async () => {
        const adapter = comark();
        for (const chunk of largeSteps) {
          const [block] = await adapter.read(chunk, { partial: true });
          if (block) m.safeParse(TrailCard, block, { partial: true });
        }
      }),
      STREAM_OPTS,
    );
  });

  test("single increment scaling by document length", async ({ bench }) => {
    const adapter25 = comark();
    const adapter50 = comark();
    const adapter75 = comark();
    const adapter100 = comark();
    // Prime each adapter once so parser init and prefix commit happen before the timed token arrives.
    const prev25 = largeSteps[48] ?? slice25;
    const prev50 = largeSteps[98] ?? slice50;
    const prev75 = largeSteps[148] ?? slice75;
    const prev100 = largeSteps[198] ?? slice100;
    await adapter25.read(prev25, { partial: true });
    await adapter50.read(prev50, { partial: true });
    await adapter75.read(prev75, { partial: true });
    await adapter100.read(prev100, { partial: true });

    let flip25 = false;
    let flip50 = false;
    let flip75 = false;
    let flip100 = false;
    await bench.compare(
      bench(`25% (${slice25.length} B)`, async () => {
        flip25 = !flip25;
        const [block] = await adapter25.read(flip25 ? slice25 : prev25, { partial: true });
        if (block) m.safeParse(TrailCard, block, { partial: true });
      }),
      bench(`50% (${slice50.length} B)`, async () => {
        flip50 = !flip50;
        const [block] = await adapter50.read(flip50 ? slice50 : prev50, { partial: true });
        if (block) m.safeParse(TrailCard, block, { partial: true });
      }),
      bench(`75% (${slice75.length} B)`, async () => {
        flip75 = !flip75;
        const [block] = await adapter75.read(flip75 ? slice75 : prev75, { partial: true });
        if (block) m.safeParse(TrailCard, block, { partial: true });
      }),
      bench(`100% (${slice100.length} B)`, async () => {
        flip100 = !flip100;
        const [block] = await adapter100.read(flip100 ? slice100 : prev100, { partial: true });
        if (block) m.safeParse(TrailCard, block, { partial: true });
      }),
      SLICE_OPTS,
    );
  });
});
