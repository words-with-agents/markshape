// `markshape/json-render`: block schemas as the entries of a json-render catalog, and a spec as the
// blocks its Markdown would give. A spec and a catalog entry are plain JSON, so no package of
// json-render is loaded: `z.fromJSONSchema` turns an entry's props into the Zod its catalog takes.
import { isRecord } from "./attrs.ts";
import {
  MARKDOWN,
  MARKDOWN_DESCRIPTION,
  MARKDOWN_PROPS,
  describe,
  exampleOf,
  fieldsOf,
  libraryOf,
  toBlocks,
  toElement,
  type AdapterError,
  type Element,
} from "./genui.ts";
import type { JsonSchema } from "./json-schema.ts";
import type { BlockSchema } from "./model.ts";
import type { Adapter, Block } from "./types.ts";
import { propOf } from "./write.ts";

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
    const example = exampleOf(schema);
    const slots = fieldsOf(schema).filter((field) => field.slot);
    catalog[name] = {
      ...describe(schema),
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

  function load(source: string, partial = false): { blocks: Block[]; errors: AdapterError[] } {
    const errors: AdapterError[] = [];
    const spec = specOf(source);
    if (!spec) {
      const message = "The source is not a spec as JSON, nor lines of JSON patches.";
      return { blocks: [], errors: [{ code: "not-json", message }] };
    }
    const elements = isRecord(spec.elements) ? spec.elements : {};
    const { root } = spec;

    /** Whether `key` names an element a block can hold. What it finds wrong goes to `errors`. */
    const known = (key: unknown, parent?: Element, path: string[] = []): key is string => {
      const raw = typeof key === "string" ? elements[key] : undefined;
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
          message: `The element "${key}" is a ${String(raw.type)}, and the blocks give ${names.slice(0, -1).join(", ")} and ${names.at(-1)}. It is left out.`,
          element: key,
        });
        return false;
      }
      return true;
    };

    const build = (key: string, path: string[]): Element => {
      const raw = isRecord(elements[key]) ? elements[key] : {};
      const element: Element = { type: String(raw.type), id: key, props: {}, slots: {} };
      for (const field of IGNORED) {
        if (raw[field] === undefined) continue;
        errors.push({
          code: "ignored-field",
          message: `The element "${key}" has "${field}", which Markdown has no place for. It is ignored.`,
          element: key,
        });
      }
      for (const [name, value] of Object.entries(isRecord(raw.props) ? raw.props : {})) {
        if (!isRecord(value) || !Object.keys(value).some((one) => one.startsWith("$"))) {
          element.props[name] = value;
        } else if (typeof value.$state === "string") {
          const keys = keysOf(value.$state);
          const found = keys.reduce<unknown>(
            (data, one) => (isRecord(data) ? data[one] : undefined),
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
      const lists = [
        ...Object.entries(isRecord(raw.slots) ? raw.slots : {}),
        ["default", raw.children] as const,
      ];
      for (const [name, keys] of lists) {
        const children = Array.isArray(keys) ? keys : [];
        const field = slots.find(({ key: own, slot }) =>
          name === "default" ? slot?.body : own === name,
        );
        if (!field) {
          if (children.length === 0) continue;
          errors.push({
            code: "unknown-slot",
            message: `The element "${key}" has ${name === "default" ? "children" : `the slot "${name}"`}, and a ${element.type} takes ${slots.length === 0 ? "none" : slots.map(({ key: own, slot }) => (slot?.body ? "children" : `the slot "${own}"`)).join(", ")}. They are left out.`,
            element: key,
          });
          continue;
        }
        const inner = [...path, key];
        element.slots[field.key] = children
          .filter((child) => known(child, element, inner))
          .map((child) => build(child, inner));
      }
      return element;
    };

    if (!known(root)) return { blocks: [], errors };
    const tree = build(root, []);
    // Prose alone belongs to no block.
    return { blocks: library.has(tree.type) ? toBlocks(tree, library) : [], errors };
  }

  return {
    name: "json-render",
    read: (source, options) => load(source, options?.partial).blocks,
    errors: (source) => load(source).errors,
    write(block) {
      const elements: Record<string, unknown> = {};
      const state: Record<string, unknown> = {};
      const counts = new Map<string, number>();
      const add = (element: Element): string => {
        const schema = library.get(element.type);
        const name = schema?.name ?? "markdown";
        const count = (counts.get(name) ?? 0) + 1;
        if (element.id === undefined) counts.set(name, count);
        const key = element.id ?? `${name}-${count}`;
        const props = { ...element.props };
        for (const [prop, path] of Object.entries(element.bound ?? {})) {
          const keys = path.split(".");
          const last = keys.pop() ?? prop;
          let data = state;
          for (const one of keys) {
            const next = data[one];
            data = isRecord(next) ? next : (data[one] = {});
          }
          data[last] = propOf(props, prop);
        }
        for (const [prop, path] of Object.entries({ ...element.unbound, ...element.bound })) {
          props[prop] = { $state: `/${path.split(".").join("/")}` };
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
      const root = add(toElement(block, library));
      const data = Object.keys(state).length > 0 ? { state } : {};
      return JSON.stringify({ root, elements, ...data }, null, 2);
    },
  };
}

/** The keys of a JSON Pointer, such as `/team/lead`. */
function keysOf(pointer: string): string[] {
  return pointer
    .split("/")
    .slice(1)
    .map((key) => key.replaceAll("~1", "/").replaceAll("~0", "~"));
}

/** The spec a source holds: one JSON object, or what its lines of JSON patches build. */
function specOf(source: string): Record<string, unknown> | undefined {
  const whole = json(source);
  if (whole !== undefined) return isRecord(whole) ? whole : undefined;
  const spec: Record<string, unknown> = {};
  let applied = false;
  for (const line of source.split("\n")) {
    // A line that is not JSON is one a model has not finished.
    const patch = json(line);
    if (!isRecord(patch) || typeof patch.path !== "string") continue;
    const keys = keysOf(patch.path);
    const last = keys.pop();
    let target: unknown = spec;
    for (const key of keys) {
      if (!isRecord(target)) break;
      target = target[key] ??= {};
    }
    if (last === undefined) continue;
    applied = true;
    if (Array.isArray(target)) {
      const index = last === "-" ? target.length : Number(last);
      if (patch.op === "add") target.splice(index, 0, patch.value);
      else if (patch.op === "remove") target.splice(index, 1);
      else target[index] = patch.value;
    } else if (isRecord(target)) {
      if (patch.op === "remove") delete target[last];
      else target[last] = patch.value;
    }
  }
  return applied ? spec : undefined;
}

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
