# A1-T22 mutation report

Generated 2026-12-04T11:15:01.151Z on win32 10.0.26340 / Node v24.15.0 / HEAD 74ab5db380fc.

Command: `node tests/mutation/run-mutations.ts --only M131,M189,M202,M207,M208,M209,M210,M211,M212,M213,M214,M215,M216,M217,M218,M219,M220,M221,M222,M223,M224,M225,M226,M227,M228,M229,M230,M231,M232 --no-a0 --concurrency 2 --timeout 300 --out docs/wr-01/a5-r1/evidence/mutation --report mutation_r1_rerun`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 29 | 29 | 25 | 1 | 1 | 2 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M131 | a4-queue | service/src/service.ts | A1 workflow worker claims production stage jobs | KILLED | WR-01.A4 production workflow (FakeEngine) A4-P01 isolated pilot: 9 stage jobs on the existing queue, all receipts accepted, FIXTURE master, no publish run/intent; release waits for human playback |
| M189 | a5-spool | publishing/src/spool.ts | no re-hash of the spool copy right before upload (TOCTOU) (A5; R1: verified on the send handle) | KILLED | CR-A5-08 verified handle, hash-while-send openForSend refuses a same-size swap before any byte is streamed (pre-hash on the send descriptor) |
| M202 | a5-duplicate | service/src/workflow.ts | A1 publish job dispatches an A5-owned intent (review P1-2) (A5; R1 CR-A5-14 reaches it directly) | KILLED | A5.R1 CR-A5-14 (M202): A1 publish job never dispatches an A5-owned intent a retried A1 publish job hits the A5_INTENT guard and leaves the intent untouched |
| M207 | a5r1-trusted-load | publishing/src/dispatch.ts | stored manifest looked up by anything but the approved digest (CR-A5-07) | KILLED | CR-A5-07 trusted storage by id a manifest that is not in the store, or an account whose stored identity differs, blocks before any call |
| M208 | a5r1-trusted-load | publishing/src/dispatch.ts | account identity taken from the approval instead of the account store (CR-A5-07) | KILLED | CR-A5-07 trusted storage by id a manifest that is not in the store, or an account whose stored identity differs, blocks before any call |
| M209 | a5r1-handle | publishing/src/a5/youtube.ts | upload not streamed from the verified handle (CR-A5-08) | KILLED | CR-A5-08 verified handle, hash-while-send streams the verified spool bytes once; the transport sees a matching hash |
| M210 | a5r1-handle | publishing/src/a5/fixture-transport.ts | post-send hash mismatch not reported as AMBIGUOUS (CR-A5-08) | KILLED | CR-A5-08 verified handle, hash-while-send bytes changed after verification are AMBIGUOUS (never retried), not a definite failure |
| M211 | a5r1-worker | publishing/src/dispatch.ts | A5 worker executes a non-A5 job kind (CR-A5-09) | KILLED | CR-A5-09 dedicated job kind and worker refuses a non-publish_a5 job and a payload with extra fields |
| M212 | a5r1-worker | publishing/src/dispatch.ts | worker trusts a self-declared transport kind (CR-A5-09) | KILLED | CR-A5-09 dedicated job kind and worker no environment variable or self-declared transport enables a live path |
| M213 | a5r1-worker | service/src/service.ts | A1 workflow worker claims publish_a5 jobs (CR-A5-09) | KILLED | CR-A5-09 dedicated job kind and worker dispatches a publish_a5 job once and never retries; the A1 worker never claims it |
| M214 | a5r1-recheck | publishing/src/publisher.ts | no gate re-check inside the send-intent transaction (CR-A5-10) | KILLED | CR-A5-10 atomic re-check at the send-intent tx and the final pre-network boundary rights revoked between the gate and the send-intent transaction: BLOCKED, intent stays LOCAL_QUEUED, nothing sent |
| M215 | a5r1-recheck | publishing/src/dispatch.ts | no re-check at the final pre-network boundary (CR-A5-10) | KILLED | CR-A5-10 atomic re-check at the send-intent tx and the final pre-network boundary approval revoked or lease lost right before the network: definite BLOCKED, no initiate |
| M216 | a5r1-oauth | publishing/src/a5/live/youtube-live.ts | OAuth callback accepts a forged state (CR-A5-11) | KILLED | CR-A5-11 least-privilege installed-app OAuth (no consent, no network) requests exactly youtube.upload + youtube.readonly with PKCE S256, state and a 127.0.0.1 loopback |
| M217 | a5r1-held | publishing/src/dispatch.ts | non-owner resolves a held destination (CR-A5-12) | KILLED | CR-A5-12 owner-only HELD resolution agents cannot resolve; ABANDON blocks for good and never re-uploads |
| M218 | a5r1-held | publishing/src/dispatch.ts | owner adopts a remote object created by another intent (CR-A5-12) | KILLED | CR-A5-12 owner-only HELD resolution ADOPT requires a readable object carrying this intent marker |
| M219 | a5r1-rights | publishing/src/a5/rights.ts | pending/unknown asset receipt treated as CLEARED (CR-A5-13) | KILLED | CR-A5-13 rights bound to the A4 receipts, master and playback pending code/GSAP receipt -> UNKNOWN; revoked -> REVOKED; other master -> problem |
| M220 | a5r1-rights | publishing/src/a5/rights.ts | rights of another master accepted (CR-A5-13) | KILLED | CR-A5-13 rights bound to the A4 receipts, master and playback pending code/GSAP receipt -> UNKNOWN; revoked -> REVOKED; other master -> problem |
| M221 | a5r1-no-retry | publishing/src/publisher.ts | marker absence on a real platform leads to SAFE_TO_RETRY (CR-A5-15) | KILLED | CR-A5-15 no retry from marker absence; durable send journal ambiguous before an id, marker not found after the window: HELD (owner), never SAFE_TO_RETRY |
| M222 | a5r1-no-retry | publishing/src/a5/youtube.ts | session upload_id written to the journal (CR-A5-15) | KILLED | CR-A5-15 no retry from marker absence; durable send journal ambiguous before an id, marker not found after the window: HELD (owner), never SAFE_TO_RETRY |
| M223 | a5r1-policy | publishing/src/a5/youtube.ts | paid placement declaration left unset (CR-A5-16) | TIMEOUT | deadline 300s exceeded; process tree killed |
| M224 | a5r1-policy | publishing/src/a5/youtube.ts | made-for-kids sent as a global literal (CR-A5-16) | TIMEOUT | typecheck failed:  |
| M225 | a5r1-policy | publishing/src/a5/youtube.ts | upload completion other than 201 Created treated as a verified create (CR-A5-16) | KILLED | CR-A5-16 upload completion status only 201 Created is a verified create; 200 with an id is kept as an early id (AMBIGUOUS, reconciled by id) |
| M226 | a5r1-transport | publishing/src/a5/live/youtube-live.ts | redirect accepted after a write (CR-A5-16) | KILLED | CR-A5-16 request policy and the strict live executor (injected fetch, no network) executor: refused URLs are never fetched; redirects/oversize after a write are AMBIGUOUS; the token never leaks |
| M227 | a5r1-transport | publishing/src/a5/live/youtube-live.ts | non-default port allowed (CR-A5-16) | KILLED | CR-A5-16 request policy and the strict live executor (injected fetch, no network) allowlist: https, exact hosts/paths, default port, no userinfo or fragment |
| M228 | a5r1-transport | publishing/src/a5/live/youtube-live.ts | unbounded response parsing (CR-A5-16) | KILLED | CR-A5-16 request policy and the strict live executor (injected fetch, no network) executor: refused URLs are never fetched; redirects/oversize after a write are AMBIGUOUS; the token never leaks |
| M229 | a5r1-held | publishing/src/dispatch.ts | a held intent resolved under an approval it did not consume (review P3) | KILLED | CR-A5-12 owner-only HELD resolution only the approval this intent consumed can resolve it; KEEP/ABANDON do not need the dispatch loader |
| M230 | a5r1-handle | publishing/src/a5/youtube.ts | insert initiated without a verified upload handle (orphan session) (review P3) | INVALID | tests failed only with non-assertion errors (not counted as a kill): Error: FIXTURE_NO_SCRIPT: youtube.videos.insert / at FixtureTransport.send (~/AppData/Local/Temp/wr-a1mut-M230-Ix2xRl/packages/publishing/ |
| M231 | a5r1-transport | publishing/src/a5/live/youtube-live.ts | 308 with a Location followed/accepted as resume-incomplete (review P3) | KILLED | CR-A5-16 request policy and the strict live executor (injected fetch, no network) executor: refused URLs are never fetched; redirects/oversize after a write are AMBIGUOUS; the token never leaks |
| M232 | a5r1-rights | publishing/src/a5/rights.ts | rights binding echoes the request instead of the snapshot (review P2-10) | SURVIVED | all 26 targeted tests passed |
