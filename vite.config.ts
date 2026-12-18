import { defineConfig, type UserConfig } from "vite-plus";

const config: UserConfig = defineConfig({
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
    },
    unbundle: true,
    platform: "node",
    format: ["esm"],
    fixedExtension: true,
    dts: true,
    clean: true,
    publint: true,
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
  staged: {
    "*": "vp check --fix",
  },
  // A formatter puts a blank line under each glossary heading, which glosslint reads as a layout problem.
  // In a fixture it moves a Comark closer into the list above it and shifts the lines the tests name.
  fmt: { ignorePatterns: ["**/dist/**", ".agents/glossary.md", "test/fixtures/**"] },
  lint: {
    ignorePatterns: ["**/dist/**"],
    options: { typeAware: true, typeCheck: false },
    overrides: [{ files: ["src/**"], rules: { "typescript/no-explicit-any": "error" } }],
  },
});

export default config;
