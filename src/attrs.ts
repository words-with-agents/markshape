// Shared by the adapters and `stringify`, which must agree on the shape of a node's `attrs`.

const EMPTY_MAP: ReadonlyMap<string, unknown> = new Map();

export const UNREADABLE = Symbol("unreadable");

/** Own property lookup that never falls back to `Object.prototype`. */
export function own<T>(
  record: Readonly<Record<string, T>> | undefined,
  key: string,
): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Parsers say "none" with `null` or `undefined`; the node model leaves the key out. */
export function defined(attrs: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(attrs).filter(([, value]) => value != null));
}

/** Parses JSON, returning `undefined` on syntax errors (valid JSON never parses to `undefined`). */
export function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The entries of a record that came from outside: a getter that throws gives `UNREADABLE`, and a
 * value that is no record gives none.
 */
export function entriesOf(value: unknown): ReadonlyMap<string, unknown> {
  if (!isRecord(value)) return EMPTY_MAP;
  const out = new Map<string, unknown>();
  try {
    for (const [key, val] of Object.entries(value)) out.set(key, val);
    return out.size ? out : EMPTY_MAP;
  } catch {
    // A throwing getter or proxy: fall back to reading each key individually so sound keys stay.
  }
  try {
    for (const key of Object.keys(value)) {
      try {
        out.set(key, Reflect.get(value, key));
      } catch {
        out.set(key, UNREADABLE);
      }
    }
  } catch {
    // A proxy that refuses to list its keys has none to read.
  }
  return out.size ? out : EMPTY_MAP;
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
