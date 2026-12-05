# CP-C S8: QA and review

Evidence lives in `evidence/cp-c/`. Code commits: `9fb9d56`, `11c82d9`, `cd15ff2`, `baf06d2` (local only).

## Regression (final code)

| Suite | Result |
|---|---|
| `npx vitest run` (all) | 42 files, **501/501** PASS (`vitest-full.tail.txt`) |
| `packages/publishing` | 10 files, 202/202 |
| `cpc-security.test.ts` | 47 tests (C03, C06, C08–C25; native DPAPI and native subprocess fixtures) |
| `cpc-inbox.test.ts` | 25 tests (C15–C18) |
| `tsc -p tsconfig.json --noEmit` | clean |
| `node scripts/lint.mjs` | OK (10 rules, 138 files) |
| `schemas:check` | 79 schemas, no drift |
| Release update rehearsal (`rehearsal-fixture.ps1`) | **20/20** PASS (`rehearsal-fixture.txt`) |

## Mutation guards

| Run | Scope | Result |
|---|---|---|
| r1 (`mutation_cpc_r1.*`) | Affected existing guards: M04/M05 (owner auth: `auth.ts` changed), M181–M215 (A5 dispatch, live gate, account identity, worker isolation, final recheck: `dispatch.ts` and `fixture-transport.ts` changed); new CP-C guards M233–M245 | 33 run: **31 killed, 0 survived**, 2 invalid (M243/M244: the mutant did not typecheck) |
| r2 (`mutation_cpc_r2.*`) | M243 and M244 rewritten, plus new M246 | **3/3 killed** |

The new guards cover:
- data/vault group ACE (P1-2);
- LC/RP as write;
- root inheritance;
- localized whoami;
- `@wr` redirect and refusal of unknown names (P1-1);
- missing binding gate;
- owner-typed rights digest;
- per-key binding and playback;
- `owns()`;
- inbox select and re-offer;
- frozen executor options.

r1 ran before the last re-review fixes, which changed `release-approval.ts` and the CLI. No r1 mutant targets those lines; M246 covers the new playback key. Real-tree integrity: OK in both runs.

## Focused independent review (one reviewer, read-only)

| Round | Findings | Disposition |
|---|---|---|
| 1 (full CP-C diff) | **P1-1** the sealed release cannot load (type stripping refused under `node_modules`); **P1-2** data/vault group grants pass the startup check; P2-1 `LC`/`RP` treated as read; P2-2 inbox junk blocks binding and a typo burns the request; P2-3 owner phrase does not cover rights, and playback is implied; P2-4 binding gate optional; P2-5 Resume not crash-safe; P2-6 Rollback not journaled; P2-7 rotation kills the binding; P3-1..5 (worker guard, grants on resume, 3 weak tests, localized whoami, mutable options) | All fixed, with tests or mutants |
| 2 (fixes only) | **P1** Resume could delete the only verified release (`Clear-Failed` before verification); P2-a playback cannot be redone after a typo or rotation; P2-b a rights-digest typo burns the request | Fixed: revert-on-mismatch with `Clear-Failed` only after verification (rehearsal case 20); per-key playback plus `record-playback`; rights digest in `select` |
| 3 (fixes only) | P1 and P2-a fixes hold. **P2:** keeping `_NOT_EXPECTED` requests lets decoys refill the pending quota | Fixed as recommended: the owner-typed rights digest is part of `select`, and every prepare failure is REJECTED |

| Lead self-check (pre-deployment native walk-through) | The real CP-B receipt run through `prepareCanaryBinding` found that the publisher spool would be empty (`ARTIFACT_NOT_IN_SPOOL` for every real binding). The ACL walk-through found that `Save-Record` replaced `deploy-record.json` and so dropped the A3 read grant | Fixed: `11c82d9` (binding submission carries the master, which is spooled and hash-verified; test added); `cd15ff2` (re-grant R after the replace). A full-suite run also hit a transient Windows `EPERM` on an atomic rename (antivirus/indexer). That is fixed in `baf06d2` with a bounded retry (about 1.6 s, then fail closed) and a native exclusive-lock test. The real receipt now passes inbox → spool → prepare end to end (agent, temp dirs) |

**No unresolved P0/P1/P2.**

## Open items (below P2), with the checkpoint that closes each

| Item | Severity | Closes at |
|---|---|---|
| `playbackStatus` in `publishing-a5-service.ts` looks up without a keyId, so it shows PENDING for trusted-key records. Display only, not a gate | P3 | CP-D (service wiring of the trusted runtime) |
| Inbox flooding: after 64 entries the scan processes nothing until the operator archives entries. Fail closed | P3 / ops | CP-D runbook |
| Live-mode `fetch` header handling (`content-length` etc.) is untested; live mode is never run in CP-C | P3 | CP-D/E |
| Native checks under wr-publisher (C06/C07/C08/N8 `status`), the real update and rollback, and the real key/binding | PENDING_OWNER | S7 owner run |
| Secret scan: +1 `GENERIC_SECRET_ASSIGN` in `cpc-security.test.ts` is the dummy `DUMMY-REFRESH-not-a-real-token-77aa`, the same class as the two accepted A5 test hits | info | none |
