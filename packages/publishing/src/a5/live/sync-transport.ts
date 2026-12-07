import { createHash } from 'node:crypto';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import type { PublishTransport, TransportCtx, TransportRequest, TransportResult } from '@wr/contracts';

/**
 * WR-01.A5.R1.CP-C S6: the YouTube live executor (`executeLive`, async fetch) behind the existing SYNCHRONOUS
 * PublishTransport interface, so it plugs into the unchanged A1/A5 publisher state machine (marker before call, early id,
 * readback, AMBIGUOUS -> HELD, no blind retry) instead of a second publishing engine.
 *
 * One worker thread per request runs executeLive; this thread blocks on Atomics.wait and serves the worker's requests
 * synchronously over a MessagePort: upload chunks are pulled from the VERIFIED spool handle on this thread (hash-while-send
 * stays where the handle was opened), and in fixture mode the HTTP exchange itself is answered by an in-process fixture.
 *
 * Live mode (`kind: 'live'`) is refused by the dispatch live gate (LIVE_PUBLISHING_ENABLED = false), so it never runs in
 * CP-C. The fixture mode is constructed only by `fixtureViaLiveExecutor` (fixture-transport.ts), which pins it.
 * The access token is resolved per request from the sealed store by reference and passed to the worker in memory only;
 * fixtures see sha256(token), never the token.
 */
export interface FixtureHttp {
  /** Answers one HTTP exchange for `req` (the op is known here). Throwing = connection failure. */
  (req: TransportRequest, http: { url: string; method: string; tokenSha256: string; contentType: string | null }): { status: number; headers: Record<string, string>; body: string } | { fail: 'NOT_SENT' | 'AMBIGUOUS'; reason: string };
}
export interface SyncLiveOptions {
  mode: 'live' | 'fixture';
  tokenFor: (credentialRef: string) => string | null;
  fixture?: FixtureHttp;
  /** Sealed app root: the worker installs the N8 resolve guard for it before importing the executor. */
  appRoot?: string;
  timeoutMs?: number;
}
const WORKER_URL = new URL('./transport-worker.ts', import.meta.url);

/** A6 S7: instances actually constructed in live mode (a self-declared kind:'live' object is never trusted). */
const PINNED_LIVE = new WeakSet<object>();
export function isPinnedLiveTransport(t: unknown): boolean {
  return typeof t === 'object' && t !== null && PINNED_LIVE.has(t);
}
export class SyncLiveTransport implements PublishTransport {
  readonly kind: 'fixture' | 'live';
  private readonly o: SyncLiveOptions;
  constructor(o: SyncLiveOptions) {
    if (o.mode === 'fixture' && !o.fixture) throw new Error('fixture mode needs a fixture');
    // frozen copy: mode/fixture cannot be switched after the transport was pinned as a fixture (review P3-5)
    this.kind = o.mode;
    this.o = Object.freeze({ ...o });
    if (o.mode === 'live') PINNED_LIVE.add(this);
  }
  send(req: TransportRequest, ctx: TransportCtx): TransportResult {
    const write = req.method !== 'GET';
    const token = this.o.tokenFor(ctx.credentialRef);
    if (!token) return { kind: 'NOT_SENT', reason: 'ACCOUNT_NOT_CONNECTED' };
    const sab = new SharedArrayBuffer(8);
    const ctl = new Int32Array(sab);
    const { port1, port2 } = new MessageChannel();
    const w = new Worker(WORKER_URL, {
      workerData: { sab, port: port2, mode: this.o.mode, appRoot: this.o.appRoot ?? null, req, token, upload: ctx.upload ? { sha256: ctx.upload.sha256, bytes: ctx.upload.bytes } : null, timeoutMs: this.o.timeoutMs ?? null },
      transferList: [port2],
      execArgv: [],
      stdout: false,
      stderr: false,
    });
    const it = ctx.upload ? ctx.upload.chunks()[Symbol.iterator]() : null;
    const reply = (m: unknown) => {
      port1.postMessage(m);
      Atomics.add(ctl, 1, 1);
      Atomics.notify(ctl, 1);
    };
    const deadline = Date.now() + (this.o.timeoutMs ?? 31 * 60_000) + 60_000;
    let seen = 0;
    try {
      for (;;) {
        const left = deadline - Date.now();
        if (left <= 0 || Atomics.wait(ctl, 0, seen, left) === 'timed-out') return write ? { kind: 'AMBIGUOUS', reason: 'EXECUTOR_TIMEOUT' } : { kind: 'NOT_SENT', reason: 'READ_FAILED:EXECUTOR_TIMEOUT' };
        seen = Atomics.load(ctl, 0);
        for (let m = receiveMessageOnPort(port1); m; m = receiveMessageOnPort(port1)) {
          const msg = m.message as { t: string; [k: string]: unknown };
          if (msg.t === 'chunk') {
            const n = it?.next();
            reply(n && !n.done ? { chunk: n.value } : { done: true });
          } else if (msg.t === 'upload-result') {
            reply(ctx.upload ? ctx.upload.result() : null);
          } else if (msg.t === 'fetch') {
            if (this.o.mode !== 'fixture' || !this.o.fixture) reply({ fail: 'NOT_SENT', reason: 'NO_FIXTURE' });
            else {
              try {
                reply(this.o.fixture(req, msg['http'] as Parameters<FixtureHttp>[1]));
              } catch (e) {
                reply({ fail: 'AMBIGUOUS', reason: (e as Error).name });
              }
            }
          } else if (msg.t === 'result') {
            return msg['result'] as TransportResult;
          } else if (msg.t === 'crash') {
            return write ? { kind: 'AMBIGUOUS', reason: 'EXECUTOR_CRASHED' } : { kind: 'NOT_SENT', reason: 'READ_FAILED:EXECUTOR_CRASHED' };
          }
        }
      }
    } finally {
      port1.close();
      void w.terminate();
    }
  }
}
export const tokenSha256 = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
