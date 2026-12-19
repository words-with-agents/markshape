# Structure of the docs

Each page under `docs/content/` has one job. Keep a page to it when you edit it, and add a row here before you add a page.

## The reader

A developer who renders Markdown components in Vue, React or Svelte, or keeps Markdown files that agents write, and the coding agent they hand the writing to. In the first hour they want one schema, one block checked and one issue sentence. In the first week they type a component, print the instructions for an agent, write Markdown from data, render a stream, and look up atoms and issue codes.

## Rules

- A page has 250 to 2,300 words, and most stay under 1,000.
- Every sample and every output is asserted in `test/docs.test.ts`. Change the test first, then paste.
- A fact is stated on one page, and the other pages link to it.
- Every page ends with `## Next` and three links.
- The site has no playground, viewer or glossary page.

## Pages

The sidebar has two sections, `guide/` and `integrations/`. The pages of `guide/` carry a `navigation.group` label, in this order: Start, Concepts, Tasks, Lookup. A page keeps its path.

| Page | Kind | Group | Holds |
| --- | --- | --- | --- |
| `index.md` | home | | The hero with the agent prompt, the install line, a block with a mistake and its issue, and six cards. |
| `guide/index.md` | entry | Start | The problem, the trail card and its schema, what one schema gives, and when to use MDX, Markdoc or a validator alone. |
| `guide/installation.md` | quick start | Start | Four steps: install, write the schema, read a fence and see one issue, fix it. |
| `guide/agents.md` | guide | Start | The prompt, printing the instructions, a check script, the command with the skill, and the write and check loop. |
| `guide/schemas.md` | concept | Concepts | Blocks, props, fragments, the claiming rule, variants, nested blocks, block checks, the labels for an editor (`title` and `m.meta`) and `m.frontmatter`. The claiming rule is here and nowhere else. |
| `guide/renderers.md` | guide | Tasks | `InferOutput`, one component per framework with `propsOf` for a Vue single-file component, `Nodes` with `components`, and `Props` per entry. |
| `guide/prompt.md` | guide | Tasks | `prompt()` output, `example`, `only`, the adapter option and variants. |
| `guide/writing.md` | guide | Tasks | `write` with both adapters, props that are not strings, and `stringify`. |
| `guide/streaming.md` | guide | Tasks | `partial` on `read` and on `safeParse`, `pending`, and one stream row by row. |
| `guide/standard-schema.md` | guide | Tasks | A block as a Standard Schema, a Standard Schema as a prop, `toJsonSchema` and the draft Block Description. |
| `guide/atoms.md` | reference | Lookup | Every scalar, part, fragment, wrapper and action in tables, with options. |
| `guide/migration.md` | reference | Lookup | The names that changed after 0.0.1, old beside new, with one line of before and after where the call changes shape. |
| `guide/issues.md` | reference | Lookup | The result, the fields of an issue, the message format, every code with its sentence, the order of the issues, and hints. Every code is here and nowhere else. |
| `integrations/comark.md` | guide | | `comark().read`, nested fences, a whole page with `whole`, bound props, what the adapter does not know, `from(node)`, the tree as Comark gives it, `nodesOf` for highlighted code and loose text, `typeOf`, and writing a fence. |
| `integrations/markdown.md` | guide | | A whole file, files and lines, `split: "h2"`, writing a file, and the options. |
| `integrations/frontmatter.md` | guide | | `m.frontmatter` on a `SKILL.md`. |
| `integrations/comark-ui.md` | concept | | How a hand-written reader of a comark-ui block maps to a schema, what `diff`, `chart` and `screenshot` each need, a sentence built from the parts of an issue, and a rule code built from its `rule`. No claim about the port, which lives in that repository. |
| `integrations/cli.md` | reference | | The command run in `examples/basic` with its real output, the config, arguments, lines for fences, the JSON report, `prompt`, exit codes and the skill. `test/example.test.ts` pins every output. |
| `integrations/generative-ui.md` | guide | | `toCatalog` and `jsonRender` for json-render, `toLibrarySpec` and `openui` for OpenUI: the catalog, a spec or program read as blocks, written back, and what each adapter leaves out. |
| `integrations/vite-doctor.md` | guide | | Registering `markshape/doctor`, a run in `examples/basic` with its real output, the parts of a diagnostic, a check `id` as the rule, the options and the table of codes. `test/doctor.test.ts` pins the output. |
