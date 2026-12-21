// The Vite Doctor extension: the issues the command line prints, as Doctor diagnostics.
import { relative, sep } from "node:path";
import {
  createRule,
  defineDoctorDiagnostics,
  defineDoctorExtension,
  defineRulePack,
  type RuleContext,
} from "vite-doctor/extension";
import { check, loadConfig, readConfig } from "./check.ts";
import type { Config } from "./config.ts";
import type { Report } from "./schema.ts";
import { titles } from "./vocabulary.ts";
import type { IssueCode } from "./types.ts";

export interface DoctorOptions {
  /** The schemas, or the path of the config to load. Default `markshape.config.ts` in the project root. */
  config?: Config | string;
  /** Markdown to check, relative to the project root. Default `**\/*.md`. */
  include?: string;
  /** Globs to skip. Default `node_modules` and `dist`. */
  exclude?: readonly string[];
}

// SAFETY: the keys of `titles` are exactly the issue codes.
const rules = (Object.keys(titles) as IssueCode[]).map((issue, index) => ({
  issue,
  code: `MARKSHAPE${String(index + 1).padStart(4, "0")}`,
  ruleId: `markshape/${issue}`,
}));

const diagnostics = defineDoctorDiagnostics(rules, {
  docsBase: (code) => {
    const rule = rules.find((entry) => entry.code === code);
    return rule && `https://markshape.wordswithagents.com/guide/issues#${rule.issue}`;
  },
});

/**
 * A Doctor Extension that checks the project's Markdown against its markshape schemas. Register it
 * in `doctor.config.ts` and run `vite-doctor . --config doctor.config.ts`.
 */
export default function markshape(options: DoctorOptions = {}) {
  const { config, include = "**/*.md", exclude = ["**/node_modules/**", "**/dist/**"] } = options;

  // Every rule reads the same report; the first one to run checks the files and indexes issues by code.
  const checkProject = (ctx: RuleContext): Promise<Map<IssueCode, Report["issues"]>> => {
    const key = `markshape:${ctx.project.root}`;
    const cached = ctx.cache.get<Promise<Map<IssueCode, Report["issues"]>>>(key);
    if (cached) return cached;
    const { root } = ctx.project;
    const files = ctx.fs
      .glob(include, { exclude })
      .map((file) => relative(root, file).split(sep).join("/"))
      .sort();
    const byCode = (async () => {
      const schemas =
        typeof config === "object"
          ? readConfig(config, "the config given to markshape()")
          : await loadConfig(root, config);
      const report = await check(schemas, files, root, (file) => ctx.fs.readText(file) ?? "");
      const grouped = new Map<IssueCode, Report["issues"]>();
      for (const found of report.issues) {
        let list = grouped.get(found.code);
        if (!list) {
          list = [];
          grouped.set(found.code, list);
        }
        list.push(found);
      }
      return grouped;
    })();
    ctx.cache.set(key, byCode);
    return byCode;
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
                const foundList = (await checkProject(ctx)).get(issue);
                if (!foundList) return;
                for (const found of foundList) {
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
                      // From the project root, as the command line prints a file.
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

/** An issue has a line and no column, so the range starts at the first character written on it. */
function rangeOf(ctx: RuleContext, file: string, line: number) {
  const lines = (ctx.fs.readText(file) ?? "").split("\n");
  const before = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
  const indent = Math.max((lines[line - 1] ?? "").search(/\S/), 0);
  return { start: before + indent, end: before + indent, line, column: indent + 1 };
}
