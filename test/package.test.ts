import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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

test("the core imports no parser and no framework", () => {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, specifier = ""] of readFileSync(file, "utf8").matchAll(
      /(?:from|import)\s*\(?\s*"([^"]+)"/g,
    )) {
      if (specifier.startsWith(".")) visit(resolve(dirname(file), specifier));
      else packages.add(specifier);
    }
  };
  visit(fileURLToPath(new URL("../src/index.ts", import.meta.url)));

  expect(seen.size).toBeGreaterThan(5);
  expect([...packages]).toEqual([]);
});
