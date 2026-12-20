// Shared by the adapters and `stringify`, which must agree on the shape of a node's `attrs`.

const EMPTY_MAP: ReadonlyMap<string, unknown> = new Map();

/** Parsers say "none" with `null` or `undefined`; the node model leaves the key out. */
export function defined(attrs: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(attrs).filter(([, value]) => value != null));
}

/** Schema options keep an explicit null, unlike a parser's empty attribute. */
export function present<T extends object>(fields: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key in fields) {
    if (Object.hasOwn(fields, key) && fields[key] !== undefined) out[key] = fields[key];
  }
  return out;
}

export function mapValues<T, U>(
  record: Readonly<Record<string, T>>,
  map: (value: T, key: string) => U,
): Record<string, U> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value, key)]));
}

export function propOf<T>(
  record: Readonly<Record<string, T>> | undefined,
  key: string,
): T | undefined;
export function propOf(record: unknown, key: string): unknown;
export function propOf(record: unknown, key: string): unknown {
  return isRecord(record) && Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * The entries of a record that came from outside: a getter that throws gives `UNREADABLE`, and a
 * value that is no record gives none.
 */
export function entriesOf(value: unknown): ReadonlyMap<string, unknown> {
  if (!isRecord(value)) return EMPTY_MAP;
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
