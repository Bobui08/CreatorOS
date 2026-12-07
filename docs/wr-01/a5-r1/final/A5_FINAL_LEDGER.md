# WR-01.A5.FINAL checkpoint ledger (resume point)

GO: `WR-01.A5_FINAL_FULL_EXECUTION_PROMPT.txt` (unified CP-C → CP-D → CP-E → CP-F → final acceptance). One handoff at the end: `docs/wr-01/a5-r1/WR-01.A5_FINAL_HANDOFF.md`.
Rule: each row changes only with evidence; approvals are recorded with the owner's exact words and scope, never inferred.

## Reference values (not approvals)

| Item | Value |
|---|---|
| Source HEAD at start | `eae76aa` (CP-C docs); code `baf06d26177ce89db53b2ecc5dbf92d9fe2bd3a1` |
| S7 release digest | `42915b4376ebd431e05fb50c3d1651c965233567d32b420f130275babcc24c3e` (38,834 files) |
| S7 one-paste SHA-256 | `c1fb8306ba890dc70971404de02cb531f358c5bf8021bfb90f70ba9a218f327d` |
| update-release.ps1 SHA-256 | `331c0351a3af8ad2a3424445ff615b243afd85501c9a622c90b5ac8dd3656b48` |
| N8.1 block SHA-256 | `fa71b4ee2b3c2232845a11122340ac470d53aa1a236fae50605f5eb9bc46c0b5` (`cp-c/N8_1_OWNER.ps1.txt`) |
| Installed release (before S7) | `6cc3bee2…8de7` (CP-A) |
| Master / approval / rights | `59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68` / `wr01-a5r1-cpb-430e23316039e3b0` / `12a91c74e84897ce6fd751517b7aef13ba1584b2c210e95b47bbd9107d9e7251` |
| CP-F dry-run approval digest | `1db28dced5ddd7ff5fab85c35c4458e626ecc4b4ca4f63fba21351a07d3c769c` (claude 2.1.333, sonnet-5-5; changes if the CLI updates) |

## Stages

