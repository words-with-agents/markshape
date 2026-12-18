import { describe, test } from "vite-plus/test";
import { comark } from "../src/comark.ts";
import * as m from "../src/index.ts";
import { markdown } from "../src/markdown.ts";
import {
  TrailCard,
  makeComarkDocument,
  makeMarkdownSectionsDocument,
  preParseComark,
  preParseMarkdown,
} from "./fixtures.ts";

// Small (~4 KB, 10), medium (~16 KB, 40), large (~40-50 KB, 100)
const comarkSmall = makeComarkDocument(10);
const comarkMedium = makeComarkDocument(40);
const comarkLarge = makeComarkDocument(100);

const mdSmall = makeMarkdownSectionsDocument(10);
const mdMedium = makeMarkdownSectionsDocument(40);
const mdLarge = makeMarkdownSectionsDocument(100);

const comarkBlocksSmall = await preParseComark(comarkSmall);
const comarkBlocksMedium = await preParseComark(comarkMedium);
const comarkBlocksLarge = await preParseComark(comarkLarge);

const mdBlocksSmall = preParseMarkdown(mdSmall);
const mdBlocksMedium = preParseMarkdown(mdMedium);
const mdBlocksLarge = preParseMarkdown(mdLarge);

const comarkAdapter = comark();
await comarkAdapter.read(comarkSmall);
const mdAdapter = markdown({ name: "trail-card", split: "h2" });

const OPTS = { time: 400, warmupTime: 80 };

describe("adapters: read vs safeParse", () => {
  test("comark().read (parser + adapter)", async ({ bench }) => {
    await bench.compare(
      bench(`small (10 fences, ${(comarkSmall.length / 1024).toFixed(1)} KB)`, async () => {
        await comarkAdapter.read(comarkSmall);
      }),
      bench(`medium (40 fences, ${(comarkMedium.length / 1024).toFixed(1)} KB)`, async () => {
        await comarkAdapter.read(comarkMedium);
      }),
      bench(`large (100 fences, ${(comarkLarge.length / 1024).toFixed(1)} KB)`, async () => {
        await comarkAdapter.read(comarkLarge);
      }),
      OPTS,
    );
  });

  test("safeParse on comark blocks (markshape core only)", async ({ bench }) => {
    await bench.compare(
      bench("small (10 blocks)", () => {
        for (const block of comarkBlocksSmall) m.safeParse(TrailCard, block);
      }),
      bench("medium (40 blocks)", () => {
        for (const block of comarkBlocksMedium) m.safeParse(TrailCard, block);
      }),
      bench("large (100 blocks)", () => {
        for (const block of comarkBlocksLarge) m.safeParse(TrailCard, block);
      }),
      OPTS,
    );
  });

  test("markdown().read (parser + adapter)", async ({ bench }) => {
    await bench.compare(
      bench(`small (10 sections, ${(mdSmall.length / 1024).toFixed(1)} KB)`, () => {
        mdAdapter.read(mdSmall);
      }),
      bench(`medium (40 sections, ${(mdMedium.length / 1024).toFixed(1)} KB)`, () => {
        mdAdapter.read(mdMedium);
      }),
      bench(`large (100 sections, ${(mdLarge.length / 1024).toFixed(1)} KB)`, () => {
        mdAdapter.read(mdLarge);
      }),
      OPTS,
    );
  });

  test("safeParse on markdown sections (markshape core only)", async ({ bench }) => {
    await bench.compare(
      bench("small (10 sections)", () => {
        for (const block of mdBlocksSmall) m.safeParse(TrailCard, block);
      }),
      bench("medium (40 sections)", () => {
        for (const block of mdBlocksMedium) m.safeParse(TrailCard, block);
      }),
      bench("large (100 sections)", () => {
        for (const block of mdBlocksLarge) m.safeParse(TrailCard, block);
      }),
      OPTS,
    );
  });
});
