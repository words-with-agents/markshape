---
name: markshape
description: Use when you write or edit a Markdown component such as a `::name` Comark fence or a page with required front matter and sections, when a doc check fails with a markshape issue, when someone wants agent instructions for their blocks, or when a `SKILL.md` front matter needs checking.
---

# Check Markdown components with markshape

`markshape.config.ts` holds `blocks` (Comark fences) and `files` (whole files by glob). Run commands from the folder holding it (or with `npx markshape`).

- **Before writing:** run `markshape prompt <name>` (or `markshape prompt` for all schemas; an unknown name lists known ones).
- **After editing:** run `markshape "docs/**/*.md"` (or `markshape` for all `**/*.md`). Exit `0` = clean, `1` = issues, `2` = cannot run (follow `fix:`).

Each issue prints one line: `<level> <code> <file>:<line> <block> "<label>", <where>: <problem>. <fix>.` (exact item/row line in whole files, opening `::name` line for fences). Apply the fix in the Markdown—not the schema—and rerun until exit `0`.

Undeclared fences are ignored. Use `markshape --json` for `markshape/report@1` output. In Vite Doctor projects (`markshape/doctor`), the same issues appear as `MARKSHAPE0001`–`MARKSHAPE0021` (`markshape/<code>`); fix them the same way.
