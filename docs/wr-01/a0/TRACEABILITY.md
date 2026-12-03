# WR-01 — Requirement Traceability (A0 baseline)

| Req | Module (spec §12.1) | A0 evidence | A0 status | Primary phase | Final verify |
|---|---|---|---|---|---|
| FR01 registry & isolation | core, storage | queue Q-06 (FK + scoped claim), router C2-16 (channel identity) | FIXTURE_VERIFIED (pattern) | A1 | A7 |
| FR02 research | research | TRACK_D2 source access matrix | DOC_ONLY | A2 | A7 |
| FR03 competitor intelligence | research | method in A1 plan §A2 prep; no live data | NOT_RUN | A2 | A7 |
| FR04 planner + approval | planner, core | sealed approval + gate D3-B (13 negative assertions; the actor field is not a security boundary, F-09); TZ/DST T-01 | FIXTURE_VERIFIED (pattern) | A3 (authority A1) | A7 |
| FR05 agent router | agents | router 30 tests + guard mutants; CLI help/version | FIXTURE_VERIFIED; LIVE NOT_RUN | A1 mock, A4 native | A7 |
| FR06 production (LumReels) | production | 2 synthetic renders 9:16 + 16:9, ffprobe, SHA-256 | NATIVE_LOCAL_VERIFIED (Windows) | A4 | A7 |
| FR07 QA | production | ffprobe stream/duration/decode checks on probe (no audio stream: silent probe by design); HyperFrames lint error from LumReels runtime recorded; D3 QA verdicts are hard-coded fixtures; gate requires PASS (UNKNOWN≠PASS) | partial (technical only) | A4 | A7 |
| FR08 platform metadata | publishing | 3 variant fixtures hashed into release manifest | FIXTURE | A5 | A7 |
| FR09 publisher | publishing | platform matrix DOC_ONLY; fake publish/retry/reconcile D3, D3-C/D/E (fake can duplicate); intent uniqueness Q-05; marker-based reconcile = hypothesis (F-04) | DOC_ONLY + FIXTURE | A5 | A7 |
| FR10 analytics | analytics | null+reason snapshot fixture; API constraints DOC_ONLY | FIXTURE + DOC_ONLY | A6 | A7 |
| FR11 learning | analytics | — | NOT_RUN | A6 | A7 |
| FR12 operations | apps/* | emergency stop semantics D3-D; offline tick T-02 | FIXTURE (pattern) | A1+ | A7 |
| Windows | all | spikes + render on Win11 10.0.26340 | NATIVE_LOCAL_VERIFIED (spikes only) | all | A7 |
| macOS | all | no host available | **NOT_RUN** | all | A7 |
| $0 / cost | all | billing gate C2-14; cost register | FIXTURE + DOC_ONLY | all | A7 |
| Security | all | arg-array spawn, path/junction containment C2-30 (real junction) + C2-26, tool denylist C2-23 (allowlist in A1, F-13), tree kill C2-13 (detached grandchild) | FIXTURE_VERIFIED (Windows) | all | A7 |
| Licensing | all | COST_AND_LICENSE_REGISTER | DOC_ONLY | all | A7 |
