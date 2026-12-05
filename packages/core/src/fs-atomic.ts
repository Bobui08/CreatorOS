import fs from 'node:fs';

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
