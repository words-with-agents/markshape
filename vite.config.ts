import { readFileSync } from "node:fs";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import vue from "@vitejs/plugin-vue";
import { defineConfig, type UserConfig } from "vite-plus";

const config: UserConfig = defineConfig({
  // The tests render `markshape/svelte` on a server, and its component is a `.svelte` file. They
  // also render a Vue single-file component, to prove that it gets its props from a schema.
  plugins: [svelte(), vue()],
  // ESM with types, one entry per subpath export and the bin, and publint on the result. One file per
  // source module, so a bundler that takes one atom from an entry loads only the modules it needs.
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
    platform: "node",
    format: ["esm"],
    fixedExtension: true,
    dts: true,
    clean: true,
    publint: true,
    // Svelte compiles a component for the server or for the browser, with the Svelte the app has, so
    // `src/svelte/Nodes.svelte` ships as source next to the entry that imports it. Its own import of a
    // module moves to the built file.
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
    benchmark: {
      include: ["bench/**/*.bench.ts"],
    },
  },
  staged: {
    "*": "vp check --fix",
  },
  // A formatter puts a blank line under each glossary heading, which glosslint reads as a layout problem.
  // In a fixture or an example it moves a Comark closer into the list above it and shifts the lines
  // the tests name. docs/ is a Nuxt app with its own style, checked by its build and Vite Doctor.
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
