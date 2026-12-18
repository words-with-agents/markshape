// The command line behind `src/cli.ts`, loaded only when the run needs more than `--version`.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createOut, readerFlags, type Renderer } from "readerly";
import { cannotRun, check, findFiles, loadConfig, type Loaded } from "./check.ts";
import { markdown } from "./markdown.ts";
import { library } from "./prompt.ts";
import { REPORT_SCHEMA } from "./schema.ts";

const usage = `markshape: checks Markdown against the schemas in markshape.config.ts, and prints the instructions an agent reads before it writes a block.

Usage:
  markshape [...globs]         check the Comark fences and whole files the globs match
                               (default "**/*.md"); exits 1 when it finds an issue
  markshape prompt [...names]  print the instructions for those schemas, or for every one

Options:
  --config <path>  the config to load (default markshape.config.ts in this folder)
  --json           print the markshape/report@1 document
  --version        print the version
`;

const PROMPT_SCHEMA = "markshape/prompt@1";

const options = {
  config: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

/** `--json` prints markshape's own document, or readerly's failure document. */
const json: Renderer = {
  render: ({ failure: failed, result, schema }) => ({
    stdout: `${JSON.stringify(failed ? { schema, status: failed.status, error: failed.error } : result, null, 2)}\n`,
  }),
};

function version(): string {
  const pkg: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  if (typeof pkg !== "object" || pkg === null || !("version" in pkg)) {
    throw new Error("package.json has no version.");
  }
  return String(pkg.version);
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** The instructions for the named schemas, or for every schema of the config. */
function instructions(config: Loaded, names: readonly string[]): string {
  // A fence is written with its colons; a whole file or a section is plain Markdown.
  const all = [
    ...config.blocks.map((schema) => ({ schema, adapter: undefined })),
    ...config.files.map(({ schema, split }) => ({
      schema,
      adapter: markdown({ name: schema.name, ...(split && { split }) }),
    })),
  ];
  const known = [...new Set(all.map(({ schema }) => schema.name))];
  const unknown = names.filter((name) => !known.includes(name));
  if (unknown.length > 0) {
    throw cannotRun(
      "usage",
      `${config.path} has no schema named ${unknown.join(", ")}.`,
      `Pass one of: ${known.join(", ")}.`,
    );
  }
  try {
    return all
      .filter(({ schema }) => names.length === 0 || names.includes(schema.name))
      .map(({ schema, adapter }) => library([schema]).prompt(adapter && { adapter }))
      .join("\n\n");
  } catch (error) {
    // `library` refuses an example that does not parse, and its message names the schema.
    if (!(error instanceof TypeError)) throw error;
    throw cannotRun("config", error.message, `Fix that example in ${config.path}.`);
  }
}

/** Runs one invocation and returns its exit code: 0 no issue, 1 issues, 2 cannot run. */
export async function main(argv: readonly string[]): Promise<number> {
  const { rest } = readerFlags(argv);
  let parsed: ReturnType<typeof parse> | undefined;
  let parseError: unknown;
  try {
    parsed = parse(rest);
  } catch (error) {
    parseError = error;
  }
  if (parsed?.values.help) {
    process.stdout.write(usage);
    return 0;
  }
  const command = parsed?.positionals[0] === "prompt" ? "prompt" : undefined;

  const out = createOut<object>({
    tool: "markshape",
    ...(command === undefined ? {} : { command }),
    version: version(),
    schema: command === "prompt" ? PROMPT_SCHEMA : REPORT_SCHEMA,
    argv,
    renderers: { json },
  });
  try {
    if (parseError !== undefined || parsed === undefined) {
      throw cannotRun(
        "usage",
        parseError instanceof Error ? parseError.message : String(parseError),
        "Run markshape --help for the options.",
      );
    }
    const cwd = process.cwd();
    const config = await loadConfig(cwd, parsed.values.config);
    if (command === "prompt") {
      const names = parsed.positionals.slice(1);
      const text = instructions(config, names);
      out.set({ schema: PROMPT_SCHEMA, prompt: text });
      out.write(`${text}\n`);
      return out.end();
    }
    const globs = parsed.positionals.length === 0 ? ["**/*.md"] : parsed.positionals;
    const report = await check(config, findFiles(cwd, globs), cwd);
    out.set(report);
    for (const { code, message, file, line } of report.issues) {
      out.error({ code, message, file, ...(line === undefined ? {} : { line }) });
    }
    return out.end({
      summary: `in ${plural(report.files, "file")}, ${plural(report.blocks, "block")}`,
    });
  } catch (error) {
    return out.fail(error);
  }
}

function parse(args: string[]) {
  return parseArgs({ args, options, allowPositionals: true, strict: true });
}
