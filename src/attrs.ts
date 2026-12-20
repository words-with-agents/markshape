const EMPTY_MAP: ReadonlyMap<string, unknown> = new Map();

export const UNREADABLE = Symbol("unreadable");

export function defined(attrs: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(attrs).filter(([, value]) => value != null));
}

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

export function isRecord(value: unknown): value is Record<string, unknown> {
  try {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    // `Array.isArray` throws on a revoked proxy, which holds nothing to read.
    return false;
  }
}
