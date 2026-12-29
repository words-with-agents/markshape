# markshape

markshape lets the author of a Markdown component describe it once: one schema checks the Markdown (Comark fences, plain Markdown files, front matter), types the Vue, React or Svelte props, writes the agent instructions and writes Markdown back from data. `SPEC.md` is the contract: the signatures, Comark's tuple tree as the node model and the numbered scenarios with the test file that proves each. The core, the two adapters and the three renderers are built and tested together in `test/e2e.test.ts`. The bin checks files against `markshape.config.ts` and prints agent instructions; `src/schema.ts` holds the type of its `--json` output, and `skills/markshape/SKILL.md` is the skill agents load to run it.

## Entries

- `markshape` (`src/index.ts`): the core: atoms (`src/atoms.ts`), `block` (`src/block.ts`), `safeParse` (`src/parse.ts`), `write` (`src/write.ts`), `stringify` (`src/stringify.ts`), `prompt` (`src/prompt.ts`), `toJsonSchema` (`src/json-schema.ts`).
- `markshape/comark` (`src/comark.ts`): the adapter for Comark fences. Its `read` is asynchronous, because Comark's parser is.
- `markshape/markdown` (`src/markdown.ts`): the adapter for plain Markdown files and heading sections, on mdast and `yaml`. `fromMdast` is its mdast layer: a layer is a function `(tree, options?) => Node[]` into Comark's tree, one per AST. `toMdast` and a ProseMirror layer are not built.
- `markshape/vue`, `markshape/react`, `markshape/svelte` (`src/vue.ts`, `src/react.ts`, `src/svelte.ts`): the `Nodes` component and `Props<T>`. All three draw through `src/draw.ts`; Svelte's component is `src/svelte/Nodes.svelte`. `markshape/vue` also has `propsOf`, the props of a single-file component built from a schema.
- `markshape/schema` (`src/schema.ts`): the shape of the CLI's `--json` output.
- `markshape/doctor` (`src/doctor.ts`): the Vite Doctor extension. It loads the config and checks the files with `src/check.ts`, as the bin does, and reads them through Doctor's file system. The number of a `MARKSHAPE` code is the place of its issue code in `titles`, so a new one goes at the end.
- `markshape/json-render` and `markshape/openui` (`src/json-render.ts`, `src/openui.ts`): a catalog or library from block schemas, and an adapter that reads a spec or a program as blocks. Both build on `src/genui.ts` and `toJsonSchema`, read the formats as plain data and load no package of those libraries.
- `markshape` bin (`src/cli.ts`): the command line, built to `dist/cli.mjs`. `src/main.ts` reads the arguments and prints through readerly; `src/check.ts` loads the config, finds the files and builds the report.

`src/types.ts` holds the node model (`Node = string | Element | Comment`, tuples as in `comark`), `Block`, `Adapter`, `Issue` and `Result`; `src/issues.ts` builds the sentence of an issue from its parts. Every entry imports them from there.

## Rules

- The core (`src/index.ts` and what it imports) imports no Markdown parser, no `comark` and no framework. Only an adapter or a renderer entry does, so a page that validates one block does not load a parser. Scenario 19 of `SPEC.md` names the test, `test/package.test.ts`.
- Atoms are small functions that return frozen plain objects: no classes and no chained methods, as in Valibot. `prompt`, `write` and `toJsonSchema` read a schema as data, so an atom that hides an option in a closure breaks all three.
- `safeParse` never throws and keeps every valid fragment. A new failure is an `Issue` with a code from `IssueCode` and one sentence that names the fix.
- A change to `SPEC.md`'s Shape and the code it describes go in the same commit.
- Exported names and signatures stay stable; a change to one is a breaking change.

## Easy to break

