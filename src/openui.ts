// `markshape/openui`: block schemas as an OpenUI library, and a program in the OpenUI language as
// the blocks its Markdown would give.
// The library is the plain JSON OpenUI documents, and the program is read here, so no package of
// OpenUI is loaded. Only what a program states is read: a value, a component and a reference. What
// OpenUI computes when it renders is reported and left out.
import { isRecord, own } from "./attrs.ts";
import {
  MARKDOWN,
  MARKDOWN_DESCRIPTION,
  MARKDOWN_PROPS,
  blocksOf,
  describe,
  elementKeys,
  fieldsOf,
  libraryOf,
  listNames,
  toBlocks,
  toElement,
  type AdapterError,
  type Element,
  type Field,
  type Progress,
} from "./genui.ts";
import { objectSchema, type JsonSchema } from "./json-schema.ts";
import type { BlockSchema } from "./model.ts";
import type { Adapter, Block } from "./types.ts";

export type { AdapterError } from "./genui.ts";
export type { Adapter, Block } from "./types.ts";

/** What a slot takes: one component, one of several, or a list of them. */
export type ComponentRef =
  | { $ref: string }
  | { anyOf: ComponentRef[] }
  | { type: "array"; items: ComponentRef };

/** The arguments of a component: the order of `properties` is the order they are written in. */
export interface ComponentSchema extends Omit<JsonSchema, "properties"> {
  properties: Record<string, JsonSchema | ComponentRef>;
}

/** An OpenUI library as JSON: what its `toSpec()` gives, for its prompt and its parser. */
export interface LibrarySpec {
  root?: string;
  components: Record<string, { signature: string; description?: string }>;
  schema: {
    $defs: Record<string, ComponentSchema>;
    properties: Record<string, { $ref: string }>;
  };
}

/** What `openui()` returns: an `Adapter` whose `read` answers at once. */
export interface OpenUIAdapter extends Adapter {
  /** With `partial`, a block that names a statement the program does not have yet is `open`. */
  read(source: string, options?: { partial?: boolean }): Block[];
  /** What `read` left out of `source`, and why. */
  errors(source: string): AdapterError[];
}

type Expression =
  | { kind: "value"; value: string | number | boolean | null }
  | { kind: "array"; items: Expression[] }
  | { kind: "object"; entries: [string, Expression][] }
  | { kind: "call"; name: string; args: Expression[] }
  | { kind: "reference"; name: string };

const NAME = /^[A-Za-z_]\w*$/;
const ESCAPES = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" } satisfies Record<string, string>;

/** Required before optional, and fragments before props in each half. */
function paramsOf(schema: BlockSchema): Field[] {
  const rank = (f: Field) => (f.required ? 0 : 2) + (f.fragment ? 0 : 1);
  return fieldsOf(schema).sort((a, b) => rank(a) - rank(b));
}

/** One component per block and per block nested in them, and `Markdown` for the prose between them. */
export function toLibrarySpec(
  blocks: readonly BlockSchema[],
  options?: { root?: string },
): LibrarySpec {
  const library = libraryOf(blocks);
  const names = [...library.keys(), MARKDOWN];
  const root = [...library].find(([, schema]) => schema.name === options?.root)?.[0];
  if (options?.root !== undefined && root === undefined) {
    throw new TypeError(
      `The root ${JSON.stringify(options.root)} is not one of the blocks ${[...library.values()].map((one) => one.name).join(", ")}.`,
    );
  }
  const spec: LibrarySpec = {
    ...(root !== undefined && { root }),
    components: {},
    schema: { $defs: {}, properties: {} },
  };
  const add = (name: string, description: string | undefined, schema: ComponentSchema): void => {
    spec.components[name] = {
      signature: `${name}(${parameters(schema)})`,
      ...(description !== undefined && { description }),
    };
    spec.schema.$defs[name] = { ...schema, ...(description !== undefined && { description }) };
    spec.schema.properties[name] = { $ref: `#/$defs/${name}` };
  };
  for (const [name, schema] of library) {
    const params = paramsOf(schema);
    const { description, props } = describe(schema, params);
    const fields = params.map(({ key, required, json, slot }) => {
      if (!slot) return { key, required, json };
      const refs = (slot.types ?? names).map((type) => ({ $ref: `#/$defs/${type}` }));
      const one: ComponentRef = refs.length === 1 ? refs[0]! : { anyOf: refs };
      const ref: ComponentRef = slot.many ? { type: "array", items: one } : one;
      return { key, required, json: ref };
    });
    add(name, description, { ...props, ...objectSchema<JsonSchema | ComponentRef>(fields) });
  }
  // SAFETY: `MARKDOWN_PROPS` is an object schema, whose `properties` are set.
  add(MARKDOWN, MARKDOWN_DESCRIPTION, MARKDOWN_PROPS as ComponentSchema);
  return spec;
}

