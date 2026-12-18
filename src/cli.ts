#!/usr/bin/env node
// `--version` answers before anything else loads, so it stays fast.
import { readFileSync } from "node:fs";

const argv = process.argv.slice(2);

if (argv.length === 1 && argv[0] === "--version") {
  const pkg: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  if (typeof pkg !== "object" || pkg === null || !("version" in pkg)) {
    throw new Error("package.json has no version.");
  }
  console.log(String(pkg.version));
} else {
  // SPEC.md describes the commands; none of them is written yet, and exit 2 is "cannot run".
  console.error("markshape: the command line is not built yet. SPEC.md describes it.");
  process.exitCode = 2;
}
