import { readFileSync } from "node:fs";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import vue from "@vitejs/plugin-vue";
import { build, defineConfig, type UserConfig } from "vite-plus";

const config: UserConfig = defineConfig({
  plugins: [svelte(), vue()],
  pack: {
    entry: {
      index: "src/index.ts",
      cli: "src/cli.ts",
      comark: "src/comark.ts",
      markdown: "src/markdown.ts",
      vue: "src/vue.ts",
      react: "src/react.ts",
      svelte: "src/svelte.ts",
      schema: "src/schema.ts",
      doctor: "src/doctor.ts",
      description: "src/description.ts",
      "json-render": "src/json-render.ts",
      openui: "src/openui.ts",
    },
    unbundle: true,
    deps: {
      neverBundle: ["mdast-util-from-markdown", "mdast-util-gfm", "micromark-extension-gfm"],
    },
    platform: "node",
    format: ["esm"],
    fixedExtension: true,
    dts: true,
    clean: true,
    publint: true,
    hooks: {
      // Bundle just the parser, keeping the core and its relative imports shared.
      "build:done": async () => {
        await build({
          configFile: false,
          publicDir: false,
          resolve: { conditions: ["module", "production"], mainFields: ["module", "main"] },
          build: {
            lib: { entry: "dist/markdown.mjs", formats: ["es"], fileName: () => "markdown.mjs" },
            rolldownOptions: {
              external: (id, importer) =>
                id === "tinyaml/yaml" ||
                (id.startsWith(".") && !!importer?.endsWith("/dist/markdown.mjs")),
            },
            emptyOutDir: false,
            minify: false,
            license: { fileName: "markdown-licenses.md" },
          },
        });
      },
    },
    // Ship `Nodes.svelte` as source so each consumer compiles it with its own Svelte.
    plugins: [
      {
        name: "markshape:svelte-source",
        resolveId: (id) => (id.endsWith(".svelte") ? { id, external: true } : undefined),
        buildStart() {
          const source = readFileSync("src/svelte/Nodes.svelte", "utf8");
          this.emitFile({
            type: "asset",
            fileName: "svelte/Nodes.svelte",
            source: source.replaceAll('.ts";', '.mjs";'),
          });
        },
      },
    ],
  },
  test: {
    include: ["test/**/*.test.ts"],
    benchmark: { include: ["bench/**/*.bench.ts"] },
  },
  staged: { "*": "vp check --fix" },
  // Formatting breaks glosslint glossary layout and shifts line numbers pinned in fixture/example tests.
  fmt: {
    ignorePatterns: [
      "**/dist/**",
      "docs/**",
      ".agents/glossary.md",
      "test/fixtures/**",
      "test/corpus/**",
      "examples/**/*.md",
    ],
  },
  lint: {
    ignorePatterns: ["**/dist/**", "docs/**"],
    options: { typeAware: true, typeCheck: false },
    overrides: [{ files: ["src/**"], rules: { "typescript/no-explicit-any": "error" } }],
  },
});

export default config;
