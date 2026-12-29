// `markshape/json-render`: block schemas as the entries of a json-render catalog, and a spec as the
// blocks its Markdown would give.
// A spec and a catalog entry are plain JSON, so no package of json-render is loaded:
// `z.fromJSONSchema` turns an entry's props into the Zod its catalog takes.
import { isRecord, own, tryJson } from "./attrs.ts";
import {
  MARKDOWN,
  MARKDOWN_DESCRIPTION,
  MARKDOWN_PROPS,
  blocksOf,
  describe,
  elementKeys,
  exampleOf,
  fieldsOf,
  libraryOf,
  listNames,
  toBlocks,
  toElement,
  type AdapterError,
  type Element,
  type Progress,
} from "./genui.ts";
import type { JsonSchema } from "./json-schema.ts";
import type { BlockSchema } from "./model.ts";
import type { Adapter, Block } from "./types.ts";

export type { AdapterError } from "./genui.ts";
export type { Adapter, Block } from "./types.ts";

/** One component of a catalog. `props` is JSON Schema, where json-render takes Zod. */
export interface CatalogEntry {
  props: JsonSchema;
  /** `"default"` when the block takes Markdown and blocks as children, then one name per fragment that is a nested block. */
  slots: string[];
  description?: string;
  example?: Record<string, unknown>;
}

/** What `jsonRender()` returns: an `Adapter` whose `read` answers at once. */
export interface JsonRenderAdapter extends Adapter {
  /**
   * A spec as JSON, or the lines of JSON patches that build one. With `partial`, a block whose
   * child is not in the spec yet is `open`.
   */
  read(source: string, options?: { partial?: boolean }): Block[];
  /** What `read` left out of `source`, and why. */
  errors(source: string): AdapterError[];
}

// What json-render computes when it renders: it has no Markdown form.
const IGNORED = ["visible", "on", "repeat", "watch"];

/** One entry per block and per block nested in them, and `Markdown` for the prose between them. */
export function toCatalog(blocks: readonly BlockSchema[]): Record<string, CatalogEntry> {
  const catalog: Record<string, CatalogEntry> = {};
  for (const [name, schema] of libraryOf(blocks)) {
    const fields = fieldsOf(schema);
    const example = exampleOf(schema, fields);
    const slots = fields.filter((field) => field.slot);
    catalog[name] = {
      ...describe(schema, fields),
      // The body is the element's children, which json-render calls the default slot.
      slots: [
        ...slots.filter((field) => field.slot?.body).map(() => "default"),
        ...slots.filter((field) => !field.slot?.body).map((field) => field.key),
      ],
      ...(example && { example }),
    };
  }
  catalog[MARKDOWN] = { description: MARKDOWN_DESCRIPTION, slots: [], props: MARKDOWN_PROPS };
  return catalog;
}

