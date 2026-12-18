# markshape

markshape lets the author of a Markdown component describe it once: one schema checks the Markdown (Comark fences, plain Markdown files, front matter), types the Vue, React or Svelte props, writes the agent instructions and writes Markdown back from data. `SPEC.md` is the contract: the signatures, the neutral node model and the numbered scenarios with the test file that proves each. The core is built. The adapter and renderer entries still export types only, and the bin answers `--version` and nothing else.

## Entries

- `markshape` (`src/index.ts`): the core: atoms, `block`, `safeParse`, `write`, `library`.
- `markshape/comark` (`src/comark.ts`): the adapter for Comark fences.
- `markshape/markdown` (`src/markdown.ts`): the adapter for plain Markdown files and heading sections.
- `markshape/vue`, `markshape/react`, `markshape/svelte` (`src/vue.ts`, `src/react.ts`, `src/svelte.ts`): the `Nodes` component and `Props<T>`.
- `markshape/schema` (`src/schema.ts`): the shape of the CLI's `--json` output.
- `markshape` bin (`src/cli.ts`): the command line, built to `dist/cli.mjs`.

`src/types.ts` holds the node model, `Block`, `Adapter`, `Issue` and `Result`. Every entry imports them from there.

## Rules

- The core (`src/index.ts` and what it imports) imports no Markdown parser, no `comark` and no framework. Only an adapter or a renderer entry does, so a page that validates one block does not load a parser. Scenario 19 of `SPEC.md` names the test, `test/package.test.ts`.
- Atoms are small functions that return frozen plain objects: no classes and no chained methods, as in Valibot. `prompt`, `write` and `toJsonSchema` read a schema as data, so an atom that hides an option in a closure breaks all three.
- `safeParse` never throws and keeps every valid fragment. A new failure is an `Issue` with a code from `IssueCode` and one sentence that names the fix.
- A change to `SPEC.md`'s Shape and the code it describes go in the same commit.
- Exported names and signatures stay stable; a change to one is a breaking change.

## Easy to break

- The public API is the entries in `vite.config.ts` (`pack.entry`). A new subpath needs an entry there, an `exports` entry in `package.json` and a line in `knip.jsonc`; `test/package.test.ts` fails when the first two differ.
- `pnpm lint:words` checks `README.md` only. The unit that adds `docs/` adds `docs/content` to it, `docs` to `pnpm-workspace.yaml` and `knip.jsonc`, and the `fmt` and `lint` ignores to `vite.config.ts`.
- `src/svelte/Nodes.svelte` is not compiled: a plugin in `pack.plugins` copies it to `dist/svelte/` and points its `.ts` imports at the built `.mjs` files. It is plain JavaScript, because the app that compiles it does not see `src/types.ts`.
- The core and the renderers run in a browser, although `pack.platform` is `node` (the `neutral` platform cannot resolve the bin's `node:` imports). `src/cli.ts` and what only it imports are the one place for `node:` modules.

## Quick checks

| Change                        | Command                               |
| ----------------------------- | ------------------------------------- |
| One module                    | `pnpm test run test/<module>.test.ts` |
| Lint and format changed files | `vp check --fix <files>`              |
| Lint, format, types and words | `pnpm check`                          |
| Unused files and exports      | `pnpm knip`                           |
| Everything before a PR        | `pnpm ready`                          |
| Vite Doctor, strict           | `pnpm check:doctor`                   |

## Conventions

- Comments say why, never what.
- A `catch` that swallows an error says why in one line.
- A fallback needs a caller that produces that input.
- If a change contradicts a statement in a doc, fix that statement in the same commit. Docs describe the current state.
- Product terms live in `.agents/glossary.md`; use its words in code, docs and messages.
- PR titles are conventional commits (`type(scope): summary`, lowercase after the colon), because the squash merge lands the title on main and uppt builds the changelog from it.
