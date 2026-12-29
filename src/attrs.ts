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
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null") return null;
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c !== 32 && c !== 9 && c !== 10 && c !== 13) break;
    i++;
  }
  if (i === text.length) return undefined;
  const first = text.charCodeAt(i);
  if (
    first !== 123 && // {
    first !== 91 && // [
    first !== 34 && // "
    first !== 45 && // -
    (first < 48 || first > 57) && // 0-9
    !(first === 116 && text.startsWith("true", i)) &&
    !(first === 102 && text.startsWith("false", i)) &&
    !(first === 110 && text.startsWith("null", i))
  ) {
    return undefined;
  }
  // A record a model still writes: `JSON.parse` would read all of it to throw.
  if (first === 123 && !text.trimEnd().endsWith("}")) return undefined;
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
  let keys: string[];
  try {
    keys = Object.keys(value);
  } catch {
    // A proxy that refuses to list its keys has none to read.
    return EMPTY_MAP;
  }
  if (keys.length === 0) return EMPTY_MAP;
  const out = new Map<string, unknown>();
  for (const key of keys) {
    try {
      out.set(key, Reflect.get(value, key));
    } catch {
      out.set(key, UNREADABLE);
    }
  }
  return out;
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

export const mapValues = <T, U>(
  record: Readonly<Record<string, T>>,
  map: (value: T, key: string) => U,
): Record<string, U> =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value, key)]));
