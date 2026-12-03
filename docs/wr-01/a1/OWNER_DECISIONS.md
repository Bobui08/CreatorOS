# WR-01.A1 — Owner decisions and restrictions

Recorded from the owner-issued A1 prompt (§2) and the owner's GO message of 2026-12-03. Explicit owner restrictions always win over the implementation defaults below. None of these grants permission for live effects.

## Owner restrictions (verbatim, from the GO message)
- "Không tự ý sử dụng API trả phí, gọi AI Agent bên ngoài khi chưa được duyệt, kết nối tài khoản social media hoặc đăng video thật." — no paid APIs, no external AI agent calls without approval, no social account connection, no real posting.
- "Sau khi hoàn thành, commit local và cung cấp A1_HANDOFF.md …" — local commits only.
- "Không tự động chuyển sang WR-01.A2." — stop at A1.

## Implementation defaults D-01..D-08 and how A1 applied them
| ID | Default | Applied in A1 |
|---|---|---|
| D-01 | Keep `E:\Downloads\wr-studio`; local commits allowed; no remote | Kept. Local commits on `main`. A remote pre-existed from an earlier explicit owner request; A1 does not push. |
| D-02 | better-sqlite3 behind a Db interface if a free prebuilt path exists, else node:sqlite with ADR | better-sqlite3 blocked (no prebuild; needs global VS build tools). `node:sqlite` adopted — ADR-A1-01. One driver only. |
| D-03 | Direct YouTube Data API adapter may be designed as an A5 exception | Contracts only (`PlatformVariant`, `PublishIntent`, `Receipt`); no SDK/account. |
| D-04 | Optional bounded Claude/agy canary with explicit consent | No consent given → S1/S2 NOT_RUN; Codex NOT_INSTALLED. |
| D-05 | Composio tier check deferred to A5 | Not touched. |
| D-06 | Exclude edge-tts from release audio | No audio production in A1. |
| D-07 | Reddit manual/import baseline only | Research package is a fixture stub (`fixtureResearch`), no scraping. |
| D-08 | Windows native acceptance; macOS only if host available | Windows native verified; macOS NOT_RUN; runbook in `CROSS_PLATFORM_CHECKPOINT.md`. |

## Pending owner decisions (not blocking A1)
1. Consent (or not) for the one-call S1 Claude / S2 agy canaries (exact commands in A1 prompt §5).
2. Whether to accept the same-OS-user limitation of the owner authority (see `ARCHITECTURE_AND_SCHEMA.md` threat model) for A2–A4, or require OS-level separation before A5.
3. Approval to start WR-01.A2 (research integration) — see `A2_IMPLEMENTATION_PLAN.md`.
