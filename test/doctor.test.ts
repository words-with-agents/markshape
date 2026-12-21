import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { runProjectFixture } from "vite-doctor/testkit";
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

describe("markshape/doctor", () => {
  test("reports diagnostics with code, rule, location, fix, docs link, custom ruleId, and Comark whole pages", async () => {
    const res = await runProjectFixture({
      framework: "vite",
      extensions: [
        markshape({
          config: { blocks: [TrailCard], files: { "docs/marmot-ridge.md": TrailCard } },
        }),
      ],
      files,
    });
    expect(res.diagnostics.map(({ code, ruleId, range }) => [code, ruleId, range?.line])).toEqual([
      ["MARKSHAPE0003", "markshape/prop-unknown", 1],
      ["MARKSHAPE0003", "markshape/prop-unknown", 5],
      ["MARKSHAPE0003", "markshape/prop-unknown", 5],
    ]);
    expect(res.diagnostics[0]?.docs).toBe(
      "https://markshape.wordswithagents.com/guide/issues#prop-unknown",
    );

    const Hero = m.block("hero", {
      props: { code: m.pipe(m.string(), m.regex(/^[A-Z]+$/, "Caps.", { id: "huts/code" })) },
    });
    const Page = m.block("page", { props: { title: m.string() }, fragments: { hero: Hero } });
    const comarkRes = await runProjectFixture({
      framework: "vite",
      extensions: [
        markshape({ config: { adapter: comark(), blocks: [Hero], files: { "docs/*.md": Page } } }),
      ],
      files: { "docs/index.md": '---\ntitle: Home\n---\n\n::hero{code="ab"}\n::\n' },
    });
    expect(comarkRes.diagnostics.map(({ code, ruleId }) => [code, ruleId])).toEqual([
      ["MARKSHAPE0018", "huts/code"],
    ]);
  });

  test("loads markshape.config.ts from project root and matches pasted docs output in examples/basic", async () => {
    const fromRoot = await runProjectFixture({
      framework: "vite",
      extensions: [markshape()],
      files: {
        "markshape.config.ts": [
          `import * as m from ${JSON.stringify(join(import.meta.dirname, "../src/index.ts"))};`,
          'export default m.defineConfig({ blocks: [m.block("hut", { props: { beds: m.number() } })] });',
        ].join("\n"),
        "docs/huts.md": '# Huts\n\n  ::hut{beds="many"}\n  ::\n',
      },
    });
    expect(fromRoot.diagnostics[0]).toMatchObject({
      code: "MARKSHAPE0002",
      range: { line: 3, column: 3 },
    });

    const example = join(import.meta.dirname, "../examples/basic");
    const { status, stdout } = spawnSync(
      process.execPath,
      [join(example, "node_modules/vite-doctor/dist/bin.mjs"), ".", "--config", "doctor.config.ts"],
      { cwd: example, encoding: "utf8", env: { PATH: process.env.PATH } },
    );
    const found = stdout.slice(stdout.indexOf("MARKSHAPE0011  "), stdout.indexOf("\nGraph"));
    expect(status).toBe(1);
    expect(
      readFileSync(
        join(import.meta.dirname, "../docs/content/integrations/vite-doctor.md"),
        "utf8",
      ),
    ).toContain(`$ npx vite-doctor . --config doctor.config.ts\n${found}`);
  });
});
