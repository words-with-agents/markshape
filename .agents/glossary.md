# Glossary

The words markshape's code, docs and messages use for its own parts.

Presets: tech, inclusive

## Schema
What: The description of one Markdown component, written once with atoms.
How: A schema is data, a frozen plain object. Say schema for the whole component and atom for one function in it.

## Block
What: One component in a Markdown file: a name, its props and its child nodes.
How: An adapter reads blocks from a file. `m.block()` defines the schema of one.

## Prop
What: A named value on a block, from a fence attribute or front matter.
How: A prop is data the component branches on. Markdown inside the block is a fragment.

## Fragment
What: A named piece of the Markdown inside a block, such as its heading or its list.
How: A fragment claims nodes by type, not by position.

## Part
What: What an atom reads from the inline content inside a fragment, such as the label of a list item.

## Atom
What: One small function that describes a prop, a fragment, a part or a limit, such as `heading()` or `maxWords()`.

## Action
What: A step added to an atom with `pipe()`: a limit such as `minLength(1)`, or `meta()`, which holds labels and checks nothing.

## Variant
What: A block whose shape depends on the value of one prop.

## Rich text
What: Markdown kept as nodes, so bold and links reach the component. As a fragment it is the Markdown no other fragment claimed, the only content that reaches the component's slot.

## Node
What: One element of the neutral tree that adapters produce and the core reads.
How: Nodes is a list of them, and the name of the component that renders one.

## Adapter
What: The code that says where a block sits in a file: a Comark fence, a whole Markdown file, or a heading section.

## Issue
What: One problem found in a block: a stable code, a path, and one sentence that names the fix.
Avoid:
- violation

## Pending
What: A fragment that has not arrived yet while a model is still writing the block.

## Library
What: The set of block schemas an agent may write, from which the instructions are generated.

## Report
What: The versioned JSON document the CLI prints with `--json`.