/** A JSON Schema, or a reference to a component, as one shape. */
interface Typed extends JsonSchema {
  $ref?: string;
  anyOf?: Typed[];
  items?: Typed;
  properties?: Record<string, Typed>;
}

/** A JSON Schema as the type an OpenUI signature shows. */
function typeOf(schema: Typed): string {
  if (schema.$ref !== undefined) return schema.$ref.slice("#/$defs/".length);
  if (schema.anyOf) return schema.anyOf.map(typeOf).join(" | ");
  if (schema.type === "array") {
    const item = schema.items ? typeOf(schema.items) : "any";
    return item.includes(" | ") ? `(${item})[]` : `${item}[]`;
  }
  if (schema.type === "string") {
    return schema.enum ? schema.enum.map((one) => JSON.stringify(one)).join(" | ") : "string";
  }
  if (schema.type === "number" || schema.type === "integer") return "number";
  if (schema.type === "boolean") return "boolean";
  if (schema.type !== "object") return "any";
  const fields = parameters(schema);
  return fields ? `{${fields}}` : "object";
}

function parameters(schema: Typed): string {
  return Object.entries(schema.properties ?? {})
    .map(([key, one]) => `${key}${schema.required?.includes(key) ? "" : "?"}: ${typeOf(one)}`)
    .join(", ");
}

