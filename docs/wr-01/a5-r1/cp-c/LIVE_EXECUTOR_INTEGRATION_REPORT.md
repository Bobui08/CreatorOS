# CP-C S6: live executor integration (fixture transport only)

**State: FIXTURE_VERIFIED.** No real network. No OAuth, no Google credentials and no upload of any kind. `LIVE_PUBLISHING_ENABLED = false` is unchanged, and the live gate refuses `kind: 'live'`.

## Design

The A5 dispatcher is synchronous (`PublishTransport.send`). The existing async `executeLive` (YouTube resumable upload, scopes `youtube.upload` and `youtube.readonly` only) is bridged by `SyncLiveTransport` (`packages/publishing/src/a5/live/sync-transport.ts`):

- **One worker per request** (`transport-worker.ts`).
  - Every exchange is a blocking RPC: SharedArrayBuffer + `Atomics.wait` + MessageChannel + `receiveMessageOnPort`.
  - Upload chunks are pulled from the **verified spool handle on the main thread**, so hash-while-send stays where the handle was opened.
  - The token is passed to the worker only for the request. Only its sha256 appears in fixture exchanges, and it is never written to the DB, journal or logs (C21 asserts this).
- **Fixture mode.** The worker's `fetch` drains the body and asks the main thread's `FixtureTransport` for the response; no socket is opened.
  - `fixtureViaLiveExecutor` constructs it and pins it in the `FIXTURE_TRANSPORTS` WeakSet, so a self-declared `kind: 'fixture'` is not enough (M203/M212).
  - Its options are a frozen copy, so it cannot be switched to live mode after pinning (review P3-5, M245).
- **Live mode** is refused by the unchanged gate (`LIVE_TRANSPORT_DISABLED`). The worker refuses live mode without the sealed-app resolve guard (review P3-1).
- **Uncertain results become HELD.**
  - An executor timeout, a crash, or an upload whose outcome is unknown returns `AMBIGUOUS`, so the intent becomes `RECONCILE_REQUIRED` and is never retried (C22).
  - A worker that fails to load reports `crash` at once, because the executor imports are dynamic and inside its try block.
- **Gate.** `A5DispatchDeps.extraGate` adds `canaryBindingProblems` (CR-CPB-03). It is evaluated with every other A5 check, also at the final pre-network boundary. A trusted authority without it is refused (`CANARY_BINDING_GATE_MISSING`).

## Tests (`cpc-security.test.ts`, C21–C25)

All of these run against FixtureRemote + YouTubeAdapter:

| Case | Result |
|---|---|
| C21: request → gate → identity readback → verified upload through `executeLive` → readback. Insert body is private, unscheduled and non-synthetic. Every URL is `*.googleapis.com`; the token never appears in the DB or journal | PASS |
| C22: the same intent again gives `ALREADY_VERIFIED` and one remote object | PASS |
| C22: an ambiguous upload gives `RECONCILE_REQUIRED`; a second dispatch sends no PUT | PASS |
| C23: pause, binding revocation, or rights status change just before dispatch gives `GATE_BLOCKED` with the canary-specific reason and 0 exchanges | PASS |
| C23: a trusted authority without the binding gate gives `CANARY_BINDING_GATE_MISSING` | PASS |
| C25: a live-mode transport gives `GATE_BLOCKED`/`REFUSED`; the token is never requested and there are 0 remote objects | PASS |
| C25: pinned fixture options are frozen | PASS |
| C20: the account identity readback is bound to the approval (existing M184–M186, re-run) | killed |
| C19: dedicated publishing worker (existing M211/M212) | killed |

## Limitations

- The live-mode `fetch` header handling (for example `content-length` on the real network) is untested, because live mode never runs in CP-C. It belongs to CP-D/E.
- Executor timeout default: 31 min + 60 s per request, then AMBIGUOUS (HELD).
