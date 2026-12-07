# WR-01.A6 unified completion: checkpoint log

Phase: A6 unified completion and creative quality hardening (ChatGPT GO, 2026-12-07). The start HEAD is `684cbea`. A7 is
NOT_STARTED.

Already done before this GO (the review text predates these):
- T12 closed (`1d7a1e5`);
- S13 installed;
- `yt-verify` lifecycle OK;
- read-only Analytics consent and sync are live, with 280 values imported (`590868c`, `684cbea`).

| # | Workstream | State | Notes |
|---|---|---|---|
| 1 | Research track (market evidence, OAuth/policy, Codex CLI) | DONE | `docs/wr-01/a6/research/` (3 files). The 2026-11-02 private-upload change is CONFIRMED: an upload without `privacyStatus` is now public, so the publisher must always send `private` itself. |
| 2 | Creative root cause + LumReels capability | DONE | V1 = 7 text templates, one per beat, one dark style, `visual`/`motion` ignored, no real demo. Measured on V1: CREATIVE_PACING_QA FAIL (9.8 s hold, 85 % text-only, 0 pixel cuts). |
| 3 | Creative schema/compiler + creative QA | DONE (code), tests 12/12 | Additive shots/direction/voiceSamples; `wr.scene-compiler/2`; base64 scene WAVs; engine voice-insert post-mix; `creative-qa.ts`; real offline demo capture (2 voices). |
| 4 | V2 bundle (call 1 + ONE focused revision), render, QA | RENDERED; owner watched 2026-12-07, ACCEPTABLE_FOR_PILOT | Revision call 2 (`a5debceb…`) fixed all 7 problems. Final master 45.2 s `3a9c0f1d…`: TECH_QA PASS, inserts APPLIED, -14.1 LUFS. CREATIVE_PACING_QA FAIL on pixel gap only (4.5 s vs 4.0; missed cut scores 0.19). `V2_KOKORO_PILOT_REPORT.md`, `evidence/v2/final/`. |
| 5 | Analytics depth + learning hardening | DONE (code + tests) | `7c21adb`: top-videos startIndex paging (bounded), documented report-combination test, ANALYTICS_LIVE vs DATA_STATUS split, 30-day authorization retention purge, revocation applied on status read, `--renew` in-place re-consent (keeps analytics), learning `wr.learning/2` cohorts + exploration + association-only. Live: needs S14 for `--renew`. |
| 6 | Trusted plan import + general private dispatch | PARTIAL | `d5a8aaa`/`a8260d1`: trusted `import-plan` (re-derive, owner phrase, publisher-key seal, replay/conflict refusal) FIXTURE_VERIFIED, hardened after review (11 tests). Not built: the publisher command that assembles release approval + intent + dispatch for a plan video. LIVE_PRIVATE_DISPATCH_VERIFIED = NO. |
| 7 | Security CR-A6-06..09, OAuth readiness | DONE; S14 installed by the owner 2026-12-07 | CR-A6-06 Retire (rehearsal 34/34), CR-A6-07 in the S14 one-paste (no link/hardlink, admin-only ACL, re-hash before every run), CR-A6-08 masking (2/2), CR-A6-09 bounded launcher (9/9) loaded hash-checked from the installed release. OAuth doc done. |
| 8 | Agent fallback: Antigravity first (owner change 2026-12-07), Codex second | OWNER GATE: settings + canary | The `agy` CLI v1.5.18 IS installed (`~/.gemini/bin/agy.exe`, not on PATH). Adapter + canary built (`4078cb8`, tests 4/4). Owner: create the restrictive settings file (`node scripts/a6-agy-settings.ts --write`), then approve the canary digest. LIVE_FAILOVER_VERIFIED = NO until then. |
| 9 | 30-day plan | DONE (PROPOSED) | `CONTENT_PLAN_30D.md` (13 slots, 3 exploration, sourced; W1-1 Win+V needs an owner decision), `OAUTH_LONG_TERM_READINESS.md` (`655a0c6`). |
| 10 | Final QA + independent review + handoff | DONE | One independent reviewer, code only: 8 findings (no critical), all fixed with tests in `8e28c1f` plus a finding-3 test. Lanes: vitest, typecheck, lint, e2e 42/42, mutation, stress 3/3, launcher fixture 11/11, secret scan 0 hits. Handoff: `WR-01.A6_FINAL_HANDOFF.md` §0. |

Notes:
- The V1 pilot dry-run digest now differs from the approved V1 digest (`90fd4101…`): the JSON schema sent with the call is
  derived from `CreativeBundleSchema`, which gained optional fields. The V1 call was used once and stays valid evidence.
- Bash heredocs in this environment can drop backslashes: patches with `\` are written as files first.
- Only 2 Kokoro voices are cached offline (af_heart, am_michael); a third voice needs a download (not requested).
- Owner change (2026-12-07): the fallback agent is Antigravity first instead of Codex; the Codex proposal stays as reference only.
- Claude CLI input cap raised 12k -> 20k chars for the one revision; the binding limit is now an explicit gate on the
  quoted Windows command line (<= 30,000 of 32,767 chars).
