# A1-T22 mutation report

Generated 2026-12-05T17:22:13.680Z on win32 10.0.26340 / Node v24.15.0 / HEAD 54c85b128a3c.

Command: `node tests/mutation/run-mutations.ts --no-a0 --concurrency 2 --only M04,M05,M181,M182,M184,M185,M186,M192,M193,M194,M198,M199,M203,M206,M207,M208,M210,M211,M212,M215,M233,M234,M235,M236,M237,M238,M239,M240,M241,M242,M243,M244,M245`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 33 | 33 | 31 | 0 | 2 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M04 | owner-auth | core/src/auth.ts | isOwner accepts a forged {kind:"owner"} object (minted-principal WeakSet check removed) | KILLED | A1-T06 approval and gate A1-T06-03 only a minted owner principal can approve; forged/other principals are rejected at the service |
| M05 | owner-auth | core/src/auth.ts | owner seal verify accepts any well-formed 64-hex seal | KILLED | A1-T06 approval and gate A1-T06-01 the gate passes only for the exact approved scope and blocks every listed violation |
| M181 | a5-live | publishing/src/dispatch.ts | live transport passes the pre-dispatch gate (A5) | KILLED | A5 live gate (deny by default) live transport and the live flag can never pass |
| M182 | a5-live | publishing/src/dispatch.ts | LIVE-mode approval passes the gate (A5) | KILLED | A5 live gate (deny by default) live transport and the live flag can never pass |
| M184 | a5-account | publishing/src/dispatch.ts | token for a different channel/page passes identity readback (A5) | KILLED | A5-T08/T09/T10 credentials, account binding and channel isolation wrong external id (approved channel vs account) and wrong identity readback block before any write |
| M185 | a5-account | publishing/src/dispatch.ts | account external id not bound to the approval (A5) | KILLED | A5-T08/T09/T10 credentials, account binding and channel isolation wrong external id (approved channel vs account) and wrong identity readback block before any write |
| M186 | a5-account | publishing/src/dispatch.ts | credential ref of another channel/account accepted (A5) | KILLED | A5-T08/T09/T10 credentials, account binding and channel isolation credential ref must be bound to this ws/channel/platform/account and connected |
| M192 | a5-privacy | publishing/src/dispatch.ts | public video before its scheduled instant adopted as verified (A5) | KILLED | A5 dispatch through the A1 state machine (stub adapter) privacy mismatch on readback is held, never adopted as success |
| M193 | a5-rights | publishing/src/dispatch.ts | uncleared/revoked rights dispatch (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval metadata edit, schedule edit, master change, rights revoke and wrong channel all block |
| M194 | a5-rights | publishing/src/dispatch.ts | rights changed since approval not detected (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval metadata edit, schedule edit, master change, rights revoke and wrong channel all block |
| M198 | a5-schedule | publishing/src/dispatch.ts | missed slot dispatched without revalidation (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval expiry and revocation block dispatch |
| M199 | a5-host | publishing/src/dispatch.ts | A5 dispatch ignores emergency stop (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval kill switch blocks new dispatch before any adapter call |
| M203 | a5-live | publishing/src/dispatch.ts | gate trusts a self-declared fixture kind (review P2-1) (A5) | KILLED | A5 live gate (deny by default) live transport and the live flag can never pass |
| M206 | a5-approval | publishing/src/dispatch.ts | blocked prepare still consumes the approval (review P3) (A5) | KILLED | A5 review fixes and mutation gaps (round 2) review P3: a BLOCKED prepare never consumes the approval |
| M207 | a5r1-trusted-load | publishing/src/dispatch.ts | stored manifest looked up by anything but the approved digest (CR-A5-07) | KILLED | CR-A5-07 trusted storage by id a manifest that is not in the store, or an account whose stored identity differs, blocks before any call |
| M208 | a5r1-trusted-load | publishing/src/dispatch.ts | account identity taken from the approval instead of the account store (CR-A5-07) | KILLED | CR-A5-07 trusted storage by id a manifest that is not in the store, or an account whose stored identity differs, blocks before any call |
| M210 | a5r1-handle | publishing/src/a5/fixture-transport.ts | post-send hash mismatch not reported as AMBIGUOUS (CR-A5-08) | KILLED | CR-A5-08 verified handle, hash-while-send bytes changed after verification are AMBIGUOUS (never retried), not a definite failure |
| M211 | a5r1-worker | publishing/src/dispatch.ts | A5 worker executes a non-A5 job kind (CR-A5-09) | KILLED | CR-A5-09 dedicated job kind and worker refuses a non-publish_a5 job and a payload with extra fields |
| M212 | a5r1-worker | publishing/src/dispatch.ts | worker trusts a self-declared transport kind (CR-A5-09) | KILLED | CR-A5-09 dedicated job kind and worker no environment variable or self-declared transport enables a live path |
| M215 | a5r1-recheck | publishing/src/dispatch.ts | no re-check at the final pre-network boundary (CR-A5-10) | KILLED | CR-A5-10 atomic re-check at the send-intent tx and the final pre-network boundary approval revoked or lease lost right before the network: definite BLOCKED, no initiate |
| M233 | cpc-startup | publishing/src/a5/native/startup.ts | group grant (AU/BU) on data/vault passes the startup check (CP-C review P1-2) | KILLED | C08 startup invariants refuses: data inherited group grant (review P1-2) |
| M234 | cpc-startup | publishing/src/a5/native/startup.ts | LC/RP (append, write EA) counted as read (CP-C review P2-1) | KILLED | C03 N8 resolution guard and placeholder check SDDL write detection fails closed |
| M235 | cpc-startup | publishing/src/a5/native/startup.ts | root DACL may inherit from E:\ (CP-C review P1-2) | KILLED | C08 startup invariants refuses: root inherits from E:\ |
| M236 | cpc-startup | publishing/src/a5/native/startup.ts | localized whoami hides an enabled Administrators group (CP-C review P3-4) | KILLED | C08 startup invariants parses whoami output and the current (agent) process is refused as publisher |
| M237 | cpc-n8 | publishing/src/a5/native/resolve-guard.ts | @wr/* loaded from the materialized node_modules copy (no type stripping; CP-C review P1-1) | KILLED | C03 N8 resolution guard and placeholder check maps @wr/* to app\packages sources (no type stripping under node_modules; review P1-1) and refuses unknown @wr names |
| M238 | cpc-n8 | publishing/src/a5/native/resolve-guard.ts | unknown @wr/<name> not refused by the guard | KILLED | C03 N8 resolution guard and placeholder check maps @wr/* to app\packages sources (no type stripping under node_modules; review P1-1) and refuses unknown @wr names |
| M239 | cpc-binding | publishing/src/dispatch.ts | trusted runtime dispatches without the canary binding gate (CP-C review P2-4) | KILLED | C21-C25 executor integration (live executor over fixture, gate intact) C23: a trusted authority without the binding gate is refused (review P2-4) |
| M240 | cpc-binding | publishing/src/a5/native/trusted-binding.ts | agent-made rights document bound without the owner-typed digest (CP-C review P2-3) | KILLED | C11-C14 trusted CP-B binding C12/C13: refuses every tampered subject before anything is shown or sealed |
| M241 | cpc-binding | publishing/src/a5/native/trusted-binding.ts | key rotation permanently blocks re-binding (CP-C review P2-7) | KILLED | C11-C14 trusted CP-B binding C11: seals only with the trusted key and the exact owner phrase; forged/legacy/expired/revoked never pass |
| M242 | cpc-binding | publishing/src/a5/native/trusted-binding.ts | owner session of another (dummy-key) authority seals a trusted binding | KILLED | C11-C14 trusted CP-B binding C11: seals only with the trusted key and the exact owner phrase; forged/legacy/expired/revoked never pass |
| M243 | cpc-inbox | publishing/src/a5/native/inbox.ts | owner command accepts agent junk into the pending quota (CP-C review P2-2) | INVALID | typecheck failed: packages/publishing/src/a5/native/inbox.ts(384,34): error TS2722: Cannot invoke an object which is possibly 'undefined'. |
| M244 | cpc-inbox | publishing/src/a5/native/inbox.ts | an owner typo burns the binding request (CP-C review P2-2) | INVALID | typecheck failed: packages/publishing/src/a5/native/inbox.ts(387,66): error TS18047: 'prior' is possibly 'null'. / packages/publishing/src/a5/native/inbox.ts(387,96): error TS18047: 'prior' is possibly 'null'. |
| M245 | cpc-executor | publishing/src/a5/live/sync-transport.ts | pinned fixture executor options stay mutable (CP-C review P3-5) | KILLED | C21-C25 executor integration (live executor over fixture, gate intact) C25: a pinned fixture executor cannot be switched to live mode after construction (review P3-5) |