| Stage | Status | Evidence / next |
|---|---|---|
| C1 release provenance | DONE (agent) | 821/821 tracked app files equal git blobs at baf06d2; 38,012 node_modules files from the frozen lockfile; runtime = official node v24.15.0 (`3331e1ff…b4a5`); release dir re-hashed = manifest = digest, 0 links (`evidence/a5-final/provenance.txt`) |
| C1 S7 focused review | DONE | P0 (cmd `for /f` child without /d → HKCU AutoRun elevated) and P1 (agent-writable PATH before powershell.exe) were in the typed cmd preamble, not the hashed scripts; fixed preamble re-reviewed: closed. P2 deferred to next release: re-check `$Rel/app|runtime` links before robocopy + remove .staging on digest failure; `rmdir 2>$null` under Stop; pump hang. Owner note: plaintext API keys in HKCU\Environment |
| C1 S7 deployment | PENDING_OWNER | owner session step 1 |
| C2 N8.1 | PENDING_OWNER | E:\node_modules absent (no project affected); E:\ grants AU Modify without delete-child; block hashed |
| C3 T12 | PENDING_OWNER decision (A or C) | blocks CP-D |
| C4 native rollback rehearsal / DPAPI under wr-publisher | PENDING (after S7/key-init) | fixture rehearsal 20/20 already FIXTURE_VERIFIED |
| C5 key-init, binding | PENDING_OWNER | CP-B submission `cpb-bind-58ea0055d522` dropped in E:\wr-publisher\inbox by the agent; owner session 1 (`final/OWNER_SESSION_1.md`) |
| C6 closure C03/C06–C09/C11/C24 | PENDING | after C5 |
| CP-D OAuth | LIVE_VERIFIED 2026-12-06 (yt-connect + yt-verify ok, read-only, token refresh 3599 s, channel readback equal) | channel `UCrgeI-SKs7KxgWwgr3c4NKw` "Work Rewired" (@workrewiredmedia), project 370546205523, scopes youtube.upload+youtube.readonly, owner typed CONNECT phrase; outbox status has no secret; agent read of `E:\wr-publisher\vault` = Permission denied. S9 installed: digest be92e856…8c8b (S8 kept as app.prev, S7 moved to .retired-42915b43). Build: commit `a5e3186` (yt-connect/yt-verify/yt-disconnect, 10 fixture tests, 535/535 suite); release `be92e856…8c8b`; owner one-paste `cp-c/S9_CPD_ONE_PASTE.ps1.txt`. T12: A1–A3 done 2026-12-06, owner sign-out still pending (old token) |
| CP-E private canary | LIVE_VERIFIED 2026-12-06: yt-canary-status (read-only, readback by id) ok=true, video `lX3_A7Sisuw` status PRIVATE, privacy private, markerMatches true, exit 0; channel identity re-checked equal. One upload, no retry, no publishAt. Gap fix (owner said "Yes, fix it"): commit `b7e13b5` (a 200 + id completion is settled by an immediate readback carrying this attempt's marker → UPLOADED verifiedBy readback; yt-canary-status closes a HELD attempt by id readback with one RECONCILED receipt; 13 canary tests, 548/548 suite), release `bec37509…9bd4`, one-paste `cp-c/S12_CPE_ONE_PASTE.ps1.txt` sha256 `ce012937…6575` (P.0 moves S10 prev to .retired-afcaa09c). 2026-12-07 owner: S12 installed (bec37509), yt-canary-status → ok true, PRIVATE, markerMatches true, "reconciled":"HELD attempt closed by id readback", exit 0. CP-E CLOSED. History: 2026-12-06 owner run 2: S11 installed (f4960c2b), owner checked the subject and typed the exact phrase (a1, nonce f4af1d43); YouTube completed the upload PUT with HTTP 200 + video id `lX3_A7Sisuw` (adapter accepts only 201 as verified, CR-A5-16) → outcome HELD `UPLOAD_UNEXPECTED_200`, no retry. Next: owner runs yt-canary-status (read-only readback by id). Earlier: 2026-12-06 owner run 1: S10 installed ok (afcaa09c), yt-canary-upload refused before the phrase with GATE_BLOCKED HOST_STATE_UNAVAILABLE (publisher DB had no host_state row; nothing consumed, nothing sent). Fix commit `5568386`, release `f4960c2b…841e`, one-paste `cp-c/S11_CPE_ONE_PASTE.ps1.txt` sha256 `78d4e90d…0519` (P.0 moves S9 prev to .retired-be92e856), 545/545 suite | Build: commit `f322b50` (yt-canary-upload / yt-canary-status: one PRIVATE upload, owner phrase bound to approval+video sha16+channel+metadata digest12+attempt+nonce, append-only START/RESULT/RECONCILED receipts, unknown outcome HELD, never retried; fix: videos.insert part adds paidProductPlacementDetails; 8 fixture tests, 543/543 suite); release `afcaa09c…eca1`; owner one-paste `cp-c/S10_CPE_ONE_PASTE.ps1.txt` sha256 `f5595e29…fd25d` (P.0 moves S8 prev to .retired-be4cea9e). Target channel `UCrgeI-SKs7KxgWwgr3c4NKw`, approval `wr01-a5r1-cpb-430e23316039e3b0` |
| CP-F Claude canary 2 | LIVE_PROVIDER_VERIFIED; creative workflow PARTIAL (live bundle → FakeEngine pipeline 9/9, no live render); failover NOT_RUN | Canary 2 ran 2026-12-04 06:39Z (marker + receipt found 2026-12-07; earlier docs still said pending): 1 call, OK, claude-sonnet-5-5 via CLI 2.1.333 on claude.ai team subscription, 21.9 s, usage in 2 / cache-create 4,422 / out 3,454 (A4 manual run 213,291 cache-create; conditions differ). Bundle schema-valid, 7 claims verbatim with same sources. Owner approval wording not in the receipt; 2026-12-07 owner (chat): "Yes, I ran it" (confirms the owner ran canary 2 on 2026-12-04 ~13:39). Report `cp-f/CPF_STATUS.md`, test `tests/integration/cpf-live-bundle.test.ts` (3). Fallback: Codex not installed, Antigravity GUI-only, Gemini CLI 0.1.7 candidate (no adapter, not run) |

## Approvals received (exact words)

(none yet under A5.FINAL)
- 2026-12-06, owner (chat): "Tôi chọn Option A cho T12. Tôi đồng ý thay đổi quyết định C5 trước đây: tạo tài khoản wr-admin riêng và chuyển tài khoản Windows hiện tại thành Standard User." Conditions: verify wr-admin elevates before demotion; no loss of admin; keep profile/repos/tools; rollback; owner types passwords/UAC; nothing out of scope. Scope = decision only; each script still needs its exact DUYỆT line.
- 2026-12-06, owner (chat): "Đồng ý về định hướng thực hiện S7, N8.1, KEY-INIT và BINDING. Trình exact commands và digest…" → direction only, NOT execution approval. Exact lines requested in `OWNER_SESSION_1.md` §0.
- HKCU\Environment secret-like names (values never shown): OPENAI_API_KEY, GOOGLE_CLIENT_SECRET, GOOGLE_CLIENT_ID. Owner: report names + proposal only.
- T12 scripts reviewed (P1 `-Member $u.SID` and P2 A2 launch fixed; P3 hardening applied): A1 `6953c624…e094` (min length 12 removed at owner request), A2 `ec52e698…657e` (integrity check fixed: read from whoami), A3 `ed1c75d2…251f`, rollback `059399a9…3320`.
- 2026-12-06 owner session 1: steps 1–9 done by the owner (status after key-init: `"publishing":"ENABLED","problems":[]`; outbox `dpapi-probe.sealed` 294 B). Step 10 bind-canary: attempt 1 typed an old nonce (correct MISMATCH); later attempt: phrase accepted, then `exit=1` with no JSON (error went to stderr, which Invoke-Pub does not capture). Diagnosis pending (stderr capture line). Agent: C07 cross-user DPAPI = PASS natively (publisher blob is DPAPI; agent decrypt DENIED; agent self round-trip OK).
- Found gap (fix in next release): publisher-entry has no top-level catch → errors leave no JSON line; Invoke-Pub does not redirect stderr; no CLI-level bind-canary test.
- 2026-12-07, external review (ChatGPT, relayed by owner): A5 ACCEPTED WITHIN VERIFIED SCOPE, PRIVATE_CANARY_ACCEPTED_WITH_LIMITATIONS; A5_SECURITY_GATE = PASS_PRIVATE_CANARY_SCOPE_ONLY; CR-A5F-01..10 carried to A6/A7 (`A5_EXTERNAL_REVIEW_DISPOSITION.md`). A5 CLOSED.
