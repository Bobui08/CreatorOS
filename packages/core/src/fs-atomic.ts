import fs from 'node:fs';

export type BoundedRead = { ok: true; text: string } | { ok: false; code: 'MISSING' | 'NOT_A_REGULAR_FILE' | 'TOO_LARGE' | 'UNREADABLE' };
/**
 * Read a small status file that another (more privileged) process may replace at any time. The path is resolved ONCE:
 * the file is opened, the opened handle must be the same regular file `lstat` saw (device + inode), and at most `max`
 * bytes are read from that handle. A swap to a link, another file or a larger file between the check and the read is
 * refused instead of followed. `hooks.afterCheck` exists for tests only.
 */
export function readRegularFileBounded(f: string, max: number, hooks: { afterCheck?: () => void } = {}): BoundedRead {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(f);
  } catch (e) {
    return { ok: false, code: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'MISSING' : 'UNREADABLE' };
  }
  if (st.isSymbolicLink() || !st.isFile()) return { ok: false, code: 'NOT_A_REGULAR_FILE' };
  if (st.size > max) return { ok: false, code: 'TOO_LARGE' };
  hooks.afterCheck?.();
  let fd: number;
  try {
    fd = fs.openSync(f, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  } catch (e) {
    return { ok: false, code: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'MISSING' : 'UNREADABLE' };
  }
  try {
    const h = fs.fstatSync(fd);
    if (!h.isFile() || h.ino !== st.ino || h.dev !== st.dev) return { ok: false, code: 'NOT_A_REGULAR_FILE' };
    const buf = Buffer.alloc(max + 1);
    let n = 0;
    for (;;) {
      const k = fs.readSync(fd, buf, n, buf.length - n, n);
      if (k <= 0) break;
      n += k;
      if (n > max) return { ok: false, code: 'TOO_LARGE' };
    }
    return { ok: true, text: buf.subarray(0, n).toString('utf8') };
  } catch {
    return { ok: false, code: 'UNREADABLE' };
  } finally {
    fs.closeSync(fd);
  }
}

const TRANSIENT = new Set(['EPERM', 'EBUSY', 'EACCES']);
/**
 * Atomic rename with a short bounded retry. On Windows a rename over an existing file fails with EPERM/EBUSY/EACCES
 * while another process (antivirus, indexer, backup) briefly holds the target open; seen in CP-C full-suite runs.
 * At most `attempts` tries, about 1.6 s in total, then the original error is thrown (fail closed, never a copy).
 */
export function renameRetry(from: string, to: string, attempts = 8): void {
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      if (i >= attempts - 1 || !TRANSIENT.has((e as NodeJS.ErrnoException).code ?? '')) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * 2 ** Math.min(i, 4));
    }
  }
}
