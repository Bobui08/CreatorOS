# CP-C security closure matrix (C01–C27) and CP-D readiness

Classes: DOC_VERIFIED, FIXTURE_VERIFIED, NATIVE_VERIFIED, OWNER_APPROVED, PENDING_OWNER, NOT_RUN, BLOCKED.

"Native" here means a real Windows API call or process under the **agent** identity, unless it says otherwise. Every check under the wr-publisher identity waits for the owner-run release update (S7).

| # | Acceptance group | Class | Evidence / what remains |
|---|---|---|---|
| C01 | Baseline and evidence integrity | NATIVE_VERIFIED | S0 read-only baseline: installed release digest recomputed by `computeReleaseDigest` = owner build `6cc3bee2…8de7` (53 s). `SHA256SUMS` re-verified |
| C02 | Existing publisher deployment preserved | NATIVE_VERIFIED (read-only) | `E:\wr-publisher` was never written. The rehearsal used only a disposable folder |
| C03 | N8 module-resolution protection | FIXTURE_VERIFIED + NATIVE_VERIFIED (guard, agent) / **PENDING_OWNER** (N8.1 placeholder) | Resolve guard refuses 6 vectors and maps `@wr/*` to the sealed sources (P1-1). The startup check requires the protected `E:\node_modules`. N8.1 needs exact approval (`N8_T12_STATUS.md`) |
| C04 | T12 administrator isolation | **PENDING_OWNER** (OPEN) | Options A/B/C proposed; C recommended. Nothing created |
| C05 | Native rollback rehearsal | FIXTURE_VERIFIED (non-elevated, disposable folder, real moves/locks/junctions) | `update-release.ps1` + `rehearsal-fixture.ps1`: 19/19. The elevated rehearsal on the real root = NOT_RUN (part of S7, owner) |
| C06 | DPAPI dummy round trip | NATIVE_VERIFIED (agent) / PENDING_OWNER (wr-publisher) | `DPAPI_NATIVE_PROBE_REPORT.md` |
| C07 | Cross-user credential isolation | PENDING_OWNER | Needs `dpapi-probe` as wr-publisher, then the agent unprotect attempt |
| C08 | Wrong-user startup rejection | FIXTURE_VERIFIED (30 invariant cases) + NATIVE_VERIFIED (agent identity refused: real `whoami` parse) / PENDING_OWNER (`status` as wr-publisher) | `startup.ts`. Includes data/vault group-ACE (P1-2) and localized whoami (P3-4) |
| C09 | Trusted key initialization | FIXTURE_VERIFIED (real DPAPI, agent) / PENDING_OWNER (real key) | `key-init` once; rotate only with the exact id; link/invalid refused |
| C10 | Dummy-key invalidation | FIXTURE_VERIFIED | Dummy-sealed approvals give `*_SEAL_INVALID` under the trusted key; the legacy key is retired at init |
| C11 | Trusted CP-B receipt binding | FIXTURE_VERIFIED / PENDING_OWNER (real binding) | `TRUSTED_BINDING_STATUS.md` |
| C12 | Artifact and rights tampering | FIXTURE_VERIFIED | 12 tamper cases, plus the owner-typed rights digest (P2-3) |
| C13 | Disclosure and scope tampering | FIXTURE_VERIFIED | Synthetic, made-for-kids, paid placement, public, scheduled and scope expansion all refused |
| C14 | Approval replay and revocation | FIXTURE_VERIFIED | Replay `ALREADY_USED`; forged/edited row, revoked, expired, duplicate; rebind after rotation (P2-7) |
| C15 | Bounded inbox parsing | FIXTURE_VERIFIED | `cpc-inbox.test.ts` (25). Limits 64 KiB / 64 entries / 16 pending / 512 MiB / depth 8 |
| C16 | Oversized and malformed requests | FIXTURE_VERIFIED | Oversize, depth, `__proto__`, unknown keys, bad kind and malformed JSON are refused without echoing content |
| C17 | Path traversal and junctions | FIXTURE_VERIFIED (real junctions and hard links on NTFS) | Request/media/inbox/ledger links refused; unsafe names refused |
| C18 | Protected media-spool integrity | FIXTURE_VERIFIED | Spool copy hash-verified; post-send hash mismatch gives AMBIGUOUS (M210) |
| C19 | Dedicated publishing worker isolation | FIXTURE_VERIFIED | M211/M212 killed (re-run) |
| C20 | Destination account identity | FIXTURE_VERIFIED | M184–M186 killed (re-run); C21 identity readback |
| C21 | Executor e2e with fixture transport | FIXTURE_VERIFIED | `LIVE_EXECUTOR_INTEGRATION_REPORT.md` |
| C22 | Uncertain remote state, no duplicate | FIXTURE_VERIFIED | AMBIGUOUS gives HELD; no second PUT; `ALREADY_VERIFIED` |
| C23 | Final pause/revocation check | FIXTURE_VERIFIED | Pause, revoke, rights and a missing gate (P2-4) block with 0 exchanges |
| C24 | Safe release update and rollback | FIXTURE_VERIFIED (script) / PENDING_OWNER (real update) | `RELEASE_UPDATE_AND_ROLLBACK.md` |
| C25 | No real network or OAuth | FIXTURE_VERIFIED | Live transport refused by the gate; no token requested. No OAuth/credential code path was run |
| C26 | Regression and evidence integrity | FIXTURE_VERIFIED | `QA_AND_REVIEW.md` |
| C27 | Focused review and re-review | DOC_VERIFIED | `QA_AND_REVIEW.md`: 2 P1, 7 P2 and 5 P3 found; fixed; re-review of the fixes only |

## CP-D readiness matrix

| CP-D precondition (GO §13) | State |
|---|---|
| N8 resolved and verified | **NO**: PENDING_OWNER (N8.1 + probe + `status`) |
| T12 resolved within the threat model | **NO**: PENDING_OWNER (decision A/B/C) |
| Trusted publisher release installed and verified | **NO**: PENDING_OWNER (S7 update) |
| DPAPI native isolation verified | **NO**: PENDING_OWNER (C06 as wr-publisher, C07) |
| Real owner key initialized safely | **NO**: PENDING_OWNER (`key-init`) |
| Dummy approvals invalidated | FIXTURE_VERIFIED; becomes real when the key is initialized |
| CP-B trusted binding completed | **NO**: PENDING_OWNER (`bind-canary`) |
| Bounded inbox and startup identity verified | FIXTURE_VERIFIED; native `status` PENDING_OWNER |
| Executor integration passed with fixture transport | **YES**: FIXTURE_VERIFIED |
| No unresolved security-critical findings | **YES** for P0/P1 (see `QA_AND_REVIEW.md`); open items are listed there with their closing checkpoint |

**CP-D = NOT READY.** CP-C = **BLOCKED_ON_OWNER**.