export function openui(options: { blocks: readonly BlockSchema[] }): OpenUIAdapter {
  const library = libraryOf(options.blocks);
  const names = [...library.keys(), MARKDOWN];

  const paramsByType = new Map([...library].map(([name, schema]) => [name, paramsOf(schema)]));
  let last: Progress<Map<string, Expression>> | undefined;

  function load(source: string, partial = false): { blocks: Block[]; errors: AdapterError[] } {
    const errors: AdapterError[] = [];
    // A late fence can change which lines belong to the program. Compare those lines only.
    const program = programOf(source);
    let progress: Progress<Map<string, Expression>> =
      partial && last && program.startsWith(last.base)
        ? last
        : { base: "", value: new Map(), prose: new Map() };
    last = partial ? progress : undefined;
    const from = progress.base.length;
    for (const [name, text, end] of statementsOf(program.slice(from))) {
      // A `$` name is state the user changes, which a Markdown file does not have.
      const expression = name.startsWith("$") ? undefined : expressionOf(text);
      if (end !== undefined) progress.base = program.slice(0, from + end);
      // More of the last statement can still come, so the next read does not go on from it.
      else if (expression) progress = { ...progress, value: new Map(progress.value) };
      // The later of two statements with one name wins.
      if (expression) {
        progress.value.set(name, expression);
        progress.found = undefined;
      } else {
        errors.push({
          code: "expression",
          message: `The statement "${name}" is more than values, components and references: OpenUI computes it when it renders. It is left out.`,
          element: name,
        });
      }
    }

    if (progress.found) return { blocks: blocksOf(progress.found), errors };
    const statements = progress.value;

    /** What a reference leads to, with the name of the statement that holds it. */
    const follow = (
      expression: Expression,
      path: readonly string[],
      holder?: Element,
    ): { found: Expression; id?: string; path: readonly string[] } | undefined => {
      let found = expression;
      let id: string | undefined;
      const seen = [...path];
      while (found.kind === "reference") {
        const { name } = found;
        const next = statements.get(name);
        if (seen.includes(name)) {
          errors.push({
            code: "cycle",
            message: `The statement "${seen.at(-1)}" refers to "${name}", which holds it. The reference is left out.`,
            element: seen.at(-1),
          });
          return undefined;
        }
        if (!next) {
          if (holder && partial) holder.open = true;
          errors.push({
            code: "missing-reference",
            message: `The statement "${seen.at(-1)}" refers to "${name}", and the program has no such statement.`,
            element: seen.at(-1),
          });
          return undefined;
        }
        seen.push(name);
        id = name;
        found = next;
      }
      return { found, ...(id !== undefined && { id }), path: seen };
    };

    const data = (expression: Expression, path: readonly string[]): unknown => {
      const target = follow(expression, path);
      if (!target) return undefined;
      const { found } = target;
      if (found.kind === "value") return found.value;
      if (found.kind === "array") {
        return found.items.map((item) => data(item, target.path)).filter((v) => v !== undefined);
      }
      if (found.kind === "object") {
        return Object.fromEntries(
          found.entries.map(([key, value]) => [key, data(value, target.path)]),
        );
      }
      errors.push({
        code: "component-in-data",
        message: `The statement "${target.path.at(-1)}" has the component ${found.name} where its block takes data. It is left out.`,
        element: target.path.at(-1),
      });
      return undefined;
    };

    const component = (
      expression: Expression,
      path: readonly string[],
      holder?: Element,
      body = false,
    ): Element | undefined => {
      const target = follow(expression, path, holder);
      if (!target) return undefined;
      const { found, id } = target;
      const ownFields = { ...(id !== undefined && { id }), props: {}, slots: {} };
      // A string among the children of a block is its prose.
      if (body && found.kind === "value" && typeof found.value === "string") {
        return { type: MARKDOWN, ...ownFields, props: { content: found.value } };
      }
      if (found.kind !== "call" || !names.includes(found.name)) {
        errors.push({
          code: "unknown-component",
          message: `The statement "${target.path.at(-1)}" has ${found.kind === "call" ? `the component ${found.name}` : "a value where its block takes a component"}, and the blocks give ${listNames(names)}. It is left out.`,
          element: target.path.at(-1),
        });
        return undefined;
      }
      const element: Element = { type: found.name, ...ownFields };
      const params = paramsByType.get(found.name) ?? [{ key: "content", slot: undefined }];
      params.forEach(({ key, slot }, index) => {
        const arg = found.args[index];
        if (!arg || (arg.kind === "value" && arg.value === null)) return;
        if (!slot) {
          element.props[key] = data(arg, target.path);
          return;
        }
        const list = follow(arg, target.path, element);
        if (!list) return;
        const items = list.found.kind === "array" ? list.found.items : [arg];
        const innerPath = list.found.kind === "array" ? list.path : target.path;
        element.slots[key] = items.flatMap(
          (item) => component(item, innerPath, element, slot.body) ?? [],
        );
      });
      return element;
    };

    // Without a `root` statement, the first one that is a block stands for it.
    const [name, entry] = statements.has("root")
      ? ["root", statements.get("root")]
      : ([...statements].find(([, one]) => one.kind === "call" && library.has(one.name)) ?? []);
    if (name === undefined || !entry) {
      return {
        blocks: [],
        errors: [
          ...errors,
          {
            code: "missing-root",
            message: "The program has no root statement, and no statement that is a block.",
          },
        ],
      };
    }
    const tree = component(entry, [name]);
    // Prose alone belongs to no block.
    return {
      blocks: tree && library.has(tree.type) ? toBlocks(tree, library, progress) : [],
      errors,
    };
  }

  return {
    name: "openui",
    read: (source, options) => load(source, options?.partial).blocks,
    errors: (source) => load(source).errors,
    write(block) {
      const statements: string[] = [];
      const tree = toElement(block, library);
      // The entry is always `root`, so the id of the block itself has no place.
      tree.id = "root";
      const keyOf = elementKeys(tree);
      const call = (element: Element): string => {
        const schema = library.get(element.type);
        const args = schema
          ? paramsOf(schema).map(({ key, slot }) => {
              if (!slot) return literal(element.props[key]);
              const items = (element.slots[key] ?? []).map(place);
              return !slot.many
                ? (items[0] ?? "null")
                : items.length === 0
                  ? "null"
                  : `[${items.join(", ")}]`;
            })
          : [literal(element.props.content)];
        // An argument that is left out is `null`, and the last ones are not written at all.
        while (args.at(-1) === "null") args.pop();
        return `${element.type}(${args.join(", ")})`;
      };
      /** A component with an id is a statement of that name, written before the one that refers to it. */
      const place = (element: Element): string => {
        const text = call(element);
        if (element.id === undefined) return text;
        const base = element.id
          .replaceAll(/\W/g, "_")
          .replace(/^(?=[\dA-Z]|root$|true$|false$|null$)/, "_");
        const name = keyOf(element, base || "_", `${base}_`);
        statements.push(`${name} = ${text}`);
        return name;
      };
      return [`root = ${call(tree)}`, ...statements].join("\n");
    },
  };
}

