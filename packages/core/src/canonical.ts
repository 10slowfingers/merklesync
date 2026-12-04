/**
 * Deterministic compact JSON serialization.
 * Object keys are sorted lexicographically; undefined object properties are omitted;
 * array order is preserved (undefined array slots serialize as null, matching JSON.stringify).
 */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    let out = '[';
    for (let i = 0; i < value.length; i++) {
      if (i > 0) out += ',';
      const item = value[i];
      out += item === undefined ? 'null' : canonical(item);
    }
    return out + ']';
  }

  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  let out = '{';
  let first = true;
  for (const key of keys) {
    const val = obj[key];
    if (val === undefined) continue;
    if (!first) out += ',';
    first = false;
    out += JSON.stringify(key) + ':' + canonical(val);
  }
  return out + '}';
}
