import { expect, test } from "vite-plus/test";
import { check, readConfig } from "../src/check.ts";
import { block, string } from "../src/index.ts";

test.each([
  ["trail-card", ":: TrailCard"],
  ["foo--bar", "::foo__bar"],
])("checks %s even when the opener is written as %s", async (name, opener) => {
  const schema = block(name, { props: { title: string() } });
  const config = readConfig({ blocks: [schema] }, "test");
  const report = await check(config, ["page.md"], ".", () => `${opener}\n::`);
  expect(report.blocks).toBe(1);
  expect(report.issues).toHaveLength(1);
});
