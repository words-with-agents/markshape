// Scenario 38 of SPEC.md: the issues of a project as Vite Doctor diagnostics.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { runProjectFixture, type Diagnostic } from "vite-doctor/testkit";
import { comark } from "../src/comark.ts";
import markshape from "../src/doctor.ts";
import * as m from "../src/index.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

const fixtures = join(import.meta.dirname, "fixtures");
const files = Object.fromEntries(
  ["faq.md", "marmot-ridge.md", "trail-guide.comark.md"].map((name) => [
    `docs/${name}`,
    readFileSync(join(fixtures, name), "utf8"),
  ]),
);

function rows(diagnostics: readonly Diagnostic[]) {
  return diagnostics.map(({ code, ruleId, file, range, message, suggestion, docs }) => ({
    code,
    ruleId,
    at: `${file.replace(/^.*\/docs\//, "docs/")}:${range?.line}:${range?.column}`,
    message,
    suggestion,
    docs,
  }));
}

describe("markshape/doctor", () => {
  test("reports each issue with its code, rule, place, fix and docs link", async () => {
    const result = await runProjectFixture({
      framework: "vite",
      extensions: [
        markshape({
          config: { blocks: [TrailCard], files: { "docs/marmot-ridge.md": TrailCard } },
        }),
      ],
      files,
    });

    expect(rows(result.diagnostics)).toEqual([
      {
        code: "MARKSHAPE0003",
        ruleId: "markshape/prop-unknown",
        at: "docs/marmot-ridge.md:1:1",
        message: 'trail-card "Marmot Ridge", stars: the block has no such prop.',
        suggestion: "Remove it, or use one of href, variant.",
        docs: "https://markshape.wordswithagents.com/guide/issues#prop-unknown",
      },
      {
        code: "MARKSHAPE0003",
        ruleId: "markshape/prop-unknown",
        at: "docs/trail-guide.comark.md:5:1",
        message: 'trail-card "Marmot Ridge", featured: the block has no such prop.',
        suggestion: "Remove it, or use one of href, variant.",
        docs: "https://markshape.wordswithagents.com/guide/issues#prop-unknown",
      },
      {
        code: "MARKSHAPE0003",
        ruleId: "markshape/prop-unknown",
        at: "docs/trail-guide.comark.md:5:1",
        message: 'trail-card "Marmot Ridge", stars: the block has no such prop.',
        suggestion: "Remove it, or use one of href, variant.",
        docs: "https://markshape.wordswithagents.com/guide/issues#prop-unknown",
      },
    ]);
    for (const report of result.diagnostics) {
      expect(report.severity).toBe("error");
      expect(report.sources).toEqual([
        `${report.file.replace(/^.*\/docs\//, "docs/")}:${report.range!.line}:${report.range!.column}`,
      ]);
    }
  });

  test("loads markshape.config.ts from the project root when it is given no config", async () => {
    const result = await runProjectFixture({
      framework: "vite",
      extensions: [markshape()],
      files: {
        "markshape.config.ts": [
          `import * as m from ${JSON.stringify(join(import.meta.dirname, "../src/index.ts"))};`,
          'const Hut = m.block("hut", { props: { beds: m.number() }, fragments: { title: m.heading() } });',
          "export default m.defineConfig({ blocks: [Hut] });",
        ].join("\n"),
        "docs/huts.md": '# Huts\n\n  ::hut{beds="many"}\n  ## Marmot hut\n  ::\n',
        "node_modules/x/README.md": "::hut\n::\n",
      },
    });

    expect(rows(result.diagnostics)).toEqual([
      {
        code: "MARKSHAPE0002",
        ruleId: "markshape/prop-invalid",
        at: "docs/huts.md:3:3",
        message: 'hut "Marmot hut", beds: "many" is not a number.',
        suggestion: "Write a number such as 8.",
        docs: "https://markshape.wordswithagents.com/guide/issues#prop-invalid",
      },
    ]);
  });

  test("reports nothing for a file with no issue", async () => {
    const result = await runProjectFixture({
      framework: "vite",
      extensions: [
        markshape({
          config: {
            files: {
              "docs/faq.md": m.block("faq", {
                sections: ["questions"],
                fragments: {
                  title: m.heading(m.text(), { depth: 1 }),
                  intro: m.paragraph(m.text()),
                  questions: m.array(
                    m.block("question", {
                      fragments: {
                        title: m.heading(m.text(), { depth: 2 }),
                        answer: m.richText(),
                      },
                    }),
                  ),
                },
              }),
            },
          },
        }),
      ],
      files,
    });

    expect(result.diagnostics).toEqual([]);
  });

  test("reads a Comark page as one block with `adapter`, and its fence once", async () => {
    const Hero = m.block("hero", { fragments: { title: m.heading(m.text(), { depth: 1 }) } });
    const Page = m.block("page", { props: { title: m.string() }, fragments: { hero: Hero } });
    const result = await runProjectFixture({
      framework: "vite",
      extensions: [
        markshape({
          config: { adapter: comark(), blocks: [Hero], files: { "docs/*.md": Page } },
        }),
      ],
      files: { "docs/index.md": "---\ntitle: Home\n---\n\n::hero\n## Plan the week\n::\n" },
    });

    expect(rows(result.diagnostics).map(({ at, message }) => [at, message])).toEqual([
      ["docs/index.md:5:1", 'page "Home", hero, title: the heading is level 2.'],
    ]);
  });

  test("the id of a check is the rule of its diagnostic", async () => {
    const Hut = m.block("hut", {
      props: {
        code: m.pipe(
          m.string(),
          m.regex(/^[A-Z]{3}$/, 'Write three capital letters, such as "MRH".', {
            id: "huts/code",
          }),
        ),
      },
    });
    const result = await runProjectFixture({
      framework: "vite",
      extensions: [markshape({ config: { blocks: [Hut] } })],
      files: { "docs/huts.md": '::hut{code="mrh"}\n::\n' },
    });

    expect(
      result.diagnostics.map(({ code, ruleId, suggestion }) => [code, ruleId, suggestion]),
    ).toEqual([["MARKSHAPE0018", "huts/code", 'Write three capital letters, such as "MRH".']]);
  });

  // Needs `pnpm build` first: the example's config imports the built `markshape/doctor`.
  test("the docs paste the diagnostic as vite-doctor prints it in examples/basic", () => {
    const example = join(import.meta.dirname, "../examples/basic");
    const { status, stdout } = spawnSync(
      process.execPath,
      [join(example, "node_modules/vite-doctor/dist/bin.mjs"), ".", "--config", "doctor.config.ts"],
      { cwd: example, encoding: "utf8", env: { PATH: process.env.PATH } },
    );
    const found = stdout.slice(stdout.indexOf("MARKSHAPE0011  "), stdout.indexOf("\nGraph"));

    expect(status).toBe(1);
    expect(found).toContain("rule: markshape/entry-separator");
    expect(
      readFileSync(
        join(import.meta.dirname, "../docs/content/integrations/vite-doctor.md"),
        "utf8",
      ),
    ).toContain(`$ npx vite-doctor . --config doctor.config.ts\n${found}`);
  });
});
