# Structure of the docs

Each page under `docs/content/` has one job: 250–2,300 words, every sample/output asserted in `test/docs.test.ts` (or `test/example.test.ts` / `test/doctor.test.ts`), facts stated once and linked elsewhere, ending with `## Next` and three links.

| Page | Group | Holds |
| --- | --- | --- |
| `index.md` | home | Hero, agent prompt, install line, sample issue, six feature cards. |
| `guide/index.md` | Start | Problem, trail card schema, value overview, comparison with MDX/Markdoc/validators. |
| `guide/installation.md` | Start | Install, write schema, check block, fix issue. |
| `guide/agents.md` | Start | Agent prompt, `prompt()`, check script, CLI and skill loop. |
| `guide/schemas.md` | Concepts | Blocks, props, fragments, claiming rule, variants, nested blocks, block checks, editor labels, `frontmatter`. |
| `guide/renderers.md` | Tasks | `InferOutput`, Vue `propsOf`, React/Svelte `Props`, `Nodes` with `components`. |
| `guide/prompt.md` | Tasks | `prompt()`, `example`, `only`, `adapter`, variants. |
| `guide/writing.md` | Tasks | `write`, non-string props, Markdown adapter, `stringify`. |
| `guide/streaming.md` | Tasks | `partial` on `read` and `safeParse`, `pending`, stream table. |
| `guide/standard-schema.md` | Tasks | Standard Schema, Valibot/Zod props, `toJsonSchema`, Block Description. |
| `guide/atoms.md` | Lookup | Scalars, parts, fragments, wrappers, actions. |
| `guide/migration.md` | Lookup | 0.2→0.3 and 0.0.1→now migration tables. |
| `guide/issues.md` | Lookup | Result shape, issue fields, message format, all 21 codes, order and hints. |
| `integrations/comark.md` | Integrations | `comark().read`, tree, nested fences, `whole`, bound/unsafe props, `from(node)`, highlighted code, loose text. |
| `integrations/markdown.md` | Integrations | Whole files, lines, `fromMdast`, `sections`, writing. |
| `integrations/frontmatter.md` | Integrations | `m.frontmatter` on `SKILL.md`, loose keys. |
| `integrations/comark-ui.md` | Integrations | Mapping comark-ui readers to schemas, custom rules/sentences. |
| `integrations/cli.md` | Integrations | CLI commands, config, lines, JSON report, `prompt`, exit codes, skill. |
| `integrations/generative-ui.md` | Integrations | `markshape/json-render` and `markshape/openui`. |
| `integrations/vite-doctor.md` | Integrations | `markshape/doctor`, diagnostics, custom check ids, options, `MARKSHAPE0001`–`0021`. |
