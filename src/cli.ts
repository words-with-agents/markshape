#!/usr/bin/env node
// `--version` answers before anything else loads, so it stays fast; every other run imports the rest.
import { readFileSync } from "node:fs";

const argv = process.argv.slice(2);
// SAFETY: ../package.json is this package's manifest and always declares a string version.
const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

if (argv.length === 1 && argv[0] === "--version") {
  console.log(version);
} else {
  const { main } = await import("./main.ts");
  process.exitCode = await main(argv, version);
}
