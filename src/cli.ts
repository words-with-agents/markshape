#!/usr/bin/env node
// `--version` and `--help` answer before anything else loads, so they stay fast; every other run imports the rest.
import { readFileSync } from "node:fs";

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

const argv = process.argv.slice(2);

if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
  process.stdout.write(usage);
} else {
  const pkg: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  if (typeof pkg !== "object" || pkg === null || !("version" in pkg)) {
    throw new Error("package.json has no version.");
  }
  const version = String(pkg.version);

  if (argv.length === 1 && argv[0] === "--version") {
    console.log(version);
  } else {
    const { main } = await import("./main.ts");
    process.exitCode = await main(argv, version, usage);
  }
}
