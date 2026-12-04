/**
 * WR-01.A4 filesystem guards for production media: every stage attempt writes only inside its own attempt dir, which
 * must resolve (fs.realpath) inside the channel media base; symlinks/junctions anywhere on the path or inside an output
 * tree are rejected (never followed, never adopted).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { AppError } from '@wr/contracts';

/** True when `child` resolves (following links) to `root` or below. Missing paths are NOT inside. */
export function realInside(root: string, child: string): boolean {
  let r: string;
  let c: string;
  try {
    r = fs.realpathSync.native(root);
    c = fs.realpathSync.native(child);
  } catch {
    return false;
  }
  const rel = path.relative(r, c);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Throws PATH_ESCAPE unless `abs` exists, is not itself a link, and its real path stays inside `root`. */
export function assertContained(root: string, abs: string, what = 'path'): void {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(abs);
  } catch {
    throw new AppError('NOT_FOUND', `${what} not found`);
  }
  if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', `${what} is a symlink/junction (refused)`);
  if (!realInside(root, abs)) throw new AppError('PATH_ESCAPE', `${what} resolves outside the media root`);
}

/**
 * mkdir -p `abs` under `root` one segment at a time; refuses any existing segment that is a link or resolves outside
 * root (a planted junction inside the media tree cannot redirect a stage's writes).
 */
export function ensureDirContained(root: string, abs: string): string {
  fs.mkdirSync(root, { recursive: true });
  const rel = path.relative(root, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new AppError('PATH_ESCAPE', 'directory outside media root');
  let cur = root;
  for (const seg of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    let st: fs.Stats | null = null;
    try {
      st = fs.lstatSync(cur);
    } catch {
      st = null;
    }
    if (st?.isSymbolicLink()) throw new AppError('PATH_ESCAPE', 'media directory segment is a symlink/junction (refused)');
    if (!st) fs.mkdirSync(cur);
    if (!realInside(root, cur)) throw new AppError('PATH_ESCAPE', 'media directory resolves outside its root');
  }
  return abs;
}

/** Walk a produced tree: every entry must be a regular file/dir (no links) whose real path is inside root. */
export function assertTreeClean(root: string, dir: string): string[] {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', `output contains a symlink/junction: ${path.relative(root, abs)}`);
      if (!realInside(root, abs)) throw new AppError('PATH_ESCAPE', 'output entry resolves outside the media root');
      if (st.isDirectory()) walk(abs);
      else if (st.isFile()) files.push(abs);
    }
  };
  walk(dir);
  return files.sort();
}

export function sha256File(abs: string): { sha256: string; bytes: number } {
  const h = createHash('sha256');
  const fd = fs.openSync(abs, 'r');
  const buf = Buffer.allocUnsafe(1 << 20);
  let bytes = 0;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      h.update(buf.subarray(0, n));
      bytes += n;
    }
  } finally {
    fs.closeSync(fd);
  }
  return { sha256: h.digest('hex'), bytes };
}

export function dirBytes(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) continue;
    n += st.isDirectory() ? dirBytes(abs) : st.size;
  }
  return n;
}

/** Copy a regular-file tree (links refused) from `src` into `dst` (both inside root). */
export function copyTreeContained(root: string, src: string, dst: string): void {
  ensureDirContained(root, dst);
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name);
    const b = path.join(dst, e.name);
    const st = fs.lstatSync(a);
    if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', 'source tree contains a symlink/junction');
    if (st.isDirectory()) copyTreeContained(root, a, b);
    else if (st.isFile()) fs.copyFileSync(a, b, fs.constants.COPYFILE_EXCL);
  }
}

/** R1 CR-A4-03: one entry per regular file of a scene tree (POSIX relative path, size, sha256), sorted by path. */
export interface ManifestEntry { path: string; bytes: number; sha256: string }
/** Manifest of `dir` (inside `root`); links/junctions or entries resolving outside root throw PATH_ESCAPE (assertTreeClean). */
export function treeManifest(root: string, dir: string): ManifestEntry[] {
  return assertTreeClean(root, dir)
    .map((abs) => ({ path: path.relative(dir, abs).split(path.sep).join('/'), ...sha256File(abs) }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
/**
 * Differences between an expected and an actual manifest: changed, missing and added files. `allowAddedUnder` lists path
 * prefixes the ENGINE itself writes during a render (e.g. 'lib/', '.hyperframes/'); every authored file must be identical.
 */
export function manifestDiff(expected: readonly ManifestEntry[], actual: readonly ManifestEntry[], allowAddedUnder: readonly string[] = []): string[] {
  const e = new Map(expected.map((x) => [x.path, x]));
  const a = new Map(actual.map((x) => [x.path, x]));
  const out: string[] = [];
  for (const [p, x] of e) {
    const y = a.get(p);
    if (!y) out.push(`missing:${p}`);
    else if (y.sha256 !== x.sha256 || y.bytes !== x.bytes) out.push(`changed:${p}`);
  }
  for (const p of a.keys()) if (!e.has(p) && !allowAddedUnder.some((pre) => p.startsWith(pre))) out.push(`added:${p}`);
  return out.sort();
}
