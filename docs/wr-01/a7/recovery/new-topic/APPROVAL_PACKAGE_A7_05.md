# Approval package: new topic a7-05 "Read This Before You Monetize a Free AI Voice" (request r2)

- **Prepared:** 2026-12-11 with DRY RUNs only; no model was called.
- **Data:** sim only (`--data .tmp/a7-data-sim --ws wr01`); the legacy owner DB v3 is untouched.
- **Earlier digests:** every digest from earlier drafts (r1, `eea7f44b…`, `e4693401…`, `b8a2dff9…`, `87291a35…`) is void.

## Inputs now cleared (owner attestation, 2026-12-11)
| Artefact | File sha256 | Receipt | Status |
|---|---|---|---|
| a-terms-i: ElevenLabs Terms 1(c), captured from the live page 2026-12-11T15:22Z | 81d6142c…af58 | rc-a705-terms-1c | CLEARED (owner, 15:26:19Z) |
| a-kokoro-card: Kokoro-82M card, License apache-2.0 | 9fbd5a5e…d0ff | rc-a705-kokoro-card | CLEARED (owner, 15:25:42Z) |

## The two calls (each single-use, each for its exact digest)
| # | Call | Settings | Approval digest |
|---|---|---|---|
| 1 | SCRIPT | claude-code-cli, claude-opus-5-5, effort high. Input 23,257 / 24,000 chars, sha `a0cca9e21e77ff38aaa963e4625c2e1e26fc9f1e4b3ef905fc4310090778d223` | `5a679f77220e43ba5eb2b3ffc7437056a5f9f36538c94ac59e14b7c8df3dd731` |
| 2 | Professional authoring session | claude-opus-5-5, effort max, 90 min, 160 turns, budget cap 40 USD list price. MCP closure 24 files `40bf7deddea6241a7c9267e7ba80f18be2cb3ddd3c601cc9047d14bffb4b1cd5`; request digest `78b11baa55eab1741bd36acf8eb5b6babf56a9a6168f7a35aba5f8579850f0cc` | `f76e1d23bbcf0a3c617ed901e4f08142144ba5e149075b3df268b760f5f9157f` |

**Why these settings.** They are the ones proven in VIDEO08:
- V1's 60 min / 120 turns session timed out.
- V2's 90 min / 160 turns session finished in 56.5 min.
- SCRIPT on Opus high finished in about 2 min.

## How it runs
- Both calls use the claude.ai Team subscription login, through `clean-env.sh`, which strips ANTHROPIC_BASE_URL and API keys. There is no API billing and no Extra usage (it is disabled on the account). EXTRA_COST = $0.
- **Quota is shared** with every Claude session of the account:
  - Run #2 at the start of a fresh 5-hour window, with this and every other Claude session idle.
  - At preparation time the 5-hour window was 59% used and reset at about 01:20 local time (UTC+7) on 2026-12-12.
  - #1 is short and can run any time.
- **On failure:**
  - A 429/quota stop is reported as `AUTHORING_QUOTA`. If the agent had already written a scene, that scene is re-checked and used.
  - There is no automatic retry and no other provider.
  - A spent approval is never reused.
- **After the run:** render, TECH_QA, CONTENT_QA, the proof probe (overlay, text and pictures) and the visual-diversity guidelines all run locally. HUMAN_PLAYBACK stays PENDING_OWNER.

## Exact approval wording (copy it; any other digest is refused)
- SCRIPT: `Duyệt SCRIPT a7-05 r2 digest 5a679f77220e43ba5eb2b3ffc7437056a5f9f36538c94ac59e14b7c8df3dd731`
- Authoring: `Duyệt AUTHORING a7-05 r2 digest f76e1d23bbcf0a3c617ed901e4f08142144ba5e149075b3df268b760f5f9157f`

Any change to the request, the receipts or a pinned module voids these digests, and a new package is issued.

## Note before running SCRIPT (2026-12-11)
- **What was found.** The owner approved `5a679f77…d731`. Before running it, WR found that this digest uses the default SCRIPT limits: 180 s, and the CLI's own output-token cap. VIDEO08 ran Opus SCRIPT with 600 s / 32,000 tokens, and it took 106–123 s.
- **Alternative.** The same call with `--claude-timeout-sec 600 --claude-max-output-tokens 32000` has digest `da280e5681908eca5b81bc7d76d6e02797e3eec3ca29674558a53cfc277da74c`, wording `Duyệt SCRIPT a7-05 r2 digest da280e5681908eca5b81bc7d76d6e02797e3eec3ca29674558a53cfc277da74c`.
- **Status.** Nothing has run. Either digest is valid; only the one the owner confirms will run.

## SCRIPT attempt 1 (2026-12-11T15:34:51Z): TRANSIENT, approval spent
- **What happened.** The owner approved `da280e56…a74c` and it was run through `clean-env.sh`. The Claude CLI exited with code 1 after 3.7 s. The envelope had `is_error`, subtype "success", no output and no tokens; list price 0. Receipt: `.tmp/a7-data-sim/artifacts/_agent-receipts/2026-12-11T15-34-55-636Z-24428.json`. The stage is WAITING_AGENT. Per the rules there was no retry and no other provider.
- **Not quota.** The 5-hour window was at 62% and the weekly window at 13%.
- **Defect found and fixed.** The SCRIPT adapter built the reason from `subtype` and `errors` only. It dropped `result` and `api_error_status`, where the CLI puts the real cause, so the reason read "success". It now keeps both (redacted, at most 200 characters) and maps HTTP 429/529 and "hit your … limit" to QUOTA. A test was added in `agent-claude-cli.test.ts`.
- **Digest.** The adapter is not part of the SCRIPT digest, which is still `da280e56…a74c`. A new run needs a NEW owner approval of that digest; the spent one is never reused.
- **Diagnosis.** The cause needs one tiny CLI check run by the owner in their own PowerShell (see the owner message).
- **Cause found (owner CLI check, 2026-12-11 22:39 local).** The owner ran `claude -p` in their own PowerShell. It returned `api_error_status` 429, `api_error` `usage_limit_reached`, and "You've hit your weekly limit · resets 9am (Asia/Bangkok)".
  - The desktop session's account was only at 13% weekly. The `claude` CLI that WR runs is therefore still logged in to the other account, the one that hit its weekly limit.
  - **Every live WR call (SCRIPT and authoring) draws from the CLI's account, not from the desktop session's account.** The "run after the 5-hour reset at about 01:20" advice above was based on the wrong account. Corrected options:
    - (A) wait for that account's weekly reset, 9:00 on 2026-12-12 (UTC+7);
    - (B) owner logs the CLI in to the other account (`claude` → `/logout` → `/login`), which then shares quota with the desktop session.
  - Either way, a new owner approval of `da280e56…a74c` is needed.
