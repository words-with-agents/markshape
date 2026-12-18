// Shared by the adapters and `stringify`, which must agree on the shape of a node's `attrs`.

/** Parsers say "none" with `null` or `undefined`; the node model leaves the key out. */
export function defined(attrs: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(attrs).filter(([, value]) => value != null));
}

/**
 * The entries of a record that came from outside: a getter that throws gives `UNREADABLE`, and a
 * value that is no record gives none.
 */
export function entriesOf(value: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (!isRecord(value)) return out;
  try {
    for (const key of Object.keys(value)) out.set(key, peek(value, key));
  } catch {
    // A proxy that refuses to list its keys has none to read.
  }
  return out;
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
