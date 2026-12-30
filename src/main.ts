// The command line behind `src/cli.ts`, loaded only when the run needs more than `--version` or `--help`.
import { parseArgs } from "node:util";
import { createOut, readerFlags, type Renderer } from "readerly";
import { cannotRun, check, findFiles, loadConfig, type Loaded } from "./check.ts";
import { plural } from "./issues.ts";
import { REPORT_SCHEMA } from "./schema.ts";

const PROMPT_SCHEMA = "markshape/prompt@1";
const options = {
  config: { type: "string" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean" },
} as const;

/** `--json` prints markshape's own document, or readerly's failure document. */
const json: Renderer = {
  render: ({ failure: failed, result, schema }) => ({
    stdout: `${JSON.stringify(failed ? { schema, status: failed.status, error: failed.error } : result, null, 2)}\n`,
  }),
};

/** The instructions for the named schemas, or for every schema of the config. */
async function instructions(config: Loaded, names: readonly string[]): Promise<string> {
  // A fence is written with its colons; a whole file or a section is plain Markdown.
  const all = [
    ...config.blocks.map((schema) => ({ schema, wholeFile: false })),
    ...config.files.map(({ schema }) => ({ schema, wholeFile: true })),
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
  const selected = all.filter(({ schema }) => names.length === 0 || names.includes(schema.name));
  const [{ prompt }, markdown] = await Promise.all([
    import("./prompt.ts"),
    selected.some((entry) => entry.wholeFile)
      ? import("./markdown.ts").then((mod) => mod.markdown)
      : Promise.resolve(undefined),
  ]);
  try {
    return selected
      .map(({ schema, wholeFile }) =>
        prompt(
          [schema],
          wholeFile && markdown ? { adapter: markdown({ name: schema.name }) } : undefined,
        ),
      )
      .join("\n\n");
  } catch (error) {
    // `prompt` refuses an example that does not parse, and its message names the schema.
    if (!(error instanceof TypeError)) throw error;
    throw cannotRun("config", error.message, `Fix that example in ${config.path}.`);
  }
}

/** Runs one invocation and returns its exit code: 0 no issue, 1 issues, 2 cannot run. */
export async function main(
  argv: readonly string[],
  version: string,
  usage: string,
): Promise<number> {
  const { rest } = readerFlags(argv);
  let parsed:
    | ReturnType<
        typeof parseArgs<{ options: typeof options; allowPositionals: true; strict: true }>
      >
    | undefined;
  let parseError: unknown;
  try {
    parsed = parseArgs({ args: rest, options, allowPositionals: true, strict: true });
  } catch (error) {
    parseError = error;
  }
  if (parsed?.values.help) {
    process.stdout.write(usage);
    return 0;
  }
  // `src/cli.ts` answers a lone `--version`; this one comes with another flag, such as `--json`.
  if (parsed?.values.version) {
    process.stdout.write(`${version}\n`);
    return 0;
  }
  const command = parsed?.positionals[0] === "prompt" ? "prompt" : undefined;
  const out = createOut<object>({
    tool: "markshape",
    ...(command !== undefined && { command }),
    version,
    schema: command === "prompt" ? PROMPT_SCHEMA : REPORT_SCHEMA,
    argv,
    renderers: { json },
  });
  try {
    if (parseError !== undefined || !parsed) {
      throw cannotRun(
        "usage",
        parseError instanceof Error ? parseError.message : String(parseError),
        "Run markshape --help for the options.",
      );
    }
    const cwd = process.cwd();
    const config = await loadConfig(cwd, parsed.values.config, argv.length === 0);
    if (command === "prompt") {
      const text = await instructions(config, parsed.positionals.slice(1));
      out.set({ schema: PROMPT_SCHEMA, prompt: text });
      out.write(`${text}\n`);
      return out.end();
    }
    const globs = parsed.positionals.length === 0 ? ["**/*.md"] : parsed.positionals;
    const report = await check(config, findFiles(cwd, globs), cwd);
    out.set(report);
    for (const { code, message, file, line } of report.issues) {
      out.error({ code, message, file, ...(line !== undefined && { line }) });
    }
    return out.end({
      summary: `in ${plural(report.files, "file")}, ${plural(report.blocks, "block")}`,
    });
  } catch (error) {
    return out.fail(error);
  }
}
