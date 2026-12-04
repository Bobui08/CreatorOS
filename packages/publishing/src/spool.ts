import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, type VerifiedUpload } from '@wr/contracts';

/**
 * WR-01.A5 publisher spool (S1). Approved bytes are COPIED into a publisher-owned directory and verified from the copy;
 * a dispatch never streams from a mutable source path. Defences: no symlink/junction anywhere on the source path, source
 * must resolve inside an allowed root, size and sha256 must match the approval, the open file must stay the same file
 * (dev/ino/size/mtime) for the whole copy (TOCTOU), the spool file is written exclusively and made read-only, and every
 * dispatch re-hashes the spool copy immediately before the call.
 *
 * LIMITATION (SECURITY_AND_CAPABILITY_MATRIX §2): in A5 the spool is owned by the SAME OS user as the app and its agent
 * subprocesses. Read-only attributes and re-hashing detect tampering, they do not prevent it. A separate OS principal
 * (native isolation) is NOT_RUN, so A5_SECURITY_GATE stays HOLD.
 */
export interface SpoolRef {
  path: string;
  sha256: string;
  bytes: number;
}
const CHUNK = 1 << 20;
const SHA_RE = /^[a-f0-9]{64}$/;
const samePath = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Refuses a path that is, or has an ancestor that is, a symlink/junction, or that does not resolve inside one of `roots`. */
export function assertPlainPathInside(roots: readonly string[], p: string, what: string): string {
  const abs = path.resolve(p);
  let st: fs.Stats;
  try {
    st = fs.lstatSync(abs);
  } catch {
    throw new AppError('NOT_FOUND', `${what} not found`);
  }
  if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', `${what} is a symlink/junction (refused)`);
  const real = fs.realpathSync.native(abs);
  // A link in any ancestor makes the real path differ from the lexical one.
  if (!samePath(real, abs)) throw new AppError('PATH_ESCAPE', `${what} path goes through a symlink/junction (refused)`);
  const inside = roots.some((r) => {
    let rr: string;
    try {
      rr = fs.realpathSync.native(path.resolve(r));
    } catch {
      return false;
    }
    const rel = path.relative(rr, real);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
  if (!inside) throw new AppError('PATH_ESCAPE', `${what} is outside the allowed roots`);
  return real;
}

function hashFd(fd: number, limit: number): { sha256: string; bytes: number } {
  const h = createHash('sha256');
  const buf = Buffer.allocUnsafe(CHUNK);
  let pos = 0;
  for (;;) {
    const n = fs.readSync(fd, buf, 0, CHUNK, pos);
    if (n <= 0) break;
    pos += n;
    if (pos > limit) throw new AppError('VALIDATION_FAILED', 'file grew beyond the approved size');
    h.update(buf.subarray(0, n));
  }
  return { sha256: h.digest('hex'), bytes: pos };
}

export class PublisherSpool {
  readonly root: string;
  readonly maxBytes: number;
  constructor(root: string, opts: { maxBytes?: number } = {}) {
    fs.mkdirSync(root, { recursive: true });
    const st = fs.lstatSync(root);
    if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', 'spool root is a symlink/junction (refused)');
    this.root = fs.realpathSync.native(root);
    this.maxBytes = opts.maxBytes ?? 4 * 1024 ** 3;
  }
  private fileFor(sha256: string) {
    return path.join(this.root, `${sha256}.mp4`);
  }
  /**
   * Copy `src` into the spool if its bytes match the approved sha256/size. Idempotent: an existing verified spool copy is
   * reused (and re-verified). Returns the spool reference; never the source path.
   */
  ingest(src: string, expected: { sha256: string; bytes: number }, allowedRoots: readonly string[]): SpoolRef {
    if (!SHA_RE.test(expected.sha256)) throw new AppError('VALIDATION_FAILED', 'expected sha256 is malformed');
    if (!Number.isInteger(expected.bytes) || expected.bytes <= 0 || expected.bytes > this.maxBytes) throw new AppError('VALIDATION_FAILED', 'expected size out of bounds');
    const dst = this.fileFor(expected.sha256);
    if (fs.existsSync(dst)) return this.verify({ path: dst, sha256: expected.sha256, bytes: expected.bytes });
    const real = assertPlainPathInside(allowedRoots, src, 'source media');
    const before = fs.lstatSync(real);
    if (!before.isFile()) throw new AppError('VALIDATION_FAILED', 'source media is not a regular file');
    if (before.size !== expected.bytes) throw new AppError('VALIDATION_FAILED', `source size ${before.size} != approved ${expected.bytes}`);
    const fd = fs.openSync(real, 'r');
    const tmp = path.join(this.root, `.ingest-${randomBytes(6).toString('hex')}.part`);
    let out: number | null = null;
    try {
      const st = fs.fstatSync(fd);
      if (st.ino !== before.ino || st.dev !== before.dev || st.size !== before.size) throw new AppError('PATH_ESCAPE', 'source changed between check and open (refused)');
      out = fs.openSync(tmp, 'wx', 0o600);
      const h = createHash('sha256');
      const buf = Buffer.allocUnsafe(CHUNK);
      let pos = 0;
      for (;;) {
        const n = fs.readSync(fd, buf, 0, CHUNK, pos);
        if (n <= 0) break;
        pos += n;
        if (pos > expected.bytes) throw new AppError('VALIDATION_FAILED', 'source grew during copy');
        h.update(buf.subarray(0, n));
        fs.writeSync(out, buf, 0, n);
      }
      const after = fs.fstatSync(fd);
      if (after.mtimeMs !== st.mtimeMs || after.size !== st.size) throw new AppError('VALIDATION_FAILED', 'source modified during copy');
      const sha = h.digest('hex');
      if (pos !== expected.bytes || sha !== expected.sha256) throw new AppError('VALIDATION_FAILED', 'source bytes do not match the approved sha256/size');
      fs.fsyncSync(out);
      fs.closeSync(out);
      out = null;
      fs.chmodSync(tmp, 0o444);
      fs.renameSync(tmp, dst);
    } finally {
      if (out !== null) fs.closeSync(out);
      fs.closeSync(fd);
      try {
        if (fs.existsSync(tmp)) {
          fs.chmodSync(tmp, 0o600);
          fs.rmSync(tmp, { force: true });
        }
      } catch {
        /* best effort */
      }
    }
    return this.verify({ path: dst, sha256: expected.sha256, bytes: expected.bytes });
  }
  /** Re-hash the spool copy (bounded streaming). Throws unless it is a plain file inside the spool with the exact bytes. */
  verify(ref: SpoolRef): SpoolRef {
    if (!SHA_RE.test(ref.sha256)) throw new AppError('VALIDATION_FAILED', 'spool sha256 is malformed');
    const expectedPath = this.fileFor(ref.sha256);
    if (!samePath(path.resolve(ref.path), expectedPath)) throw new AppError('PATH_ESCAPE', 'spool reference does not point at its content-addressed file');
    const real = assertPlainPathInside([this.root], expectedPath, 'spool file');
    const fd = fs.openSync(real, 'r');
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile() || st.size !== ref.bytes) throw new AppError('VALIDATION_FAILED', 'SPOOL_SIZE_MISMATCH');
      const got = hashFd(fd, ref.bytes);
      if (got.sha256 !== ref.sha256 || got.bytes !== ref.bytes) throw new AppError('VALIDATION_FAILED', 'SPOOL_HASH_MISMATCH');
    } finally {
      fs.closeSync(fd);
    }
    return { path: expectedPath, sha256: ref.sha256, bytes: ref.bytes };
  }
  /**
   * A5.R1 CR-A5-08: open the content-addressed spool file ONCE, verify it from that descriptor, and stream the same
   * descriptor while hashing (hash-while-send). The caller must close() it. The path is never re-opened for sending.
   */
  openForSend(ref: SpoolRef): VerifiedUpload & { close(): void } {
    if (!SHA_RE.test(ref.sha256)) throw new AppError('VALIDATION_FAILED', 'spool sha256 is malformed');
    const real = assertPlainPathInside([this.root], this.fileFor(ref.sha256), 'spool file');
    const fd = fs.openSync(real, 'r');
    let closed = false;
    const close = () => {
      if (!closed) fs.closeSync(fd);
      closed = true;
    };
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile() || st.size !== ref.bytes) throw new AppError('VALIDATION_FAILED', 'SPOOL_SIZE_MISMATCH');
      const pre = hashFd(fd, ref.bytes);
      if (pre.sha256 !== ref.sha256 || pre.bytes !== ref.bytes) throw new AppError('VALIDATION_FAILED', 'SPOOL_HASH_MISMATCH');
    } catch (e) {
      close();
      throw e;
    }
    let h = createHash('sha256');
    let sent = 0;
    let done: { sha256: string; bytes: number } | null = null;
    const limit = ref.bytes;
    return {
      sha256: ref.sha256,
      bytes: ref.bytes,
      *chunks() {
        if (closed) throw new AppError('CONFLICT', 'upload handle is closed');
        h = createHash('sha256');
        sent = 0;
        done = null;
        const buf = Buffer.allocUnsafe(CHUNK);
        for (;;) {
          const n = fs.readSync(fd, buf, 0, CHUNK, sent);
          if (n <= 0) break;
          sent += n;
          const c = Buffer.from(buf.subarray(0, n));
          h.update(c);
          yield c;
          if (sent > limit) break; // grew: stop streaming; result() reports the mismatch
        }
        done = { sha256: h.digest('hex'), bytes: sent };
      },
      result() {
        return done ?? { sha256: '', bytes: sent };
      },
      close,
    };
  }
  /** Spool reference for a sha (no I/O beyond verify). */
  refFor(sha256: string, bytes: number): SpoolRef {
    return this.verify({ path: this.fileFor(sha256), sha256, bytes });
  }
}