- The public API is the entries in `vite.config.ts` (`pack.entry`). A new subpath needs an entry there, an `exports` entry in `package.json` and a line in `knip.jsonc`; `test/package.test.ts` fails when the first two differ.
- `docs/` is the docs site, the private workspace package `markshape-docs` on ViteHub Docs. `vite.config.ts` keeps it out of `fmt` and `lint`, `pnpm lint:words` reads `README.md` and `docs/content`, and `docs/STRUCTURE.md` lists every page with its job.
- Doctor reads `docs/.nuxt/doctor.manifest.json`. When it says the manifest is stale and ends as `incomplete`, run `pnpm --filter markshape-docs exec nuxt prepare` and run it again.
- Every sample and output on a docs page or in the README is asserted in `test/docs.test.ts`. Change the test first when a message or an output changes, then paste the new text into the page.
- `src/svelte/Nodes.svelte` is not compiled: a plugin in `pack.plugins` copies it to `dist/svelte/` and points its `.ts` imports at the built `.mjs` files. It is plain JavaScript, because the app that compiles it does not see `src/types.ts`.
- The core and the renderers run in a browser, although `pack.platform` is `node` (the `neutral` platform cannot resolve the bin's `node:` imports). `src/cli.ts`, `src/doctor.ts` and what only they import (`src/main.ts`, `src/check.ts`) are the one place for `node:` modules and for `readerly`.

- A Vue single-file component cannot take a type from `InferOutput` in `defineProps<T>()`: its compiler reads the syntax of a type and resolves no conditional type. `test/vue.test.ts` pins that error and compiles `defineProps(propsOf(TrailCard))`, and `test/fixtures/DocsTrailCard.vue` is the sample of the docs, compiled by `@vitejs/plugin-vue` in `vite.config.ts`. Do not document `defineProps<Trail>()`.
- `src/stringify.ts` and `src/attrs.ts` are in the core's import graph, because `write` prints its default fence with `stringify`. An import of `comark`, mdast or `yaml` in either puts a parser in every page; `test/package.test.ts` then fails on `src/` and on `dist/index.mjs`.
- `test/package.test.ts` reads `dist/index.mjs`, and `test/cli.test.ts` and `test/example.test.ts` run `dist/cli.mjs`, so `pnpm test` alone fails on a checkout that was never built and passes on stale output after a change to `src/`. `pnpm ready` builds first.
- `test/example.test.ts` pins the exact output of the bin in `examples/basic`, which the README and the docs paste. A change to a message, to readerly or to that example changes those pages too. Its last test reads `README.md`, `docs/content/integrations/cli.md` and `docs/content/guide/agents.md` and fails when a pasted output differs. `examples/basic` is a workspace package, so its `markshape` is this checkout.
- "Cannot run" is exit 2. readerly gives a `config` failure exit 1, so every such failure goes through `cannotRun` in `src/check.ts`.
- `markdown()` parses the body of a file only when `children` is first read if `whole` is a front matter schema, because parsing it is nearly all of the time a check takes. Code that spreads, copies or walks such a block before it has an issue brings that time back.
- `Adapter.read` returns `Block[] | Promise<Block[]>`. Code that takes any adapter awaits it; only `markdown()` is typed as synchronous.
- An item's children are block nodes: its text is in a paragraph, and a nested list sits beside it. Read an item, a cell, a heading or a paragraph through `inlineOf` in `src/nodes.ts`, never through the tuple's children directly. `write` builds its items the same way.
- A core test that builds nodes by hand proves nothing about what a parser gives. A change to what the core reads needs a case in `test/e2e.test.ts`, which goes through the real adapters.
- `Issue.message` is built from `label`, `where`, `problem` and `fix` in `src/issues.ts`. A new failure fills those fields and never writes `message` itself, or a consumer that builds its own sentence prints something else.
- A check on a block (`pipe(block(…), check(…))`) reads the output through a `Proxy` in `runChecks` of `src/parse.ts`, which throws `UNREAD` when the check reads a key that has an issue; the check is then left out. `guard` wraps each nested block's output the same way, with the keys `refused` holds for it, and an issue from inside a nested block is in `deep`, so it does not refuse the parent's key. All the others run, and an error of a check's own is a `check` issue from `act`, never a throw. A shape of a variant carries its own checks in `Shape.pipe`, which `runChecks` runs before the block's and only for the shape that was read. `pipe` has one signature for atoms, blocks and shapes: a second overload would give the parameter of an inline `check` the type of the overload that failed. A check that destructures its argument reads every key it names at once, so one that must answer from the first key takes the whole value, as the unified diff check does in `test/consumers.test.ts`. One that reads a value another check guards must test for it itself, as `named` does there.
- A node is its own source: there is no `sourceOf`. `nodesOf` in `src/parse.ts` and `blockOf` in `src/nodes.ts` use a `WeakMap` keyed by the object. A copy of an output (`structuredClone`) has no nodes, and a copy of an element has no block, so `componentOf` reads its attrs as written. `soundNodes` therefore returns a sound node as it is and copies only one it has to repair.
- `draw` in `src/draw.ts` keeps the drawing of a top-level node by its identity, and React, Vue and Svelte skip a drawing they get again. What a drawing reads from outside the node's own tuple has to be compared in `holds` or end `trace.keep`, or a change to it never reaches the page. `src/vue.ts` gives Vue a mounted vnode again only up to the first node whose type or key changed; after it Vue could patch that vnode against another one.
- A node has no `type`, `value`, `children` or `line`. Use `typeOf`, `childrenOf` and `lineOf` from `src/nodes.ts`; the line is `attrs.$.start`, which only the mdast layer writes. `$` holds notes (`html`, `block`, `written`, `start`) and is never printed or rendered. Raw attrs keep `:key` bindings; a component's resolved props come from `componentOf`.
- `readNested` links each nested finding to the parent's part of its path. Only the outer `readBlock` joins those parts and builds each final issue, after sorting and partial reads.
- `readProps` in `src/parse.ts` collects the issues of each prop under its key and sorts them by `Block.written`, else by the order of `Block.props`. An issue pushed to `report` directly from there lands before every prop.
- Comark's parser removes a bound value it refuses, so `read` in `src/comark.ts` adds the plugin `noteBindings`, which copies every attribute to the element's `$.written` before Comark's `security` plugin runs. `props` reports a noted attribute the tree no longer has as `Block.unsafe`, and takes the source order of `Block.written` from the same note. A parser built without that plugin, or a node from another parser handed to `from`, leaves no trace of it.
- `growingBody` in `src/markdown.ts` cuts a partial body only after a blank line that follows a node outside `LEAKS`. micromark carries state past any other break, so a cut there gives other nodes than a whole read; the cases are in `test/markdown.test.ts`.
- `read` parses with `autoUnwrap: false`. With Comark's default, a block inside the only line of its parent cannot be told from a nested block; `test/stringify.test.ts` fails on it.
- A `partial` read gives Comark only what follows the last settled fence or heading, because Comark parses a whole source again when its tail holds a `#`. `settleUpTo` in `src/comark.ts` proves each settled part with a marker fence after it. An end that later text can change (a list, a quote, a paragraph, a source with `]:`) must not settle.
- The type of a failed output comes from the third parameter of `Schema`, `Atom`, `Fragment` and `BlockSchema`, which only `array`, `block` and `optional` of a block schema set. A wrapper that takes an atom and returns one must pass it on, as `optional` does, or `InferFailed` loses the nested block.
- `openui()` and `jsonRender()` keep a `Progress` between partial reads: what the finished lines say, and the blocks of it. Only a finished line changes it; the last line is applied to a copy, because text after it can undo it. Blocks leave through `blocksOf`, which gives each result its own nodes and preserves Markdown IDs, and `toBlocks` copies the values it takes from a spec, which later patches change in place.
- `test/consumers.test.ts` holds schemas for comark-ui's `diff`, `chart` and `screenshot` and reads fences from their docs. The port itself lives in comark-ui; a change that breaks this file breaks that port.
- `test/fixtures/` is not formatted, because tests name its lines. A fixture that an editor reformats on save moves them.
- `check` in `src/check.ts` finds the node of a fence in a file read with `whole` by the `children` array the two share, and asks `readAsNested` in `src/parse.ts` whether the file's schema read it. An adapter that copies `children` for the blocks it returns after the file gets each such fence reported twice, and no line on the nested issue.
- A check's `file` comes from `reading` in `src/parse.ts`, which `readBlock` sets for the block it reads and puts back when it returns, so a nested block has its parent's.
- Do not merge `pnpm-lock.yaml` by hand. Take one side and run `pnpm install`.

## Quick checks

| Change                        | Command                               |
| ----------------------------- | ------------------------------------- |
| One module                    | `pnpm test run test/<module>.test.ts` |
| Lint and format changed files | `vp check --fix <files>`              |
| Lint, format, types and words | `pnpm check`                          |
| Unused files and exports      | `pnpm knip`                           |
| Everything before a PR        | `pnpm ready`                          |
| Vite Doctor, strict           | `pnpm check:doctor`                   |
| Docs site                     | `pnpm --filter markshape-docs build`  |

## Conventions

- Comments say why, never what.
- A `catch` that swallows an error says why in one line.
- A fallback needs a caller that produces that input.
- If a change contradicts a statement in a doc, fix that statement in the same commit. Docs describe the current state.
- Product terms live in `.agents/glossary.md`; use its words in code, docs and messages.
- PR titles are conventional commits (`type(scope): summary`, lowercase after the colon), because the squash merge lands the title on main and uppt builds the changelog from it.
