---
name: markshape
description: Use when you write or edit a Markdown component such as a `::name` Comark fence or a page with required front matter and sections, when a doc check fails with a markshape issue, when someone wants agent instructions for their blocks, or when a `SKILL.md` front matter needs checking.
---

# Check Markdown components with markshape

A project's `markshape.config.ts` holds one schema per Markdown component: `blocks` for `::name` fences in any file, `files` for whole files picked by a glob. Run the commands from the folder that holds it, with `npx markshape` when it isn't installed.

## Before you write a block

Run `markshape prompt <name>`, such as `markshape prompt trail-card`. It prints the block's props, its fragments in order with their limits, and one example that parses. `markshape prompt` alone prints every schema, and an unknown name lists the known ones.

## After you write or edit

Run `markshape "docs/**/*.md"` with the files you changed, or `markshape` for every `**/*.md`. Exit 0 means no issue, 1 means issues, 2 means it could not run and the `fix:` line says what to change.

One line per issue:

```text
error entry-separator docs/trails.md:5 trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".
```

- `entry-separator` is the issue code.
- `docs/trails.md:5` is the file and the line: the item or row in a whole file, the opening `::name` for a fence.
- The sentence names the block by its heading, the fragment and the item, what is wrong, then the fix.

Apply the fix the sentence names, in that file, and rerun the same command until it exits 0. Fix the Markdown, not the schema: the schema changes only when the user asks for a different component.

A fence that no schema names is not checked. `markshape --json` prints a `markshape/report@1` document whose `issues` carry `code`, `message`, `path`, `block`, `file` and `line`.

A project that runs Vite Doctor with `markshape/doctor` in its `doctor.config.ts` reports the same issues as `MARKSHAPE0001` to `MARKSHAPE0021`, one per issue code, with the rule `markshape/<issue code>`, the file and line, and the same fix. Fix them the same way.