export function jsonRender(options: { blocks: readonly BlockSchema[] }): JsonRenderAdapter {
  const library = libraryOf(options.blocks);
  const names = [...library.keys(), MARKDOWN];

  let last: Progress<Spec | undefined> | undefined;

  function load(source: string, partial = false): { blocks: Block[]; errors: AdapterError[] } {
    const errors: AdapterError[] = [];
    const start: Progress<Spec | undefined> =
      partial && last && source.startsWith(last.base)
        ? last
        : { base: "", value: undefined, prose: new Map() };
    last = partial ? start : undefined;
    const progress = specOf(source, start, partial);
    if (progress.found) return { blocks: blocksOf(progress.found), errors };
    const spec = progress.value;
    if (!spec) {
      return {
        blocks: [],
        errors: [
          {
            code: "not-json",
            message: "The source is not a spec as JSON, nor lines of JSON patches.",
          },
        ],
      };
    }
    const elements = isRecord(spec.elements) ? spec.elements : {};

    /** Whether `key` names an element a block can hold. What it finds wrong goes to `errors`. */
    const known = (key: unknown, parent?: Element, path: string[] = []): key is string => {
      const raw = typeof key === "string" ? own(elements, key) : undefined;
      if (typeof key !== "string" || !isRecord(raw)) {
        if (parent && partial) parent.open = true;
        errors.push(
          parent
            ? {
                code: "missing-child",
                message: `The element "${parent.id}" has the child ${JSON.stringify(key)}, and the spec has no such element.`,
                element: parent.id,
              }
            : {
                code: "missing-root",
                message: `The spec has no element for its root ${JSON.stringify(key)}.`,
              },
        );
        return false;
      }
      if (path.includes(key)) {
        errors.push({
          code: "cycle",
          message: `The element "${parent?.id}" has "${key}" as a child, which holds it. It is left out.`,
          element: parent?.id,
        });
        return false;
      }
      if (typeof raw.type !== "string" || !names.includes(raw.type)) {
        errors.push({
          code: "unknown-component",
          message: `The element "${key}" is a ${String(raw.type)}, and the blocks give ${listNames(names)}. It is left out.`,
          element: key,
        });
        return false;
      }
      return true;
    };

    const build = (key: string, path: string[]): Element => {
      const entry = own(elements, key);
      const raw = isRecord(entry) ? entry : {};
      const element: Element = { type: String(raw.type), id: key, props: {}, slots: {} };
      for (const field of IGNORED) {
        if (raw[field] !== undefined) {
          errors.push({
            code: "ignored-field",
            message: `The element "${key}" has "${field}", which Markdown has no place for. It is ignored.`,
            element: key,
          });
        }
      }
      for (const [name, value] of Object.entries(isRecord(raw.props) ? raw.props : {})) {
        if (!isRecord(value) || !Object.keys(value).some((one) => one.startsWith("$"))) {
          element.props[name] = value;
        } else if (typeof value.$state === "string") {
          const keys = keysOf(value.$state);
          const found = keys.reduce<unknown>(
            (data, one) => (isRecord(data) ? own(data, one) : undefined),
            spec.state,
          );
          if (found === undefined) (element.unbound ??= {})[name] = keys.join(".");
          else {
            element.props[name] = found;
            (element.bound ??= {})[name] = keys.join(".");
          }
        } else {
          errors.push({
            code: "expression",
            message: `The prop "${name}" of the element "${key}" is computed with ${Object.keys(value).join(", ")}, and only $state has a Markdown form. It is left out.`,
            element: key,
          });
        }
      }
      const schema = library.get(element.type);
      const slots = schema ? fieldsOf(schema).filter((field) => field.slot) : [];
      for (const [name, keys] of [
        ...Object.entries(isRecord(raw.slots) ? raw.slots : {}),
        ["default", raw.children] as const,
      ]) {
        const children = Array.isArray(keys) ? keys : [];
        const field = slots.find(({ key: k, slot }) =>
          name === "default" ? slot?.body : k === name,
        );
        if (!field) {
          if (children.length > 0) {
            errors.push({
              code: "unknown-slot",
              message: `The element "${key}" has ${name === "default" ? "children" : `the slot "${name}"`}, and a ${element.type} takes ${slots.length === 0 ? "none" : slots.map(({ key: k, slot }) => (slot?.body ? "children" : `the slot "${k}"`)).join(", ")}. They are left out.`,
              element: key,
            });
          }
          continue;
        }
        const inner = [...path, key];
        element.slots[field.key] = children
          .filter((child) => known(child, element, inner))
          .map((child) => build(child, inner));
      }
      return element;
    };

    if (!known(spec.root)) return { blocks: [], errors };
    const tree = build(spec.root, []);
    // Prose alone belongs to no block.
    return { blocks: library.has(tree.type) ? toBlocks(tree, library, progress) : [], errors };
  }

  return {
    name: "json-render",
    read: (source, options) => load(source, options?.partial).blocks,
    errors: (source) => load(source).errors,
    write(block) {
      const elements: Record<string, unknown> = Object.create(null);
      const state: Record<string, unknown> = {};
      const tree = toElement(block, library);
      const keyOf = elementKeys(tree);
      const add = (element: Element): string => {
        const schema = library.get(element.type);
        const key = keyOf(element, element.id, `${schema?.name ?? "markdown"}-`);
        const props = { ...element.props };
        for (const [prop, path] of Object.entries(element.bound ?? {})) {
          const keys = path.split(".");
          const last = keys.pop() ?? prop;
          let data = state;
          for (const one of keys) {
            const next = own(data, one);
            if (isRecord(next)) data = next;
            else {
              const child = {};
              setKey(data, one, child);
              data = child;
            }
          }
          setKey(data, last, own(props, prop));
        }
        for (const [prop, path] of Object.entries({ ...element.unbound, ...element.bound })) {
          const keys = path
            .split(".")
            .map((key) => key.replaceAll("~", "~0").replaceAll("/", "~1"));
          props[prop] = { $state: `/${keys.join("/")}` };
        }
        const entry: Record<string, unknown> = { type: element.type, props, children: [] };
        elements[key] = entry;
        const body = schema && fieldsOf(schema).find((field) => field.slot?.body)?.key;
        const slots: Record<string, string[]> = {};
        for (const [slot, children] of Object.entries(element.slots)) {
          if (slot === body) entry.children = children.map(add);
          else if (children.length > 0) slots[slot] = children.map(add);
        }
        if (Object.keys(slots).length > 0) entry.slots = slots;
        return key;
      };
      const root = add(tree);
      return JSON.stringify(
        { root, elements, ...(Object.keys(state).length > 0 && { state }) },
        null,
        2,
      );
    },
  };
}

