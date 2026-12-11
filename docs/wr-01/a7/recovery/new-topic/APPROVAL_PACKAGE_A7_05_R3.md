# A7-05 r3: consolidated owner approval package (2026-12-11)

Request: `a7-05-free-voice-r3`, slot a7-05 "Read This Before You Monetize a Free AI Voice" (Plan V2, unchanged).
Request digest `443e3f398da33c7536f74d0004eb51e47652cad1fe41bc34533e237158a6cca2`. It is registered in the sim (`--data .tmp/a7-data-sim --ws wr01`); the owner DB is untouched.

**Void.** All earlier digests: `5a679f77…`, `da280e56…` (spent: weekly limit), `f76e1d23…`.

**Basis:**
- RCV-01..05 fixed (`../RCV_FIXES.md`).
- 16/16 mutants killed (`../MUTANTS_RCV.json`).
- Final regression (`../REGRESSION_RCV.log`): tsc root and dashboard OK, lint OK, Vitest 868/868, Playwright 42/42.

## 0. Before anything: check the CLI account (free, no model call)
WR calls models through the account that the `claude` CLI is logged in to. That account hit its weekly limit on 2026-12-11; the limit resets at 09:00 on 2026-12-12 (Asia/Bangkok).
- Run `claude auth status` and confirm it is the account you intend to use.
- Run nothing below before the reset.

## 1. Evidence and rights attestation (owner runs; free)
The license verification is in `LICENSE_VERIFICATION_A7_05.md`.

| Receipt | Covers | sha256 |
|---|---|---|
| `rc-a705-terms-1c-m` | ElevenLabs Terms 1(c)(i)–(ii), mobile excerpt of the live page 2026-12-11 | `a448c1783efc7af9bce1d8accb9f4a1a584ffa223204a86c1e8c8843c5a337bf` |
| `rc-a705-kokoro-live` | Kokoro-82M model card intro (Apache-licensed weights), live page 2026-12-11 | `d65a159d7b1e6e814f65709c3a19f5e03efe5b8cdbae740be9e6b002409d08ad` |

Commands:
```
node apps/cli/src/main.ts --data .tmp/a7-data-sim --ws wr01 production receipt add work-rewired --file docs/wr-01/a7/recovery/new-topic/receipt-rc-a705-terms-1c-m.json
node apps/cli/src/main.ts --data .tmp/a7-data-sim --ws wr01 production receipt add work-rewired --file docs/wr-01/a7/recovery/new-topic/receipt-rc-a705-kokoro-live.json
```

## 2. SCRIPT: one Claude Opus call
| | |
|---|---|
| Model / effort | claude-opus-5-5 / high |
| Limits | 600 s, 32,000 output tokens |
| Input | 23,620 chars (cap 24,000), sha256 `f918bc4c…`, prompt `production-script-prompt/5` |
| Auth | claude.ai subscription (team). No API key, Extra usage off, EXTRA_COST = $0 |
| **Digest** | `c8742cb203ea2e89d8e212c753d0de32048f2fd7956cc4a34053f0b5d63fdc89` |

Exact approval wording: `Duyệt SCRIPT a7-05 r3 digest c8742cb203ea2e89d8e212c753d0de32048f2fd7956cc4a34053f0b5d63fdc89`

## 3. Professional Authoring: one Claude Opus session
| | |
|---|---|
| Model / effort | claude-opus-5-5 / max |
| Limits | 90 min, 160 turns. CLI budget flag $40 is a ceiling only; it is not billed on the subscription |
| MCP code closure | 23 files, 0 unresolved, sha256 `9163f478e1de5bca54c9046665149fe3dc7c6c063fa81edc8b5efbf2bddde609` |
| Request key | wr01 / work-rewired / a7-05-free-voice-r3 / `443e3f39…cca2` |
| **Digest** | `682245d8209bcf2a97974c338d39f2afd18df8602a5a9707a599628cdd4aa625` |

Exact approval wording: `Duyệt AUTHORING a7-05 r3 digest 682245d8209bcf2a97974c338d39f2afd18df8602a5a9707a599628cdd4aa625`

The authoring session runs only after SCRIPT is accepted; it writes the page on the measured narration timeline. It shares the 5-hour quota with any open Claude session, so start it when the quota is fresh and nothing else is running.

## Rules that still hold
- One approval is one call. A failed dispatch, including TRANSIENT or QUOTA, spends it; there is no automatic retry and no switch to another provider.
- The request itself allows at most 3 LIVE sessions (`budget.maxModelCalls = 3`): SCRIPT, one authoring session, and one spare that still needs its own approval.
- After the render: MP4, SHA-256, contact sheet, visual evidence, audio stems and truthful QA. AUDIO_PERCEPTUAL_QA stays NOT_RUN and HUMAN_PLAYBACK is never set automatically. No upload, no push.
- Creative direction for this video is in the brief: audience problem first, a short WR-marked proof of the clause (no wall of terms), the local voice heard in the video itself, then a practical takeaway. The style is flexible; it need not be carbon/lime cards.
