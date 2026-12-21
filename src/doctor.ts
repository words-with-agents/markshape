// The Vite Doctor extension: the issues the command line prints, as Doctor diagnostics.
import { relative, sep } from "node:path";
import type { RuleContext } from "vite-doctor/extension";
import {
  createRule,
  defineDoctorDiagnostics,
  defineDoctorExtension,
  defineRulePack,
} from "vite-doctor/extension";
import { check, loadConfig, readConfig } from "./check.ts";
import type { Config } from "./config.ts";
import type { Report } from "./schema.ts";
import type { IssueCode } from "./types.ts";

export interface DoctorOptions {
  config?: Config | string;
  include?: string;
  exclude?: readonly string[];
}

// A code's number is its place here, and a suppression or a baseline names it: add a new code at
// the end, and leave a retired one where it is.
const titles: Record<IssueCode, string> = {
  "prop-missing": "A required prop is missing",
  "prop-invalid": "A prop has the wrong kind of value",
  "prop-unknown": "The schema has no such prop",
  "prop-unbound": "A bound prop points at no value",
  "prop-unsafe": "A prop has an unsafe value",
  "prop-literal": "A bound prop is written as a value",
  "fragment-missing": "A required fragment is missing",
  "fragment-invalid": "A fragment does not fit its schema",
  "content-unexpected": "Content fits no fragment",
  "block-unknown": "A nested block is not one the block takes",
  "entry-separator": "An entry has no separator",
  "too-short": "A value is too short",
  "too-long": "A value is too long",
  "too-many-words": "A value has too many words",
  "not-integer": "A number is not whole",
  "too-small": "A number is too small",
  "too-large": "A number is too large",
  regex: "A value does not match its pattern",
  url: "A value is not a usable link",
  check: "A check of the schema failed",
  "variant-unknown": "A prop matches no variant",
};

// SAFETY: the keys of `titles` are exactly the issue codes.
const rules = (Object.keys(titles) as IssueCode[]).map((issue, index) => ({
  issue,
  code: `MARKSHAPE${String(index + 1).padStart(4, "0")}`,
  ruleId: `markshape/${issue}`,
}));

const diagnostics = defineDoctorDiagnostics(
  rules.map(({ code, ruleId }) => ({ code, ruleId })),
  {
    docsBase: (code) => {
      const rule = rules.find((entry) => entry.code === code);
      return rule && `https://markshape.wordswithagents.com/guide/issues#${rule.issue}`;
    },
  },
);

export default function markshape(options: DoctorOptions = {}) {
  const { config, include = "**/*.md", exclude = ["**/node_modules/**", "**/dist/**"] } = options;

  // Every rule reads the same report; the first one to run checks the files.
  const checkProject = (ctx: RuleContext): Promise<Report> => {
    const key = `markshape:${ctx.project.root}`;
    let report = ctx.cache.get<Promise<Report>>(key);
    if (!report) {
      const { root } = ctx.project;
      const files = ctx.fs
        .glob(include, { exclude })
        .map((file) => relative(root, file).split(sep).join("/"))
        .sort();
      const loaded =
        typeof config === "object"
          ? Promise.resolve().then(() => readConfig(config, "the config given to markshape()"))
          : loadConfig(root, config);
      report = loaded.then((schemas) =>
        check(schemas, files, root, (file) => ctx.fs.readText(file) ?? ""),
      );
      ctx.cache.set(key, report);
    }
    return report;
  };

  return defineDoctorExtension({
    name: "markshape",
    rulePacks: [
      defineRulePack({
        name: "markshape",
        version: "1.0.0",
        rules: rules.map(({ issue, code, ruleId }) =>
          createRule({
            meta: {
              id: ruleId,
              title: titles[issue],
              category: "content",
              severity: "error",
              confidence: "proven",
              execution: "manifest",
              // The result depends on the schemas of the config, which the rule imports instead of reading.
              cacheScope: "none",
            },
            create: (ctx) => ({
              async onProjectEnd() {
                const report = await checkProject(ctx);
                for (const found of report.issues) {
                  if (found.code !== issue) continue;
                  const file = `${ctx.project.root}/${found.file}`;
                  const range =
                    found.line === undefined ? undefined : rangeOf(ctx, file, found.line);
                  const why =
                    found.problem !== "" && found.fix !== undefined
                      ? found.message.slice(0, -found.fix.length - 1)
                      : found.message;
                  ctx.report(
                    diagnostics.diagnostics[code]!({
                      why,
                      fix: found.fix ?? "",
                      sources: [range ? `${found.file}:${range.line}:${range.column}` : found.file],
                    }),
                    {
                      file,
                      ...(range && { range }),
                      ...(found.rule !== undefined && { ruleId: found.rule }),
                    },
                  );
                }
              },
            }),
          }),
        ),
        diagnostics,
        presets: { recommended: rules.map(({ ruleId }) => ruleId) },
      }),
    ],
  });
}

function rangeOf(ctx: RuleContext, file: string, line: number) {
  const lines = (ctx.fs.readText(file) ?? "").split("\n");
  const before = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
  const indent = Math.max((lines[line - 1] ?? "").search(/\S/), 0);
  return { start: before + indent, end: before + indent, line, column: indent + 1 };
}