/** The keys of a JSON Pointer, such as `/team/lead`. */
const keysOf = (pointer: string): string[] =>
  pointer
    .split("/")
    .slice(1)
    .map((key) => key.replaceAll("~1", "/").replaceAll("~0", "~"));

type Spec = Record<string, unknown>;

// Every JSON Pointer segment is data, including names inherited from Object.
function setKey(record: Spec, key: string, value: unknown): void {
  Object.defineProperty(record, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/**
 * The spec a source holds: one JSON object, or what its lines of JSON patches build. `progress`
 * goes on to the last whole line, and what comes back also has the line after it.
 */
function specOf(
  source: string,
  progress: Progress<Spec | undefined>,
  partial: boolean,
): typeof progress {
  const whole = tryJson(source);
  if (whole !== undefined) {
    return { ...progress, value: isRecord(whole) ? whole : undefined, found: undefined };
  }
  const lines = source.slice(progress.base.length).split("\n");
  progress.base = source.slice(0, source.lastIndexOf("\n") + 1);
  for (const [index, line] of lines.entries()) {
    // A line that is not JSON is one a model has not finished.
    const patch = line.trimStart().startsWith("{") ? tryJson(line) : undefined;
    if (!isRecord(patch) || typeof patch.path !== "string") continue;
    const keys = keysOf(patch.path);
    const last = keys.pop();
    if (last === undefined) continue;
    // More of the last line can still come, so the next read does not go on from it.
    if (partial && index === lines.length - 1) {
      progress = { ...progress, value: structuredClone(progress.value) };
    }
    progress.found = undefined;
    let target: unknown = (progress.value ??= {});
    for (const key of keys) {
      if (!isRecord(target)) break;
      if (own(target, key) == null) setKey(target, key, {});
      target = target[key];
    }
    if (Array.isArray(target)) {
      const index = last === "-" ? target.length : Number(last);
      if (patch.op === "add") target.splice(index, 0, patch.value);
      else if (patch.op === "remove") target.splice(index, 1);
      else target[index] = patch.value;
    } else if (isRecord(target)) {
      if (patch.op === "remove") delete target[last];
      else setKey(target, last, patch.value);
    }
  }
  return progress;
}
