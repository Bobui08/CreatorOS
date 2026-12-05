import { createHash } from 'node:crypto';
import { receiveMessageOnPort, workerData, type MessagePort } from 'node:worker_threads';

/**
 * Worker side of SyncLiveTransport (CP-C S6). Runs `executeLive` for ONE request. Every exchange with the parent is a
 * blocking RPC (post, signal ctl[0], wait on ctl[1], receive), so the parent can stay synchronous. Live mode uses the
 * global fetch; fixture mode never opens a socket: the fetch below drains the body (driving hash-while-send on the
 * parent's verified handle) and asks the parent's fixture for the response.
 */
const wd = workerData as { sab: SharedArrayBuffer; port: MessagePort; mode: 'live' | 'fixture'; appRoot: string | null; req: import('@wr/contracts').TransportRequest; token: string; upload: { sha256: string; bytes: number } | null; timeoutMs: number | null };
const ctl = new Int32Array(wd.sab);
let seen = 0;
function rpc(msg: unknown): unknown {
  wd.port.postMessage(msg);
  Atomics.add(ctl, 0, 1);
  Atomics.notify(ctl, 0);
  for (;;) {
    Atomics.wait(ctl, 1, seen);
    seen = Atomics.load(ctl, 1);
    const m = receiveMessageOnPort(wd.port);
    if (m) return m.message;
  }
}
function finish(msg: unknown) {
  wd.port.postMessage(msg);
  Atomics.add(ctl, 0, 1);
  Atomics.notify(ctl, 0);
}

try {
  // hooks from registerHooks do not reach worker threads, so the worker installs its own guard (review P3-1);
  // live mode never runs without one
  if (wd.appRoot) (await import('../native/resolve-guard.ts')).installResolveGuard(wd.appRoot);
  else if (wd.mode === 'live') throw Object.assign(new Error('live mode needs the sealed appRoot guard'), { name: 'NoGuard' });
  const { executeLive } = await import('./youtube-live.ts');
  type F = Parameters<typeof executeLive>[1]['fetch'];
  const upload = wd.upload
    ? {
        sha256: wd.upload.sha256,
        bytes: wd.upload.bytes,
        *chunks(): Iterable<Uint8Array> {
          for (;;) {
            const r = rpc({ t: 'chunk' }) as { chunk?: Uint8Array; done?: boolean };
            if (!r || r.done || !r.chunk) return;
            yield r.chunk;
          }
        },
        result: () => rpc({ t: 'upload-result' }) as { sha256: string; bytes: number },
      }
    : undefined;
  const fixtureFetch: F = async (url, init) => {
    if (init.body && typeof init.body !== 'string') for await (const c of init.body as AsyncIterable<Uint8Array>) void c;
    const auth = init.headers['authorization'] ?? '';
    const r = rpc({ t: 'fetch', http: { url, method: init.method, tokenSha256: createHash('sha256').update(auth.replace(/^Bearer /, ''), 'utf8').digest('hex'), contentType: init.headers['content-type'] ?? null } }) as
      | { status: number; headers: Record<string, string>; body: string }
      | { fail: string; reason: string };
    if ('fail' in r) throw Object.assign(new Error(r.reason), { name: r.fail === 'NOT_SENT' ? 'ConnectRefused' : 'AbortError' });
    const h = new Map(Object.entries(r.headers).map(([k, v]) => [k.toLowerCase(), v]));
    return {
      status: r.status,
      headers: { get: (n: string) => h.get(n.toLowerCase()) ?? null, forEach: (cb: (v: string, k: string) => void) => h.forEach(cb) },
      body: (async function* () {
        if (r.body) yield Buffer.from(r.body, 'utf8');
      })(),
    };
  };
  const result = await executeLive(wd.req, { fetch: wd.mode === 'fixture' ? fixtureFetch : (globalThis.fetch as unknown as F), accessToken: wd.token, ...(upload ? { upload } : {}), ...(wd.timeoutMs ? { timeoutMs: wd.timeoutMs } : {}) });
  finish({ t: 'result', result });
} catch (e) {
  finish({ t: 'crash', name: (e as Error)?.name ?? 'Error' });
}