function literal(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(literal).join(", ")}]`;
  if (isRecord(value)) {
    return `{${Object.entries(value)
      .map(([k, v]) => `${NAME.test(k) ? k : JSON.stringify(k)}: ${literal(v)}`)
      .join(", ")}}`;
  }
  return value === undefined ? "null" : JSON.stringify(value);
}

/** Only the lines inside code fences count when any are present. */
function programOf(source: string): string {
  if (!source.includes("```")) return source;
  const lines = source.split("\n");
  const fenced: string[] = [];
  let inside = false;
  for (const line of lines) {
    if (line.trimStart().startsWith("```")) inside = !inside;
    else if (inside) fenced.push(line);
  }
  return fenced.length > 0 ? fenced.join("\n") : source;
}

/**
 * The `name = expression` statements of a program. A newline ends one outside brackets and
 * strings, `//` and `#` start a comment, and a line of another shape is skipped, as OpenUI does.
 * The third part is where the line after the statement starts, which the last one may not have.
 */
function statementsOf(program: string): [string, string, number?][] {
  const found: [string, string, number?][] = [];
  let text = "";
  let depth = 0;
  let quote = "";
  const end = (next?: number): void => {
    const match = /^\s*([A-Za-z_$][\w$]*)\s*=(?!=)([\s\S]*)$/.exec(text);
    if (match?.[1] !== undefined) found.push([match[1], match[2] ?? "", next]);
    text = "";
    depth = 0;
  };
  for (let at = 0; at < program.length; at++) {
    const char = program.charAt(at);
    if (quote) {
      if (char === "\\") text += program.charAt(at++);
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "#" || program.startsWith("//", at)) {
      const nl = program.indexOf("\n", at);
      at = (nl === -1 ? program.length : nl) - 1;
      continue;
    } else if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) depth--;
    else if (char === "\n" && depth <= 0) {
      end(at + 1);
      continue;
    }
    text += program.charAt(at);
  }
  end();
  return found;
}

/** The expression a statement holds, or nothing when it is more than values, components and references. */
function expressionOf(text: string): Expression | undefined {
  let at = 0;
  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const match = pattern.exec(text)?.[0];
    if (match !== undefined) at = pattern.lastIndex;
    return match;
  };
  const string = (): string | undefined =>
    take(/"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'/y)
      ?.slice(1, -1)
      .replaceAll(/\\(u[\dA-Fa-f]{4}|[\s\S])/g, (_, escaped: string) =>
        escaped.length > 1
          ? String.fromCharCode(Number.parseInt(escaped.slice(1), 16))
          : (own(ESCAPES, escaped) ?? escaped),
      );
  /** Expressions up to `close`. A comma between two of them is optional. */
  const list = (close: string): Expression[] | undefined => {
    const items: Expression[] = [];
    for (;;) {
      take(/[\s,]*/y);
      if (text.charAt(at) === close) {
        at++;
        return items;
      }
      const item = expression();
      if (!item) return undefined;
      items.push(item);
    }
  };
  const expression = (): Expression | undefined => {
    take(/\s*/y);
    const quoted = string();
    if (quoted !== undefined) return { kind: "value", value: quoted };
    const number = take(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y);
    if (number !== undefined) return { kind: "value", value: Number(number) };
    if (take(/\[/y)) {
      const items = list("]");
      return items && { kind: "array", items };
    }
    if (take(/\{/y)) {
      const entries: [string, Expression][] = [];
      for (;;) {
        take(/[\s,]*/y);
        if (take(/\}/y)) return { kind: "object", entries };
        const key = take(/[A-Za-z_]\w*/y) ?? string();
        const value = key !== undefined && take(/\s*:/y) ? expression() : undefined;
        if (key === undefined || !value) return undefined;
        entries.push([key, value]);
      }
    }
    const name = take(/[A-Za-z_]\w*/y);
    if (name === undefined) return undefined;
    if (name === "true" || name === "false") return { kind: "value", value: name === "true" };
    if (name === "null") return { kind: "value", value: null };
    if (!take(/\(/y)) return { kind: "reference", name };
    const args = list(")");
    return args && { kind: "call", name, args };
  };
  const whole = expression();
  return whole && take(/\s*$/y) !== undefined ? whole : undefined;
}
