# Block Description

**Status: draft, version 0.** This document and `block-description.schema.json` may change in any release of markshape. Nothing here is a promise yet: build on it only if you can follow the changes.

## Purpose

A Block Description is a JSON document that says what one Markdown component takes: its props, its content, its limits and its labels. It says nothing about syntax, so it fits a Comark fence, a plain Markdown file or a heading section alike. An editor, a form, a catalog or a prompt can read it without running TypeScript.

`toDescription(schema)` and `fromDescription(description)` from `markshape/description` convert between a markshape block schema and this document. The rebuilt schema reads Markdown as the original does, except that a `check` is a function and is not data.

## The document

```ts
interface BlockDescription {
  markshape: 0; // the version; 0 is a draft
  name: string;
  type?: "frontmatter"; // reads the props and ignores the Markdown
  title?: string;
  description?: string;
  props?: Record<string, Atom>;
  fragments?: Record<string, Atom>; // in schema order, which is document order
  slots?: string[];
  sections?: string[];
  loose?: true;
  example?: unknown; // the output, as `write` takes it
  pipe?: Action[]; // checks on the whole output, and `meta`
  variant?: { key: string; shapes: Shape[] }; // then there are no `props` and `fragments`
  blocks?: Record<string, Body>; // every nested block named below, once, by name
  partial?: true; // something could not be described as data
}
```

A `Shape` is a `BlockDescription` without `markshape`, `name`, `blocks` and `partial`.

An `Atom` is `{ type, ...options }` and the atom's own data, with `optional`, `fallback` and `pipe` when it has them. The types are `string`, `number`, `boolean`, `picklist` (`options`), `flag` and `bound` (`of`), `richText` (`blocks`), `text`, `entry` (`shape`, `separator`), `heading` (`part`, `depth`), `paragraph` (`part`), `list` (`part`, `ordered`), `table` (`columns`, `rest`), `code` (`lang`), `image`, `link`, `quote` and `array` (`of`). A nested block is `{ type: "block", name }`, where `name` is a key of `blocks`; `array` of one block has that as `of`, and of several a list of them. `array` of anything else has an atom as `of`.

An `Action` is `{ type, ...options }`: `minLength`, `maxLength`, `maxWords`, `minValue` and `maxValue` with a `value`; `integer`; `url`; `regex` with `source`, `flags`, `fix` and `id`; `missing` with `fix` and `id`; `meta` with a `meta` object; and `check` with `fix` and `id`.

## Labels

`title` and `description` of a block sit on the block. Every other label, and the labels of a prop or a fragment, are a `meta` action in its `pipe`: `{ "type": "meta", "meta": { "title": "Name", "placeholder": "Ada" } }`. `title`, `description`, `placeholder`, `examples`, `icon`, `group` and `widget` are known; any other key is the producer's own.

## What is not data

| In the schema                                        | In the description                                                      |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| the function of a `check`                            | `{ "type": "check", "id", "fix" }`, and `partial: true`                 |
| a `fix` written as a function                        | left out, and `partial: true`                                           |
| a `RegExp`                                           | `source` and `flags`                                                    |
| a prop from another validator library (Zod, Valibot) | `{ "type": "standard", "required", "jsonSchema" }`, and `partial: true` |

`partial: true` means a consumer can show, edit and write the block, but a check it runs from the description alone is weaker than the producer's. A `standard` prop gives its JSON Schema (draft 2020-12) in `jsonSchema` when its library can, and `required` says whether it refuses a missing value.

## Reading it

A consumer ignores a key it does not know, an action type it does not know and a `meta` key it does not know, and reads an atom type it does not know as `richText`. That is how a later version can add to this one.

Fragments claim nodes as `SPEC.md` of markshape says, never by index: in schema order each takes the first unclaimed node it can read, specific ones before `richText`, which takes the rest. Sections and slots are the fragments named in `sections` and `slots`.

## Versioning

`markshape: 0` is a draft. A version with a promise will be `1`, and from then on a change that breaks a reader gets a new number and an addition does not. Until then any release may change this document.

The JSON Schema in `block-description.schema.json` (draft 2020-12) is the checkable form of the document above. A producer emits a document valid against it.
