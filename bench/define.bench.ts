import { describe, test } from "vite-plus/test";
import { createBlockSchemas } from "./fixtures.ts";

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
});
