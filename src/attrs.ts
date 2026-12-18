// Shared by the adapters and `stringify`, which must agree on the shape of a node's `attrs`.

/** Parsers say "none" with `null` or `undefined`; the node model leaves the key out. */
export function defined(attrs: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(attrs).filter(([, value]) => value != null));
}

/** Props are a plain object; YAML and a hand-built node can hold anything else. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
