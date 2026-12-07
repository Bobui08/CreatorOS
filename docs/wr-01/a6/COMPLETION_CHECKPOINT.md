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
| 4 | V2 bundle (one approved Claude call + ONE focused revision), render, QA | IN_PROGRESS | Call 1 (`719250a9…`, 8,618 output tokens, list $0.117 on the subscription) returned a schema-valid bundle WITHOUT `voiceSamples`: the comparison would be silent. Now fail-closed in the contract. 7 deterministic problems feed the one revision call (dry-run digest `a5debceb…`, input 17,564 chars, command line ~26.4k/30k). Evidence: `evidence/v2/call-1/`, `evidence/v2/revision-dry/`. |
| 5 | Analytics depth + learning hardening | PENDING | |
| 6 | Trusted plan import + general private dispatch | PENDING | owner gates: release deploy, upload approval |
| 7 | Security CR-A6-06..09, OAuth readiness | PENDING | |
| 8 | Agent fallback: Antigravity first (owner change 2026-12-07), Codex second | PROPOSAL READY | `research/ANTIGRAVITY.md`: `agy -p --output-format json --json-schema` headless (re-checked on the official headless page), free Individual plan, Gemini CLI no longer free for personal sign-in. Gaps: no no-tools flag (global deny rules), reported hangs (hard kill at 180 s), quota numbers unpublished. Owner gates: install, sign-in, settings, smoke test; otherwise WAITING_AGENT. |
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
