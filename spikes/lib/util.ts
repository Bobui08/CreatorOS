import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const sha256 = (buf: string | Buffer): string => crypto.createHash('sha256').update(buf).digest('hex');
export const sha256File = (p: string): string => sha256(fs.readFileSync(p));

/** Canonical JSON (sorted keys) so digests are stable across hosts. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
}
export const digest = (v: unknown): string => sha256(canonical(v));

/** Atomic write: tmp file in same dir + rename. */
export function writeAtomic(file: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/** True if `child` resolves (after symlinks) inside `root`. Rejects traversal and symlink escape. */
export function isInside(root: string, child: string): boolean {
  const r = fs.realpathSync(root);
  let c: string;
  try { c = fs.realpathSync(child); } catch { c = path.resolve(child); }
  const rel = path.relative(r, c);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function tmpDir(name: string): string {
  const d = path.join(import.meta.dirname, '..', '.tmp', `${name}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
