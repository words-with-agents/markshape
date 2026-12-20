// Shared by the adapters and `stringify`, which must agree on the shape of a node's `attrs`.

const EMPTY_MAP: ReadonlyMap<string, unknown> = new Map();

/** Parsers say "none" with `null` or `undefined`; the node model leaves the key out. */
export function defined(attrs: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key in attrs) {
    if (Object.hasOwn(attrs, key)) {
      const value = attrs[key];
      if (value != null) out[key] = value;
    }
  }
  return out;
}

/**
 * The entries of a record that came from outside: a getter that throws gives `UNREADABLE`, and a
 * value that is no record gives none.
 */
export function entriesOf(value: unknown): ReadonlyMap<string, unknown> {
  if (value === undefined || value === null || !isRecord(value)) return EMPTY_MAP;
  try {
    let out: Map<string, unknown> | undefined;
    for (const key in value) {
      if (Object.hasOwn(value, key)) {
        out ??= new Map();
        out.set(key, value[key]);
      }
    }
    return out ?? EMPTY_MAP;
  } catch {
    // A throwing getter or proxy: fall back to reading each key individually so sound keys stay.
  }
  const out = new Map<string, unknown>();
  try {
    for (const key of Object.keys(value)) out.set(key, peek(value, key));
  } catch {
    // A proxy that refuses to list its keys has none to read.
  }
  return out.size === 0 ? EMPTY_MAP : out;
}

export const UNREADABLE = Symbol("unreadable");

function peek(record: Record<string, unknown>, key: string): unknown {
  try {
    return Reflect.get(record, key);
  } catch {
    return UNREADABLE;
  }
}

/** Props are a plain object; YAML and a hand-built node can hold anything else. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  try {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    // `Array.isArray` throws on a revoked proxy, which holds nothing to read.
    return false;
  }
}

/** A JSON literal cannot be undefined, so the caller can tell a path from any literal. */
export function jsonLiteral(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    // Comark also writes paths into the page's data as bindings.
    return undefined;
  }
}
