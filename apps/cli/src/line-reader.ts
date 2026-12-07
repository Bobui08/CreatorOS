/**
 * A6 S0 (CR-A5F-06, S7 review "pump hang"): one shared stdin line reader with a timeout. A timed-out read returns ''
 * (every phrase check then fails closed and consumes nothing) and the pending read is KEPT, so a line typed late is
 * delivered to the next read instead of being lost. End of input also returns ''.
 */
import readline from 'node:readline';
import type { Readable } from 'node:stream';

export const OWNER_READ_TIMEOUT_MS = 10 * 60_000;

export function createLineReader(input: Readable, timeoutMs = OWNER_READ_TIMEOUT_MS, maxChars = 200) {
  let it: AsyncIterator<string> | null = null;
  let pending: Promise<IteratorResult<string>> | null = null;
  return async function readLine(): Promise<string> {
    it ??= readline.createInterface({ input, terminal: false })[Symbol.asyncIterator]();
    pending ??= it.next();
    const p = pending;
    let timer: NodeJS.Timeout | undefined;
    const r = await Promise.race([p, new Promise<null>((res) => { timer = setTimeout(() => res(null), timeoutMs); })]);
    clearTimeout(timer);
    if (r === null) return '';
    pending = null;
    return r.done ? '' : String(r.value).slice(0, maxChars);
  };
}
