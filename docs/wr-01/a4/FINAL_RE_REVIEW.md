# A4 final re-review

There were two independent passes. Each reviewer started with a fresh context, worked read-only and edited nothing. The
fixes were made by the lead, and the disposition of every finding is in `REVIEW_DISPOSITION.md` (A4 section).

## Pass 1: full review of the A4 production code (221k tokens)
| ID | Severity | Finding |
|---|---|---|
| C1 | Critical | When HyperFrames lint crashed (`{ok:false,error,findings:[],errorCount:0,filesScanned:0}`, exit 1), the crash was counted as a clean pass |
| I1 | Important | The voice gate keyed on script lines, so a network TTS (edge-tts) voice could be accepted |
| I2 | Important | Only `index.html` was linted. Other authored files could escape the lint and widen the waiver |
| I3 | Important | The owner's existing older database was migrated automatically on open (no consent, no backup) |
| I4 | Important | There was no abort test on the real adapter (child plus grandchild process tree) |
| M1 | Minor | The media route hashed the file, then read it again to serve it, and it served jpg or any production artifact |
| M2 | Minor | The scene is not re-verified against the STORYBOARD hashes right before RENDER |
| M3 | Minor | The "output unchanged" branch never fires |
| M4 | Minor | Rights receipts are append-only and cannot be revoked (there is no REVOKED row) |
| M5 | Minor | If a worker dies, its render tree may be orphaned, and a retry can render twice |
| M6 | Minor | `render()` ran without the LumReels jail |

## Pass 2: recheck of the fixes (171k tokens)
| ID | Verdict | Note |
|---|---|---|
| C1 | CONFIRMED_FIXED | `hfLintIntegrityProblems` flags the real crash shape, timeouts and non-JSON output. The stale code comment ("exits 0 with errors") was corrected afterwards |
| I1 | CONFIRMED_FIXED (residual) | `audioSpecProblems` uses the same Kokoro voice regex as LumReels, and `'other'` is refused at any line count. Residual: if Kokoro fails, LumReels still **attempts** the edge-tts network call. The result is refused after the fact (`voiceFromLog`), so no such master is ever accepted, but "no network TTS attempt" is not claimed |
| I2 | CONFIRMED_FIXED | The allowlist runs before `syncLib`. Allowed `lib/` paths must exist in the engine and are overwritten from it. No svg/js/html, no links |
| I3 | PARTIAL → FIXED | The guard and `wr db upgrade` are correct, but they broke A2-T02, which seeds a v2 DB. **Fixed:** that test now passes the explicit `allowSchemaUpgrade` (the consent path) |
| I4 | CONFIRMED_FIXED | The test uses the real `createLumReelsEngine.render`. Both child and grandchild are gone after abort |
| M1 | CONFIRMED_FIXED | The file is read once, the returned buffer is hashed, and only the master named by an ACCEPTED RENDER receipt is served |
| M6 | CONFIRMED_FIXED | The jail is the attempt dir. A LumReels jail violation makes the render exit 2, which gives `ok=false` |
| Mutants M129, M140–M145 | judged KILLABLE from the test code | confirmed by running them (QA_REPORT, mutation section) |

New in pass 2, and their disposition:

| # | Severity | Finding | Disposition |
|---|---|---|---|
| R2-1 | Important | A2-T02 red: the I3 regression above | **FIXED** (`tests/integration/research.test.ts`, `helpers.ts`) |
| R2-2 | Minor | The `wr db upgrade` backup may not be byte-exact if another process still holds the database. The restore hint did not mention a leftover `-wal`/`-shm` | **FIXED**: a busy `wal_checkpoint(TRUNCATE)` is refused before any backup is written (test in A4-M03, mutant M146), and the restore hint now says to delete `wr.db-wal`/`wr.db-shm` |
| R2-3 | Minor | The media route reads and hashes the whole master on every request, Range requests included | **ACCEPTED / documented**: A4 masters are about 7 MB and served to one local owner session. A5 should add a verified-hash cache keyed by (artifact, mtime, size) before larger masters or remote viewers |
| R2-4 | Minor | TECH_QA probes the file from disk after `mediaFile` hashed a separate read (small TOCTOU window) | **ACCEPTED / documented**: the media root is owner-local, and the TECH_QA receipt records the master sha. A5 can probe a verified temp copy |
| R2-5 | Minor | `yes` was missing from `BOOLEAN_FLAGS`, so `wr --yes db upgrade` swallowed `db` (it failed safe) | **FIXED** |

## Result
There are no open Critical or Important findings. M2–M5, R2-3 and R2-4 are documented limitations carried to
`A5_DEPENDENCY_NOTES.md`.
