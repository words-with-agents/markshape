// The shape of the CLI's `--json` output. Types only, plus the id a reader checks before it trusts a field.
import type { Issue } from "./types.ts";

/** The `schema` of a report; the number changes only when a field changes meaning or goes away. */
export const REPORT_SCHEMA = "markshape/report@1";

export interface Report {
  schema: typeof REPORT_SCHEMA;
  /** Files read. */
  files: number;
  /** Blocks checked against a schema. */
  blocks: number;
  issues: (Issue & { file: string })[];
}
