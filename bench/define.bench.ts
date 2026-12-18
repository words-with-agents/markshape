import { describe, test } from "vite-plus/test";
import * as m from "../src/index.ts";
import { createBlockSchemas } from "./fixtures.ts";

const schemasSmall = createBlockSchemas(10);
const schemasMedium = createBlockSchemas(50);
const schemasLarge = createBlockSchemas(100);

const OPTS = { time: 300, warmupTime: 80 };

describe("define-time cost", () => {
  test("creating block schemas", async ({ bench }) => {
    await bench.compare(
      bench("small (10 schemas)", () => {
        createBlockSchemas(10);
      }),
      bench("medium (50 schemas)", () => {
        createBlockSchemas(50);
      }),
      bench("large (100 schemas)", () => {
        createBlockSchemas(100);
      }),
      OPTS,
    );
  });

  test("library() validating examples", async ({ bench }) => {
    await bench.compare(
      bench("small (10 schemas)", () => {
        m.library(schemasSmall);
      }),
      bench("medium (50 schemas)", () => {
        m.library(schemasMedium);
      }),
      bench("large (100 schemas)", () => {
        m.library(schemasLarge);
      }),
      OPTS,
    );
  });
});
