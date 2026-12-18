import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import config from "../vite.config.ts";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  bin: Record<string, string>;
  exports: Record<string, unknown>;
};
const entries = config.pack && !Array.isArray(config.pack) ? config.pack.entry : undefined;

test("every export and the bin has a pack entry with a source file", () => {
  const subpaths = Object.keys(pkg.exports)
    .filter((path) => path !== "./package.json")
    .map((path) => (path === "." ? "index" : path.slice(2)));
  const bins = Object.values(pkg.bin).map((path) => path.replace(/^\.\/dist\/|\.mjs$/g, ""));

  expect(Object.keys(entries as Record<string, string>).sort()).toEqual(
    [...subpaths, ...bins].sort(),
  );
  for (const file of Object.values(entries as Record<string, string>)) {
    expect(existsSync(new URL(`../${file}`, import.meta.url)), file).toBe(true);
  }
});
