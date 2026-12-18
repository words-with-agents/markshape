# Spec

One schema per Markdown component. It checks the Markdown a person or an agent wrote, types the props of the Vue, React or Svelte component that renders it, writes the instructions an agent reads, and writes Markdown back from data.

## Problem

A component whose content lives in Markdown has its shape written in three places today: a hand-written reader that walks the syntax tree, the prop types of the component, and the prose that tells an agent what to write. A prop changes in one and the other two drift. In `comark-ui`, three such readers take 2,435 lines (`src/read.ts`: diff 470, charts 1,192, annotate 773).

Prior art:

- [Markdoc](https://markdoc.dev) checks tag attributes and allowed child types in its own `{% %}` syntax. It does not check a pattern inside a child, such as `Label: value` list items.
- [MDX](https://mdxjs.com) puts JSX in Markdown, which turns content into code.
- [OpenUI by Thesys](https://www.openui.com) defines a component library, generates model instructions, streams partial output and feeds errors back. markshape keeps that loop and keeps Markdown.
- [remark-directive](https://github.com/remarkjs/remark-directive) parses `::name{attrs}` and validates nothing.
- [Valibot](https://valibot.dev) gives the API design: one small function per atom, `pipe` for limits, inferred types. Run on a syntax tree, it reports `children[3].children[2]`.
- [Standard Schema](https://standardschema.dev) is the interface every block implements and every prop accepts.
- [`markdown-schema`](https://www.npmjs.com/package/markdown-schema) starts from a template document and returns data. markshape starts from a component.

## Scope

One package with the entries in Shape, a CLI, and three adapters: Comark fences, plain Markdown files, and front matter alone. The first consumers are `comark-ui`'s `diff`, `charts` and `annotate` readers and the org's `SKILL.md` files.

## The format

```ts
import * as m from "markshape";

export const TrailCard = m.block("trail-card", {
  description: "Trail name, then one stat per line as Label: value.",
  props: {
    href: m.optional(m.pipe(m.string(), m.url())),
    variant: m.optional(m.picklist(["plain", "outline"]), "plain"),
  },
  fragments: {
    title: m.heading(),
    stats: m.pipe(
      m.list(m.entry({ label: m.text(), value: m.richText() })),
      m.minLength(1),
      m.maxLength(4),
    ),
    body: m.richText(),
  },
});
export type Trail = m.InferOutput<typeof TrailCard>;
// { href?: string; variant: "plain" | "outline"; title: string; stats: { label: string; value: Nodes }[]; body: RichText }
```

- **Claiming.** Fragments claim top-level nodes by type, never by index. In schema order, each fragment takes the first unclaimed node it can read; `richText()` takes what is left, in document order. A blank line or a moved paragraph changes nothing. Two fragments of one atom take the first and the second node of that type, in source order. When another kind of fragment is declared between them, each keeps its side of it: a fragment never claims a node past the node of a fragment declared after it, or before the node of a fragment declared before it. A paragraph that holds only a link or only an image is `link()`'s or `image()`'s before it is any `paragraph()`'s, wherever they are declared. `richText({ blocks })` names the nested blocks it may hold, and any other is `block-unknown`. A required fragment whose options fit no node (a heading at another depth, a list with the other markers, a code block in another language) then claims the first unclaimed node of its type and reports `fragment-invalid`.
- **The default body.** A shape with no `fragments` key is read as `fragments: { body: richText() }`: any Markdown inside the block is valid and comes out as `body`. `fragments: {}` is a block that takes no content, and a shape that names any fragment gets no default. Each shape of a variant follows the rule on its own, and `frontmatter(props)` has no body.
- **Output is flat.** Props and fragments share one object, so a name used in both makes `block()` throw a `TypeError` when the schema is defined.
- **Data or nodes.** `text()` gives a string the component can branch on; `richText()` gives `Nodes` a writer can bold.
- **Props arrive as strings from fences**, so `number()` and `boolean()` read `"8"` and `"true"`. A bare attribute is `true`, and `flag(schema)` also reads `"true"` and `"false"` as the boolean. A `:key="…"` attribute holds JSON, which is how `write` keeps a number, `false` or a list; front matter gives YAML's own types. `array(scalar)` reads a list from either, and from the fence's YAML props.
- **Unknown props are issues**, except the attributes a page styles or tests by: `id`, `class`, `style`, `data-*` and `aria-*`. A shape with `loose: true` raises none: a prop it does not name is left out of the output.
- **A bound prop** (`:title="frontmatter.title"`) is read by the Comark adapter from the file's front matter and from the `data` it is given. One that names nothing is `prop-unbound`, not `prop-missing`. One that gives a value Comark leaves out as unsafe is `prop-unsafe`, and the value stays out of the output; an attribute written with such a value, as in `href="javascript:…"`, is the same issue. A prop declared with `bound(schema)` must be written as a binding: a value written in its place is `prop-literal`.
- **Nested blocks.** A block schema in `fragments` claims one nested block of its name, `optional(schema)` makes it optional, and `array(schema)` claims all of them. Each is read by its own schema, its output sits under the fragment's key with every value that is valid, and its issues are told from the parent: `tabs "Routes", route 2, label: …` at `["tabs", 1, "label"]`.
- **Schemas are data.** Every atom returns a frozen plain object, so `prompt`, `write` and `toJsonSchema` read a schema without running it. An editor reads its labels the same way: `title` and `description` on a shape, `meta` in a pipe.

## Behaviour

Each scenario names the test file that proves it. Fixtures are in `test/fixtures/`.

1. **Read a block.** The trail card above parses to the typed output with `success: true`, and so does the same card with the list first. `test/parse.test.ts`
2. **Every atom.** Each atom in Shape reads its node and reports its own issue codes. `text()` drops an HTML tag as it drops a mark and keeps the text inside it, with `<br>` as a space. `string()` given a list or an object says so: `it is a list, not text. Write one line of text.` `test/atoms.test.ts`, `test/e2e.test.ts`
3. **Keep what is valid.** `- Climb 320 m` gives one `entry-separator` issue at `["stats", 1]`; `title` and the first stat are still in `output`. Its message is `trail-card "Marmot Ridge", stats item 2: "Climb 320 m" has no colon. Write it as "Climb: 320 m".` `test/issues.test.ts`
4. **Never throws.** `safeParse` returns issues for any `Block`, a malformed one included, and for a prop whose value throws when it is read. A check that throws is a `check` issue whose problem names the check's `id`: ``the check `in-range` threw "mine".`` `test/issues.test.ts`, `test/parse.test.ts`
5. **Inferred types.** `InferOutput` gives the type above, `InferInput` takes `body: []` for `write`, and `Props<Trail>` moves `body` to `children` or to the default slot. `test/types.test-d.ts`, `test/props.test-d.ts`
6. **Variants.** `variant("type", […])` picks the shape whose `type` picklist holds the prop's value; no match is `variant-unknown`. `variant("spec", […])` on a fragment picks the shape whose `spec` is in the block. A shape wrapped in `pipe` has checks of its own, which run when it is the shape read. `test/variant.test.ts`
7. **Streaming.** With `{ partial: true }` a fragment that has not arrived is in `pending`, and the last node raises no issue. Without it the same block reports them. `test/partial.test.ts`
8. **Standard Schema.** `TrailCard["~standard"].validate(block)` returns `{ value }` or `{ issues }`, and a Valibot or Zod prop validates and infers. `test/standard.test.ts`
9. **JSON Schema.** `toJsonSchema` describes the props only: types, enums, defaults, required. A Standard Schema prop that has `~standard.jsonSchema` (Standard JSON Schema: Zod 4, or Valibot through `toStandardJsonSchema`) is described by its `input` for draft 2020-12, in `toJsonSchema` and in `prompt`; without one, or when the library throws, it is `{}` and "value". It is required when it refuses `undefined`, and `prompt` says "optional" when it does not. `test/json-schema.test.ts`, `test/prompt.test.ts`
10. **Write.** `write(schema, data)` gives Markdown that parses back to `data`, as a Comark fence or through the adapter it is given. `test/write.test.ts`, `test/e2e.test.ts`
11. **Prompt.** `prompt([TrailCard])` prints the heading, description, props, fragments with their limits, and the `example` written by `write`. An example that does not parse throws when `prompt` is called. The check runs on the block `write` builds, before an adapter prints it, since the core has no parser. `test/prompt.test.ts`
12. **Comark.** `await comark().read(source)` returns every fence, nested ones included, with attributes as props and no line. An unclosed fence read with `partial` is `open`. `test/comark.test.ts`
13. **Plain Markdown.** `markdown({ name }).read(source)` returns one block: front matter as props, the body as children, a line on every node. `test/markdown.test.ts`
14. **Sections.** `markdown({ name, split: "h2" })` returns one block per `##` section, heading included, with empty props; text before the first `##` is skipped. `test/markdown.test.ts`
15. **Front matter.** `frontmatter(props)` checks the YAML and ignores the body. `test/frontmatter.test.ts`
16. **Renderers.** `<Nodes of>` renders bold, links, code, lists and tables in Vue, React and Svelte, and a nested block through `components`. The three give the same HTML: an `html` node is shown as text, and a `javascript:` URL is left out of `href` and `src`. React logs no error for a block inside the nodes. `test/vue.test.ts`, `test/react.test.ts`, `test/svelte.test.ts`
17. **CLI check.** `markshape "docs/**/*.md"` prints one sentence per issue with `file:line` when known; `--json` prints a `Report` and nothing else. Exit 0 with no issues, 1 with issues, 2 when it cannot run: no config, a config it cannot read, no file matched. Each of those names its fix. `test/cli.test.ts`, and `test/example.test.ts` pins the output in `examples/basic`
18. **CLI prompt.** `markshape prompt trail-card` prints that block's instructions, and the schema of a whole file by its name; an unknown name exits 2 and lists the known ones. `test/cli.test.ts`
19. **The package.** Every `exports` entry has a `pack.entry`, and the core imports no parser and no framework, in `src/` and in the built `dist/index.mjs`. `test/package.test.ts`
20. **End to end.** Source goes through an adapter and `safeParse` to the typed output: the trail card as a fence and as a file, sections, a skill file's front matter, a half-written fence, and `write` read back by both adapters. `test/e2e.test.ts`
21. **Vue props.** In a single-file component `defineProps(propsOf(TrailCard))` declares `href`, `variant`, `title` and `stats` with their types, `variant` with its fallback as the default, and leaves `body` to the default slot. `defineProps<Trail>()` does not compile there: Vue's compiler stops at `InferOutput` with `Unresolvable type: TSConditionalType`. `test/vue.test.ts` compiles both, `test/docs.test.ts` renders the component, `test/props.test-d.ts`
22. **Bound props.** `read(source, { data })` and `from(node, { data })` resolve `:prop="path"`; an unresolved path is `Block.unbound` and one `prop-unbound` issue. A bound value Comark refuses, such as a `javascript:` `href`, is `Block.unsafe` and one `prop-unsafe` issue with the value as `received`; a value written beside it stays in the output, and without one the prop is not also missing. An attribute written with such a value is reported the same way. `Block.bound` names the props bound to a path, so `bound(schema)` refuses `author="Ada"` with `prop-literal`, and `write` prints the prop back as `:author="author"`. `test/comark.test.ts`, `test/atoms.test.ts`
23. **Highlighted code.** `code()` reads the text inside Shiki's line spans, gives `filename` and `highlights` from the info string, and `sourceOf(node)` returns the Comark `pre`. The file name is the first `[src/a.ts]` anywhere in the info string, else its `title="src/a.ts"` or `filename="src/a.ts"`; `[[1, 4, "x"]]` names no file. `test/comark.test.ts`, `test/atoms.test.ts`, `test/e2e.test.ts`
24. **Structured issues and hints.** An issue carries `label`, `where`, `problem`, `fix` and `received`, and `message` is built from them. A typo within two edits gets ``Did you mean `title`?``, a `fix` function gets the value that failed, and `fragment-missing` says what to add and beside which fragment. A `regex` or `check` with an `id` gives it as `rule`, at any depth; an entry a check returns can carry its own `id`, and the issues keep the order of the entries. A `check` on a string, a number or a boolean gives that value as `received`. `content-unexpected` has the `node` with its type and the Comark tag. `test/issues.test.ts`, `test/comark.test.ts`
25. **Block checks.** `pipe(block(…), check(check, fix, { path }))` runs beside an unknown prop or a missing fragment, is left out when it reads a key that has an issue, and `path` places the issue: `["steps", 1]` reads `steps item 2`. One that throws is an issue, and the others still run. `test/parse.test.ts`
26. **Free tables.** `table(columns, { rest: part })` gives `{ headers, rows }`, each row with the unnamed columns under `rest` by header; two free columns with one header, or one with none, are `fragment-invalid` at `["data", "headers", index]`. A part on a column or an item gives one issue per bad cell or item. `test/table.test.ts`
27. **Nested blocks.** A block schema as a fragment and `array` read, count, hold back while streaming, write back one fence deeper, appear in the prompt and under `$defs`, and reach a Vue, React or Svelte component as an object or a list. `test/nested.test.ts`, `test/props.test-d.ts`
28. **The first consumers.** Schemas for `comark-ui`'s `diff`, `chart` and `screenshot` read a fence from each package's docs and name its typical mistakes in one sentence. The diff maps `rule` to its own code, reaches the `pre` of a code block and names a list that does not belong. The chart is a variant on its `vega-lite` code block, and `y` says which of its columns are checked as numbers. The compare checks its two screenshots beside an issue inside one. None needs a second read. `test/consumers.test.ts`
29. **Back to the nodes.** `nodesOf(output, key)` gives the nodes a fragment claimed, as the adapter's own objects, for a nested block too, with or without an issue; `sourceOf` then gives the Comark element of each. Loose text has no element: `sourceOf` gives `undefined` for its paragraph, and `sourcesOf(nodes)` gives the children as Comark holds them, with a `p` only where Comark keeps one. `test/parse.test.ts`, `test/comark.test.ts`
30. **An honest failed output.** When `success` is false the output is `InferFailed<S>`: every key optional, and every key of a nested block too, which is kept with the keys that are sound. An item or a row is whole. The success branch is `InferOutput<S>` as before. `test/types.test-d.ts`
31. **The same atom twice.** `before: code()` and `after: code()` bind the first and the second code block in source order; with one block the second is `fragment-missing`, or absent when it is optional. `test/parse.test.ts`
32. **Closed rich text.** `richText({ blocks: ["tip"] })` keeps prose and `tip` blocks, and every other nested block is one `block-unknown` issue with the name as `received`, the `node`, and a fix that lists the blocks the schema takes. `richText({ blocks: [] })` takes none. `test/parse.test.ts`
33. **Flags that are off.** `flag(picklist([…]))` reads a bare `log` and `log="true"` as `true`, and `log="false"` as `false`, with no issue. `test/atoms.test.ts`
34. **The text as written.** A `check` gets `{ raw }` as its second argument: the text of a prop or a part before `number()` or `boolean()` read it, so a schema refuses `+5` and takes `5`. A value that did not arrive as text, such as a YAML number, has no `raw`. `test/atoms.test.ts`, `test/e2e.test.ts`
35. **Issue order.** The issues of written props follow the order of the attributes in the source, with unknown, unbound and unsafe ones in their place; missing props follow in schema order. `test/parse.test.ts`, `test/comark.test.ts`
36. **A fragment's own message.** `pipe(code(), missing(fix, { id }))` gives `fragment-missing` and `prop-missing` that fix, and `id` as `rule`. `test/atoms.test.ts`
37. **The ports.** Schemas for a pin, a shot and a recipe refuse a literal where a binding belongs, a signed number, an undeclared nested block and a `javascript:` link, each with one issue and no code beside the schema. `test/consumers.test.ts`
38. **Vite Doctor.** `markshape()` from `markshape/doctor` in a `doctor.config.ts` reports every issue of the project's `**/*.md` as one diagnostic: the code `MARKSHAPE0001` to `MARKSHAPE0021` in the order of `IssueCode`, the rule `markshape/<issue code>` or the issue's own `rule`, the file, the line and the column of the first character on it, the sentence up to the fix as the message, the `fix`, and a link to `/guide/issues#<issue code>`. With no option it loads `markshape.config.ts` from the project root as the CLI does, and `config` takes a path or the config itself. A file with no issue gives none. `test/doctor.test.ts`, which also pins the output in `examples/basic`
39. **An item's lost content is an issue.** `list(part)` reads an item as its first paragraph. A code block, a nested list, a nested block or a second paragraph in the item is `content-unexpected` at `[key, index]`, with the node on the issue: `steps, steps item 1: the code block is inside the item, which takes one paragraph. Move it out of the list.` The items are still in `output`. `test/atoms.test.ts`, `test/e2e.test.ts`
40. **An issue inside a validator's prop.** The first issue of a Standard Schema prop is placed at the path the validator gave, under the prop: `["links", 1, "to"]`, in words `links item 2, to`. `received` is the value there, and a list or an object is named `a list` or `an object` in the sentence. `test/e2e.test.ts`
41. **Plain Markdown, written back.** A file with a GitHub alert, a footnote and its definition, a `{` in a sentence and a heading that ends in ` {#id}` is read by `markdown()` and written back as the same text. The alert is a `quote` whose text starts with `[!NOTE]`, the footnote is the text `[^1]`, and the heading has `id` in its `attrs` and not in its text. `stringify` still escapes all three for Comark, which reads them as its own syntax. Through the Comark adapter a list or an object prop is written as the fence's YAML props and reads back as the same block. `test/markdown.test.ts`, `test/stringify.test.ts`, `test/comark.test.ts`
42. **The default body.** `block("note", { props })` reads any Markdown inside it as `output.body`, a `RichText`, and an empty block gives `body: []`. The schema holds the fragment as data, so `write`, `prompt`, `propsOf` and `Props<T>` treat it as a `body: richText()` that was written out. `fragments: {}` gives no `body`, and content is then `content-unexpected`. Each shape of a variant follows the same rule, a `frontmatter(props)` schema has no body, and a prop named `body` beside no `fragments` key makes `block()` throw a `TypeError`. `test/parse.test.ts`, `test/frontmatter.test.ts`, `test/e2e.test.ts`, `test/types.test-d.ts`
43. **Loose props.** `block("post", { loose: true, props })` and `frontmatter(props, { loose: true })` read the props they name and leave any other out of the output with no `prop-unknown`; a named prop that is wrong or missing is still an issue. The default is strict. `loose` is a field of the schema, and each shape of a variant sets its own. `test/parse.test.ts`, `test/frontmatter.test.ts`, `test/e2e.test.ts`, `test/types.test-d.ts`
44. **Each fragment on its side.** A fragment never claims a node past the node of a fragment declared after it, or before the node of a fragment declared before it. With `eyebrow: optional(paragraph())`, `title: heading()` and `description: optional(paragraph())`, a lone paragraph under the heading is `description` and `eyebrow` is absent; a second paragraph on one side is left for `richText()`, or is `content-unexpected`. The rule holds a fragment whose kind is declared twice, against a fragment of another kind that claimed a node: when `title` is optional and missing, the two paragraphs are first and second in source order, and a schema with one fragment of each kind reads in any order (scenario 1). `array` holds its side from its first node to its last. `link()` and `image()` claim a paragraph that holds only a link or an image before any `paragraph()` does, in either declaration order. `write` prints the fragments in schema order, so what it prints reads back as the same output, and `prompt` lists two or more fragments as `Fragments, in this order:`. `test/parse.test.ts`, `test/e2e.test.ts`, `test/prompt.test.ts`
45. **Markdown in a prop.** `richText()` as a prop is one line of Markdown in an attribute or a front matter key, and its output is `Nodes`. The core has no parser, so a string is one text node, `""` is `[]`, and a list of nodes is taken as it is; any other value is `prop-invalid`. `comark().read(source, { blocks })` and `markdown().read(source, { blocks })` parse the string of each such prop of the schemas with the block's name, and leave it when it is not one paragraph; `comark().from` parses nothing. `write` prints the nodes back as the line, `toJsonSchema` gives `{ type: "string", contentMediaType: "text/markdown" }`, `prompt` says `one line of Markdown`, and `propsOf` and `Props<T>` keep the key, since only the rich text fragment is the slot. `test/parse.test.ts`, `test/frontmatter.test.ts`, `test/e2e.test.ts`, `test/types.test-d.ts`, `test/props.test-d.ts`
46. **A list in a prop.** `array(scalar)` reads a list from the fence's YAML props, from front matter, or from a JSON attribute, `:tags='["a","b"]'`, and its output is `O[]`. Each item is read by the scalar with its pipe, and an item's issue is at `[key, index]`, in words `tags item 2`; the prop is then left out of the output. A value that is not a list is `prop-invalid` with both ways to write one. A prop that is not written is `[]` and never `prop-missing`, so `minLength` and `maxLength` on the array count items and `minLength(1)` asks for one. `write` prints the list in the YAML props and leaves an empty one out, `toJsonSchema` gives `{ type: "array", items }` with `minItems` and `maxItems` and lists the prop as required only when it needs an item, `prompt` says `list of 1 to 5, each text` and, for a fence, how it is written, and `propsOf` gives `Array`. `test/atoms.test.ts`, `test/e2e.test.ts`, `test/json-schema.test.ts`, `test/prompt.test.ts`, `test/types.test-d.ts`
47. **A link or an image in an item.** `link()` and `image()` are parts too: `list(link())`, `list(image())`, a table column and a piece of an `entry` read one link or one image, and give the same object as the fragment form, `{ href, text, title? }` or `{ src, alt, title? }`. An item that holds anything else beside it, or two of them, is `fragment-invalid` at its index, in words `photos item 2`, and the other items stay in the output. An empty cell of an optional column is left out. `write` prints each as `[text](href)` or `![alt](src)`, and `prompt` says `as one link` or `as one image` with the syntax. `test/atoms.test.ts`, `test/e2e.test.ts`, `test/prompt.test.ts`
48. **Every node of one kind.** `array(fragment)` claims every unclaimed node its fragment can claim, in document order, and its output is one value per node: `files: pipe(array(code()), minLength(2))` for a code group, `actions: array(link())` for a row of links. None is `[]`, never `fragment-missing`, and `minLength` and `maxLength` on the array count the nodes. It claims as a fragment of its item's kind: its options pick the nodes, so `array(code({ lang: "ts" }))` leaves a `sh` block to `richText()`; it holds its side from its first node to its last; and `array(link())` takes a link's paragraph before any `paragraph()`. Each node is read by the fragment with its part and its own pipe, and an issue is at `[key, index]`, in words `files item 2`. `array(richText())` and `array(array(…))` throw a `TypeError` when the schema is built. `write` prints one node per item, and `prompt` says `code block, at least 2 of them`. `test/atoms.test.ts`, `test/e2e.test.ts`, `test/prompt.test.ts`
49. **Blocks of several names in one list.** `array([Hero, Logos, Cta])` claims every nested block whose name is one of theirs, in document order, and reads each by its own schema. Each output has the name of its block as `block` beside its own keys, so the list is a union told apart by `block`, and `InferOutput` gives that union. None is `[]`, and `minLength` and `maxLength` count them all. An issue inside one is at `[key, index, …]`, in words `sections item 4 (cta), to`. A schema with a prop or a fragment named `block` throws a `TypeError` when the array is built. `write` takes the same items and prints each as the block its `block` names, and throws a `TypeError` for a name that is not one of them. `prompt` says `nested \`hero\`, \`logos\` or \`cta\` blocks, in any order`and describes each under the parent, and`toJsonSchema`lists each under`$defs`. `test/nested.test.ts`
50. **The corpus.** `test/corpus/` holds short samples of Markdown as real sites write it: docs components with slots, code groups and YAML props, landing sections, steps with code inside the items, a recursive response field, a changelog, a decision record, a procedure with an alert in a step, a skill file, a whole page, and two generative UI specs. Each sample has at least one case with the best schema the API allows. A sample that reads is a passing test. A sample that does not is a `test.fails` that asserts what a user needs and names its gap and the unit that closes it, and that unit removes the marker. `test/corpus.test.ts`
51. **Labels for an editor.** `title` beside `description` on a shape, and `meta({ title, description, placeholder, examples, icon, group, widget, … })` in the pipe of a prop, a part or a fragment, are data on the schema: the block has `title`, and the atom keeps the action `{ kind: "action", type: "meta", meta }` in its `pipe` through `optional` and a later `pipe`. `safeParse` reads the same with and without them. `toJsonSchema` gives `title`, `description` and `examples` as those keywords and every other key under `x-meta`, on a prop, on each shape of a variant and on a nested block under `$defs`; a block's `title` replaces its name as the `title`. `prompt` prints a block's title after its name, ``### `::tabs` (Tabs)``, a shape's after its `When …` line, and one line per labelled prop or fragment under the `Props:` and `Fragments:` lines: `` `start` (First tab): Counted from 1. For example `2`. `` Several `meta` in one pipe are one object, a later key first. In the pipe of a block or of a shape `meta` holds the other keys, and a `title` or a `description` there throws a `TypeError` that names the shape key; a block made with `variant` or `frontmatter` has no shape of its own, so its `meta` takes them. `test/atoms.test.ts`, `test/json-schema.test.ts`, `test/prompt.test.ts`, `test/types.test-d.ts`

## Shape

```ts
// markshape
interface Schema<Kind, Output> { readonly kind: Kind, readonly type: string } // plus the atom's own options
interface Atom<Kind, Output> extends Schema<Kind, Output> { readonly optional?: true, readonly fallback?: unknown, readonly pipe?: readonly Action[] } // set by `optional` and `pipe`
type Scalar<O> = Atom<"scalar", O> // a prop, or a part
type Part<O> = Atom<"part" | "scalar" | "richText" | "inline", O> // reads the inline content of a fragment
type Fragment<O> = Atom<"fragment" | "richText" | "inline", O> // claims top-level nodes
interface Action<I> { readonly kind: "action", readonly type: string } // a pipe step

string(): Scalar<string>
number(): Scalar<number> // text is a number when it is decimal digits with an optional sign and fraction: never `0x10`, `1e3` or `1,200`
boolean(): Scalar<boolean>
picklist<const T extends string>(options: readonly T[]): Scalar<T>
flag<O>(schema: Scalar<O>): Scalar<boolean | O> // a bare prop and `"true"` are `true`, `"false"` is `false`, and any other value is read by `schema`: `log`, `log="false"`, `log="x"`
bound<O = unknown>(schema?: Scalar<O>): Scalar<O> // a prop that must be written as a binding, `:author="frontmatter.author"`; the value it resolves to is read by `schema`, and a value written in its place is `prop-literal`
text(): Part<string> // marks and HTML tags dropped
richText(options?: { blocks?: readonly string[] }): Atom<"richText", Nodes> // a part and a fragment. As a part, the inline content as `Nodes`. As a fragment, every node no other fragment claimed, as `RichText`; `blocks` lists the nested blocks it may hold, beside those the other fragments claim; any other is `block-unknown`, and `[]` takes none. As a prop, one line of Markdown as `Nodes`
entry<S extends Record<string, Part<unknown>>>(shape: S, options?: { separator?: string }): Part<{ [K in keyof S]: InferOutput<S[K]> }> // ":"; n keys split at the first n-1 separators; an optional part may be left off the end, and its key is then optional

heading<P = Part<string>>(part?: P, options?: { depth?: 1 | 2 | 3 | 4 | 5 | 6 }): Fragment<InferOutput<P>>
paragraph<P = Part<Nodes>>(part?: P): Fragment<InferOutput<P>>
list<P = Part<Nodes>>(item?: P, options?: { ordered?: boolean }): Fragment<InferOutput<P>[]>
table<S extends Record<string, Part<unknown>>>(columns: S): Fragment<{ [K in keyof S]: InferOutput<S[K]> }[]> // a column is found by its header text, any case; an optional column may be left out, and so may one of its cells
table<S, R extends Part<unknown>>(columns: S, options: { rest: R }): Fragment<{ headers: string[], rows: (/* the columns */ & { rest: Record<string, InferOutput<R>> })[] }> // any other column, by its header as written; an empty cell is left out; a column named `rest` throws
code(options?: { lang?: string | readonly string[] }): Fragment<{ lang?: string, meta?: string, filename?: string, highlights?: number[], value: string }> // `filename` and `highlights` are read from the `[src/a.ts] {1,3-4}` of `meta`, in any order; `title="src/a.ts"` and `filename="src/a.ts"` name the file too
array<O>(item: Scalar<O>): Scalar<O[]> // a list in a prop, from YAML or a `:key='[…]'` attribute, each item read by the scalar; a prop that is not written is `[]`
array<S extends BlockSchema>(schema: S): Fragment<InferOutput<S>[], InferFailed<S>[]> // every nested block of the schema's name, in document order; none is `[]`
array<const L extends readonly BlockSchema[]>(schemas: L): Fragment<({ block: /* the name */ } & /* the output of that schema */)[]> // every nested block with the name of one of the schemas, in document order, each tagged with its name; a schema with a prop or a fragment named `block` throws
array<O>(item: Fragment<O>): Fragment<O[]> // every node the fragment can claim, in document order; none is `[]`; `richText()` and another `array` throw
image(): Atom<"inline", { src: string, alt: string, title?: string }> // a fragment and a part. As a fragment, a paragraph holding one image. As a part, a list item, a table cell or a piece of an `entry` that holds one image and nothing else
link(): Atom<"inline", { href: string, text: string, title?: string }> // a fragment and a part, as `image()` is
quote(): Fragment<Nodes>

optional<S>(schema: S): /* S with output */ InferOutput<S> | undefined // of a block schema, the fragment that claims one nested block of its name when there is one
optional<S>(schema: S, fallback: InferOutput<S>): S
pipe<S>(schema: S, ...actions: Action<InferOutput<S>>[]): S // on a block the actions see the whole output; see Block checks below
pipe<S extends Shape>(shape: S, ...actions: Action</* the output of this shape */>[]): S // the checks of one shape of a variant, run when it is the shape read and before the block's
minLength(n: number): Action<string | readonly unknown[]> // characters or items
maxLength(n: number): Action<string | readonly unknown[]>
maxWords(n: number): Action<string | Nodes>
integer(): Action<number>
minValue(n: number): Action<number>
maxValue(n: number): Action<number>
regex(regex: RegExp, fix: string | ((value: string) => string), options?: { id?: string }): Action<string> // `fix` ends the message; `id` is the issue's `rule`
url(): Action<string> // http, https, mailto, or a path; never `javascript:`
missing(fix: string, options?: { id?: string }): Action<unknown> // the fix of `prop-missing` or `fragment-missing` when the prop or fragment is not there, and `id` as the issue's `rule`
check<I>(check: (value: I, source: { raw?: string }) => boolean | readonly { path?: Path, fix?: string, received?: unknown, id?: string }[], fix: string | ((value: I) => string), options?: { id?: string, path?: Path | ((value: I) => Path) }): Action<I> // `id` is the issue's `rule`; `path` is where in the value the problem is, as an issue path; a check that returns a list raises one issue per entry, in that order, and an entry's own `path`, `fix` and `id` come first; `received` is the entry's, else the value itself when it is a string, a number or a boolean; `raw` is the text of a prop or a part as written, before the atom read it, and is absent when the value did not arrive as text
meta(meta: Meta): Action<unknown> & { meta: Meta } // labels for an editor, in any pipe; it judges nothing, so `safeParse` skips it
interface Meta { title?: string, description?: string, placeholder?: string, examples?: readonly unknown[], icon?: string, group?: string, widget?: string, [key: string]: unknown } // `widget` is a free hint; markshape defines no widget names
variant<K extends string>(key: K, shapes: readonly Shape[]): Variant // each shape's props[key] is a picklist, else a `TypeError`; when a shape has fragments[key], the first shape whose fragment of that name finds its node is read, else the first shape without it; a shape carries its own title, description and example

interface Shape { title?: string, description?: string, props?: Record<string, Scalar<unknown> | Atom<"richText", unknown> | StandardSchemaV1>, fragments?: Record<string, Fragment<unknown> | BlockSchema>, example?: unknown, loose?: true, pipe?: readonly Action[] } // `loose`: a prop the shape does not name is left out of the output with no issue; a block schema in `fragments` claims one nested block of its name; no `fragments` key means `{ body: richText() }`, and `{}` means no content; `pipe` is set by `pipe(shape, …)`
block<const N extends string, S extends Shape | Variant>(name: N, shape: S): BlockSchema<N, /* props and fragments, flat */, /* the same, kept beside an issue */>
interface BlockSchema<N, O, F = Partial<O>> extends Schema<"block", O, F> { type: "block" | "frontmatter", name: N, title?: string, description?: string, props, fragments, example?: O, loose?: true, variant?: Variant, pipe?: readonly Action[], "~standard": StandardSchemaV1.Props<Block, O> } // vendor "markshape"; with `variant`, props and fragments are empty and the shapes hold them
frontmatter<P>(props: P, options?: { loose?: true }): BlockSchema<"frontmatter", /* props */> // no fragments and no body
type InferOutput<S> // of any schema above, or of a Standard Schema
type InferFailed<S> // the output of a read with issues: every key of InferOutput<S> optional, and every key of a nested block too
type InferInput<S> // what `write` takes: InferOutput<S>, with `Nodes` where it has `RichText` at any depth, so `body: []` built by hand fits

safeParse<S>(schema: S, block: Block, options?: { partial?: boolean }): Result<InferOutput<S>, InferFailed<S>>
nodesOf<O extends object>(output: O, key: keyof O & string): Nodes // the top-level nodes a fragment claimed, in document order; `[]` for a prop, a fragment with no node, or a copy of the output
type Result<O, F = Partial<O>> = { success: true, output: O, issues: [], pending: [] } | { success: false, output: F, issues: Issue[], pending: string[] }
interface Issue { code: IssueCode, message: string, path: (string | number)[], block: string, label?: string, where: string, problem: string, fix?: string, received?: unknown, rule?: string, node?: { type: NodeType, tag?: string }, file?: string, line?: number }
// message is `block "label", where: problem fix`; `where` is the path in words and is empty for the block itself
// rule: the `id` of the `regex`, `check` or `missing` that raised it, or of the entry its check returned. node: on `content-unexpected` and `block-unknown`, the node (for `content-unexpected` at `[key, index]`, the one inside the list item) and the adapter's tag for it, as in { type: "list", tag: "ul" }
type IssueCode = "prop-missing" | "prop-invalid" | "prop-unknown" | "prop-unbound" | "prop-unsafe" | "prop-literal" | "fragment-missing" | "fragment-invalid" | "content-unexpected" | "block-unknown"
  | "entry-separator" | "too-short" | "too-long" | "too-many-words" | "not-integer" | "too-small" | "too-large" | "regex" | "url" | "check" | "variant-unknown"

write<S>(schema: S, data: InferInput<S>, options?: { adapter?: Adapter }): string // a Comark fence without an adapter; props and fragments in schema order, a prop at its default left out
stringify(nodes: Nodes): string // Markdown that reads back as the same nodes in both adapters; they use it in `write`. A heading's `id` is set and written by the Markdown adapter alone
toJsonSchema(schema: BlockSchema): JsonSchema // props only; `title`, `description` and `examples` from the shape and from `meta`, its other keys under `x-meta`; `oneOf` with one schema per shape for a variant, `$defs` with the props of each nested block by name
prompt(blocks: readonly BlockSchema[], options?: { only?: readonly string[], adapter?: Adapter }): string // Markdown instructions, one section per block; `only` keeps the named blocks; throws when an example does not parse
defineConfig(config: Config): Config // markshape.config.ts, default export
interface Config { blocks?: readonly BlockSchema[], files?: Record<string, BlockSchema | { schema: BlockSchema, split: "h2" }> } // blocks: fences in every file; files: glob to whole-file schema

// The neutral node model: what adapters produce and the core reads (src/types.ts)
interface Node { type: NodeType, value?: string, children?: Node[], attrs?: Record<string, unknown>, line?: number }
type NodeType = "heading" | "paragraph" | "list" | "item" | "table" | "row" | "cell" | "code" | "quote" | "rule" | "html" | "block"
  | "text" | "strong" | "emphasis" | "delete" | "inlineCode" | "link" | "image" | "break"
// value: text, inlineCode, code, html. attrs: heading { depth, id }, list { ordered }, item { checked }, code { lang, meta },
// link { href, title }, image { src, alt, title }, cell { align }, block { name, props }. An attr with no value is left out.
// children: an item, a quote and a block hold block nodes, so an item's text is a paragraph; a heading, a paragraph and
// a cell hold inline nodes. `html` is a block or sits in a sentence, and a `block` in a sentence is an inline component.
// The core also reads an item that holds inline nodes directly, which is what a hand-built block often has.
// table: its children are rows and the first row is the header
type Nodes = readonly Node[]
interface RichText extends ReadonlyArray<Node> { readonly "~richText": true } // branded, so Props<T> finds the slot
interface Block { name: string, props: Record<string, unknown>, children: Node[], file?: string, line?: number, open?: boolean, unbound?: Record<string, string>, unsafe?: Record<string, unknown>, bound?: Record<string, string>, written?: string[] } // unbound: a bound prop that resolved to nothing, and the path it gave; unsafe: a prop the adapter left out, and the value refused; bound: the props bound to a path, and the path; written: every attribute name in source order, a bound one with its colon, when `unbound` or `unsafe` hold one
interface Adapter { name: string, read(source: string, options?: { file?: string, partial?: boolean, data?: Record<string, unknown>, blocks?: readonly BlockSchema[] }): Block[] | Promise<Block[]>, write(block: Block): string } // `blocks`: the schemas whose `richText()` props the adapter parses as Markdown

// markshape/comark — peer: comark
comark(): ComarkAdapter // Adapter & { read(…): Promise<Block[]>, from(node: ComarkNode, options?: { data? }): Block }; Comark parses asynchronously, and `from` takes a node a renderer already holds
sourceOf(node: Node): ComarkNode | undefined // the Comark element a node was read from: any node at the top level of a block, an item or a quote, with Shiki's lines and the theme's `class` and `style` on a `pre`; `undefined` for a paragraph of loose text
sourcesOf(nodes: readonly Node[]): ComarkChild[] // the Comark children the nodes were read from: one element per node, and for loose text its strings and inline elements, with no paragraph around them
type ComarkChild // an element, a string of text, or a comment
// markshape/markdown
markdown(options: { name: string, split?: "h2" }): MarkdownAdapter // Adapter & { read(…): Block[] }

// markshape/vue, markshape/react, markshape/svelte — peers: vue, react, svelte
Nodes // component; props: { of: Nodes, components?: Record<string, Component> } for nested blocks, by name
type Nodes // the node list too, so one import names both
type Props<T> // T without the RichText key. react adds `children?: ReactNode`, svelte `children?: Snippet`; in vue that content is the default slot
// markshape/vue only
propsOf<S extends BlockSchema>(schema: S): PropOptions<InferOutput<S>> // for `defineProps(propsOf(TrailCard))` in a single-file component
type PropOptions<T> // one `{ type: PropType<T[K]>, required }` per key of T but the RichText key, over every shape of a variant

// markshape/schema
const REPORT_SCHEMA = "markshape/report@1"
interface Report { schema: typeof REPORT_SCHEMA, files: number, blocks: number, issues: (Issue & { file: string })[] }

// markshape/doctor — peer: vite-doctor
markshape(options?: { config?: Config | string, include?: string, exclude?: readonly string[] }): DoctorExtension // default export; config defaults to markshape.config.ts in the project root, include to "**/*.md", exclude to node_modules and dist

// CLI
// markshape [...globs] [--config <path>] [--json]   globs default to "**/*.md" and skip node_modules; readerly's reader flags apply
// markshape prompt [...names] [--config <path>]     the schemas of `blocks` and `files` by name; no name prints every one
```

- **The core** (`src/index.ts` and what it imports) depends on no parser and no framework. Adapters turn source into `Block`s; only they import `comark`, an mdast parser or `yaml`. `stringify` is part of the core and parses nothing, so `write` prints its default fence with it and never loads `markshape/comark`.
- **`write`** prints a text prop as `key="…"`, `true` as a bare `key`, and a number or `false` as `:key="…"` with JSON inside. A list or an object goes in the fence's YAML props, the `---` block under its opening line, and in the `:key` form on an inline component, which has no such block. The Comark adapter reads each back as the same value. A `bound` prop is printed as `:key="key"`, a path to its own name, so the data that was written reads back when it is given as `data`. The Markdown adapter writes props as YAML front matter, and its body without the escapes only Comark needs: a `{`, a footnote's `[^1]` and the `[!NOTE]` that opens an alert stay as written.
- **The Comark adapter** reads a finished file as written and runs Comark's auto-close only with `partial`. A fence named like an HTML tag (`::a`, `::code`) reads as that tag, because Comark's tree does not tell them apart.
- **An issue's line** is the line of the list item or table row it is in, else of the fragment's node, else of the block. The Markdown adapter gives every node a line and the Comark adapter gives none. The CLI has the file's text, so it gives a fence the line of its opening `::name`: it pairs the blocks and the openers of one name in order, and leaves the line off when their counts differ.
- **Issue order.** One block's issues come in this order: an unknown variant; the props that are written, in source order; the missing props, in schema order; the fragments, in schema order, each nested block's issues in the same order inside it, and the blocks a `richText` does not take at its place; unexpected content, in document order; the block's checks, in pipe order. An adapter gives `props` in source order and adds `Block.written` when an attribute was left out of it.
- **Messages** are built by the core: block name, its label (the first heading, else a `title` prop), the path in words, what is wrong, the fix. `regex` and `check` supply their own fix. The same parts are fields of the issue, so a consumer that names its blocks another way builds its own sentence from `where`, `problem` and `fix`.
- **Block checks** all run, whatever else the block got wrong. A check that throws is a `check` issue with its `id` as `rule` and a problem that names it, ``the check `in-range` threw "mine".``, or `a check threw "mine".` without an `id`; the same holds for a `check` on an atom. The output a check reads refuses a key that has an issue: a missing or invalid prop or fragment, and a list that dropped an item. A check that reads one is left out, with its fix and its path, because that key is already reported; one that reads only sound keys runs. An unknown prop and unexpected content stop no check. Inside a nested block the same holds key by key: `marks[1].at` is refused when that block's `at` has an issue, and the other marks are read. The keys are fixed before the first check, so a check that depends on another must test for it itself. With `partial` they wait until nothing is pending.
- **`nodesOf`** reads a map kept beside the output, so the output stays the plain data `write` takes. `safeParse` keeps a sound node as the adapter's own object, which is how `sourceOf` finds it from the output; a node with a field of the wrong type is read as a copy.
- **Bound props** resolve as Comark's renderers do: JSON first, else a path into `{ frontmatter, meta, ...data }`. A path whose data throws is unbound, and a prop named `__proto__` is a prop. A bound value Comark leaves out as unsafe (a `javascript:` `href`) is left out of `props` and kept in `Block.unsafe`, and so is an attribute written with such a value. Comark's parser removes both from the tree, so `read` adds a plugin that notes every attribute under the element's `$.written` before Comark's `security` plugin runs; a noted attribute the tree no longer has was refused. A prop bound to a path is named in `Block.bound`; one bound to JSON, as `write` prints a number, is not. `from` asks Comark's resolver about the bindings its node still has. `write` keeps `unbound`, `unsafe`, `bound` and `written` on a nested block's node, so a block read from it reports the same issue.
- **`propsOf`** reads the schema as data. A prop or fragment is `required` unless it is optional or the block has variants; a fallback is the Vue `default`; a Standard Schema prop is `{ type }` alone, with the constructor for the one `type` its output JSON Schema names and `null` without one; the `richText()` key is left out. The runtime `type` is `String`, `Number`, `Boolean`, `Array` or `Object`, by what the atom outputs. In the types a prop with a fallback is `required`, because the output type does not tell it from a required one.
- **The renderers** share `src/draw.ts`, which turns nodes into tags as plain data, so each binding only creates elements. A block with no entry in `components` renders its content. `markshape/svelte` ships `Nodes.svelte` as source, which the app compiles with its own Svelte.
- **`partial`** holds back `fragment-missing` and `prop-missing` into `pending`, and every issue on the block's last node. `success` is `false` while anything is pending. The option alone decides, whatever `open` says: pass `{ partial: block.open }` to hold back only the block still being written.
- **The CLI** loads `markshape.config.ts` from the current folder with Node's own type stripping, checks fences with `blocks` and whole files with `files`, and ignores fences whose name no schema has. Globs and the keys of `files` are read from the current folder. `comark` is loaded only when the config has `blocks`. Output goes through readerly: an issue is an error diagnostic with its code, file and line, and `prompt` prints a file's schema as the Markdown adapter writes it.

## Out of scope

MDX. Adapters for remark-directive and Markdoc, which the `Adapter` interface allows outside this package. Angular. A visual editor and a UI component set. Line numbers inside a Comark fence, which `comark-linter` adds; the CLI gives the line of the fence. Async validators: a prop validator that returns a promise is `prop-invalid`. Splitting on any heading but `##`. HTML comments as block delimiters. Porting `comark-ui`'s readers and the `comark-blocks` migration guide, which live in that repository.
