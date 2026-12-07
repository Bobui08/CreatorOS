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
| 4 | V2 bundle (call 1 + ONE focused revision), render, QA | RENDERED, owner playback pending | Revision call 2 (`a5debceb…`) fixed all 7 problems. Final master 45.2 s `3a9c0f1d…`: TECH_QA PASS, inserts APPLIED, -14.1 LUFS. CREATIVE_PACING_QA FAIL on pixel gap only (4.5 s vs 4.0; missed cut scores 0.19). `V2_KOKORO_PILOT_REPORT.md`, `evidence/v2/final/`. |
| 5 | Analytics depth + learning hardening | PENDING | |
| 6 | Trusted plan import + general private dispatch | PENDING | owner gates: release deploy, upload approval |
| 7 | Security CR-A6-06..09, OAuth readiness | IN_PROGRESS | CR-A6-06 `-Mode Retire` journaled + Resume (rehearsal 34/34). CR-A6-08 publisher output mask + launcher stderr mask (tests 2/2). CR-A6-09 bounded launcher with job object (fixture 9/9). Next: CR-A6-07 in the S14 one-paste, OAuth doc. |
| 8 | Agent fallback: Antigravity first (owner change 2026-12-07), Codex second | OWNER GATE: CLI not installed | The owner installed and signed in to the Antigravity desktop app; the `agy` CLI (headless route) is NOT on this PC (no `agy` on PATH, no `~/.gemini/antigravity-cli`). Adapter waits for the CLI install + settings. |
| 9 | 30-day plan | PENDING | research input ready |
| 10 | Final QA + independent review + handoff | PENDING | |

Notes:
- The V1 pilot dry-run digest now differs from the approved V1 digest (`90fd4101…`): the JSON schema sent with the call is
  derived from `CreativeBundleSchema`, which gained optional fields. The V1 call was used once and stays valid evidence.
- Bash heredocs in this environment can drop backslashes: patches with `\` are written as files first.
- Only 2 Kokoro voices are cached offline (af_heart, am_michael); a third voice needs a download (not requested).
- Owner change (2026-12-07): the fallback agent is Antigravity first instead of Codex; the Codex proposal stays as reference only.
- Claude CLI input cap raised 12k -> 20k chars for the one revision; the binding limit is now an explicit gate on the
  quoted Windows command line (<= 30,000 of 32,767 chars).
