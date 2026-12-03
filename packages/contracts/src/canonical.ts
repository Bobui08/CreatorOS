import { createHash } from 'node:crypto';

/**
 * Deterministic canonical JSON: object keys sorted (UTF-16 code unit order),
 * no whitespace, arrays keep order. `undefined` properties are dropped.
 * Non-finite numbers, functions, symbols, bigint and non-plain objects are rejected so
 * that two semantically different values can never share a digest.
 */
export function canonicalJson(value: unknown): string {
  return encode(value, 0);
}

function encode(v: unknown, depth: number): string {
  if (depth > 64) throw new TypeError('canonicalJson: nesting too deep');
  if (v === null) return 'null';
  switch (typeof v) {
    case 'string':
      return JSON.stringify(v);
    case 'boolean':
      return v ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(v)) throw new TypeError('canonicalJson: non-finite number');
      return JSON.stringify(v);
    case 'object': {
      if (Array.isArray(v)) return '[' + v.map((x) => encode(x === undefined ? null : x, depth + 1)).join(',') + ']';
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new TypeError('canonicalJson: non-plain object');
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + encode(o[k], depth + 1)).join(',') + '}';
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type ${typeof v}`);
  }
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** SHA-256 over canonical JSON. Property order never changes the digest. */
export function digest(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}
