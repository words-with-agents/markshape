import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite-plus";
import { expect, test } from "vite-plus/test";
import config from "../vite.config.ts";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  bin: Record<string, string>;
  exports: Record<string, unknown>;
};
const entries = config.pack && !Array.isArray(config.pack) ? config.pack.entry : undefined;

test("every export and the bin has a pack entry with a source file", () => {
  const subpaths = Object.keys(pkg.exports)
    .filter((path) => path !== "./package.json" && !path.startsWith("./spec/"))
    .map((path) => (path === "." ? "index" : path.slice(2)));
  const bins = Object.values(pkg.bin).map((path) => path.replace(/^\.\/dist\/|\.mjs$/g, ""));

  expect(Object.keys(entries as Record<string, string>).sort()).toEqual(
    [...subpaths, ...bins].sort(),
  );
  for (const file of Object.values(entries as Record<string, string>)) {
    expect(existsSync(new URL(`../${file}`, import.meta.url)), file).toBe(true);
  }
});

/** Every file an entry reaches through relative imports, and the packages those files name. */
function graph(entry: URL): { files: Set<string>; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string): void => {
    if (files.has(file)) return;
    files.add(file);
    for (const [, specifier = ""] of readFileSync(file, "utf8").matchAll(
      /(?:from|import)\s*\(?\s*"([^"]+)"/g,
    )) {
      if (specifier.startsWith(".")) visit(resolve(dirname(file), specifier));
      else packages.add(specifier);
    }
  };
  visit(fileURLToPath(entry));
  return { files, packages: [...packages] };
}

test("the core imports no parser and no framework", () => {
  const source = graph(new URL("../src/index.ts", import.meta.url));

  expect(source.files.size).toBeGreaterThan(5);
  expect(source.packages).toEqual([]);
});

// The source graph can be clean while the bundler pulls a shared chunk into the entry, so the file
// an app loads is checked too. `pnpm ready` builds before it tests.
test("the built core loads no package", () => {
  const entry = new URL("../dist/index.mjs", import.meta.url);
  expect(existsSync(entry), "dist/index.mjs is missing: run `pnpm build` first").toBe(true);
  const built = graph(entry);

  expect(built.files.size).toBeGreaterThan(5);
  expect(built.packages).toEqual([]);
  expect(
    [...built.files].filter((file) => /\/(comark|markdown|vue|react|svelte)\.mjs$/.test(file)),
  ).toEqual([]);
});

test("the built cli and doctor entries load parsers lazily", () => {
  const staticImports = (entry: URL): Set<string> => {
    const files = new Set<string>();
    const visit = (file: string): void => {
      if (files.has(file)) return;
      files.add(file);
      for (const [, specifier = ""] of readFileSync(file, "utf8").matchAll(
        /\bfrom\s+"(\.[^"]+)"/g,
      )) {
        visit(resolve(dirname(file), specifier));
      }
    };
    visit(fileURLToPath(entry));
    return files;
  };
  for (const name of ["cli", "main", "check", "doctor"]) {
    const entry = new URL(`../dist/${name}.mjs`, import.meta.url);
    expect(existsSync(entry), `dist/${name}.mjs is missing: run \`pnpm build\` first`).toBe(true);
    expect(
      [...staticImports(entry)].filter((file) => /\/(comark|markdown)\.mjs$/.test(file)),
    ).toEqual([]);
  }
});

test("the json-render and openui entries load no package of those libraries", () => {
  for (const file of ["json-render", "openui"]) {
    const { packages } = graph(new URL(`../src/${file}.ts`, import.meta.url));

    expect(packages.filter((name) => /json-render|openui/.test(name))).toEqual([]);
  }
});

// The budget of the core entry is 42 runtime exports: every atom costs every user its bytes. A new
// export past that limit replaces the least used one.
test("the built core has 41 runtime exports, and none of the names of 0.0.1 that were renamed", async () => {
  const names = Object.keys(await import("../dist/index.mjs"));

  expect(names).toHaveLength(41);
  expect(names).not.toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^(custom|pattern|required|library|rest|inline|child|children)$/),
    ]),
  );
});

test("the published Markdown types resolve mdast outside the build workspace", () => {
  const entry = new URL("../dist/markdown.d.mts", import.meta.url);
  expect(readFileSync(entry, "utf8")).toContain('from "mdast"');
});

test("the Markdown adapter shares the parser and ships the GFM reader with its licenses", () => {
  const built = graph(new URL("../dist/markdown.mjs", import.meta.url));
  expect(built.packages.sort()).toEqual([
    "devlop",
    "mdast-util-from-markdown",
    "micromark-extension-gfm",
    "micromark-util-character",
    "micromark-util-normalize-identifier",
    "tinyaml/yaml",
  ]);
  const licenses = readFileSync(new URL("../dist/markdown-licenses.md", import.meta.url), "utf8");
  for (const name of [
    "mdast-util-gfm",
    "mdast-util-gfm-autolink-literal",
    "mdast-util-gfm-footnote",
    "mdast-util-gfm-strikethrough",
    "mdast-util-gfm-table",
    "mdast-util-gfm-task-list-item",
  ]) {
    expect(licenses).toContain(`## ${name} -`);
  }
});

test("a browser build uses the DOM decoder without the Node entity table", async () => {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, lib: { entry: "dist/markdown.mjs", formats: ["es"] } },
  });
  const code = [result]
    .flat()
    .flatMap((bundle) => ("output" in bundle ? bundle.output : []))
    .map((chunk) => (chunk.type === "chunk" ? chunk.code : ""))
    .join("");
  expect(code.includes("CounterClockwiseContourIntegral")).toBe(false);
  expect(code).toContain("document.createElement");
});
