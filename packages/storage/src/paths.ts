import fs from 'node:fs';
import path from 'node:path';
import { AppError, RelPath } from '@wr/contracts';

const WIN_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)(\..*)?$/i;

/**
 * Validate a relative path segment list: no traversal, absolute, drive, UNC, ADS (`:`), reserved Windows device names,
 * trailing dots/spaces (Windows alias tricks) or NUL.
 */
export function assertSafeRelPath(rel: string): void {
  const r = RelPath.safeParse(rel);
  if (!r.success) throw new AppError('PATH_ESCAPE', 'unsafe relative path');
  for (const seg of rel.split('/')) {
    if (seg.includes(':')) throw new AppError('PATH_ESCAPE', 'alternate data stream / drive syntax not allowed');
    if (WIN_RESERVED.test(seg)) throw new AppError('PATH_ESCAPE', 'reserved device name not allowed');
    if (/[. ]$/.test(seg)) throw new AppError('PATH_ESCAPE', 'trailing dot/space not allowed');
    if (/[<>"|?*\x00-\x1f]/.test(seg)) throw new AppError('PATH_ESCAPE', 'illegal character in path');
  }
}

/** True when `child` resolves (following symlinks/junctions) to `root` or below it. */
export function isInsideReal(root: string, child: string): boolean {
  let realRoot: string;
  let realChild: string;
  try {
    realRoot = fs.realpathSync.native(root);
    realChild = fs.realpathSync.native(child);
  } catch {
    return false;
  }
  const rel = path.relative(realRoot, realChild);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolve `rel` under `root` for writing. The parent directory must already exist (or is created by the caller via
 * `ensureDirInside`) and must resolve inside root; the target itself must not be an existing symlink/junction.
 */
export function resolveForWrite(root: string, rel: string): string {
  assertSafeRelPath(rel);
  const abs = path.join(root, ...rel.split('/'));
  ensureDirInside(root, path.dirname(abs));
  try {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', 'refusing to write through a symlink/junction');
  } catch (e) {
    if (e instanceof AppError) throw e;
  }
  return abs;
}

/** Resolve an existing file for reading; rejects anything whose real path escapes root (symlink, junction, reparse). */
export function resolveForRead(root: string, rel: string): string {
  assertSafeRelPath(rel);
  const abs = path.join(root, ...rel.split('/'));
  if (!fs.existsSync(abs)) throw new AppError('NOT_FOUND', 'file not found');
  if (!isInsideReal(root, abs)) throw new AppError('PATH_ESCAPE', 'path resolves outside its scope');
  return abs;
}

/** mkdir -p one segment at a time, refusing to traverse any link that leaves root. */
export function ensureDirInside(root: string, absDir: string): void {
  fs.mkdirSync(root, { recursive: true });
  const rel = path.relative(root, absDir);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new AppError('PATH_ESCAPE', 'directory outside root');
  let cur = root;
  for (const seg of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    if (!fs.existsSync(cur)) fs.mkdirSync(cur);
    if (!isInsideReal(root, cur)) throw new AppError('PATH_ESCAPE', 'directory resolves outside its scope (link/junction)');
  }
}

const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
/**
 * rename with a short bounded retry for transient Windows sharing violations (a fresh file/dir briefly held open by an
 * indexer or anti-virus scanner: EPERM/EACCES/EBUSY). Any other error, or the same error after ~1 s, is thrown.
 * Found as the cause of A1-FLAKE-01 (EPERM on the import staging rename).
 */
export function renameWithRetry(from: string, to: string): void {
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? '';
      if (!RENAME_RETRY_CODES.has(code) || i >= 10) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (i + 1));
    }
  }
}

/** Atomic write: temp file in the same dir, fsync, rename. */
export function writeFileAtomic(abs: string, data: string | Uint8Array): void {
  const tmp = `${abs}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const fd = fs.openSync(tmp, 'wx');
  try {
    fs.writeSync(fd, typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  renameWithRetry(tmp, abs);
}
