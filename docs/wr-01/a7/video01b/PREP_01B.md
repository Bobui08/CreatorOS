# Benchmark 01b: preparation and owner steps (A6, A7 order step 9)

- Date: 2026-12-08. Prepared by the agent at $0: no model call, no upload, nothing written to the owner data dir `.tmp/a7-data`.
- Title (owner decision 4): "This Animation Was Built With Code, Not an AI Video Generator". Format F, 35-45 s.
- Data: `.tmp/a7-data`, workspace `wr01`, channel `work-rewired`.
- Plan slot: the same as VIDEO_01:
  - plan `a7-plan` v2, slot `a7-01-w3-s01`;
  - authorization `auth-8mwfrxdynzcq`, APPROVED, expires 2027-01-13 (read-only check).
- New request: `a7-01-video01b`.
- VIDEO_01 (`a7-01-video01`), its master, stems and evidence are not touched. The new master becomes a new revision of the same content key.

## Files (all committed text; media stays local)

| File | sha256 | What |
|---|---|---|
| `docs/wr-01/a7/research/creative-profile-wr-v3.json` | `b3f933f7…aefea` | Rev 2 plus `captions.band` 1110-1305 px (the band the step 8 renders used). |
| `docs/wr-01/a7/video01b/request-video01b.json` | `e205a518…80b1dc` | PLANNER request; brief with 8 dated facts, 14 forbidden phrases, format F, 2 artefacts. |
| `docs/wr-01/a7/video01b/receipt-rc-01b-code.json` | `b1ab263f…bce2a2e` | CODE_ENGINE, CLEARED, OWNER_ATTESTATION, for `heroes.js`. |
| `docs/wr-01/a7/video01b/receipt-rc-01b-render.json` | `ba22d5f8…0b13534` | DEMO_CAPTURE, CLEARED, GENERATED_ORIGINAL, for the frame. |

Scene inputs:

| Artefact | File | sha256 |
|---|---|---|
| `a-code` (CODE_FILE) | `packages/production/assets/hero/heroes.js` | `275f48863c07679b19354aea027ce67d776221d3f27c7177901e9a235b9e417b` |
| `a-render` (RENDERED_ANIMATION) | `.tmp/a7-01b/capture/fcaea756….png` | `fcaea756cf59f1d7c2d25253d4f00eeca92be674759830c452f0621b31eb35fc` |

The frame:
- 1080x760 crop (y 340) at 2.5 s of the step 8 master `c717a066…`, a WR render of WR code;
- it shows the heading, the four lines, the ring and the bars;
- made by `scripts/a7-frame-capture.ts --crop 1080:760:0:340 --own-render`.

## Facts (every number comes from a local, dated source)

| Id | Fact | Source |
|---|---|---|
| f-code | four lines in `heroes.js` draw the opening animation; the lines shown are the lines that run | file hash plus the hero test |
| f-frames | 37 s, 1080x1920, 30 fps, 1,110 frames | step 8 run T1552, ffprobe |
| f-stages | voice and scene build 56.6 s, checks 2.2 s, render 154.0 s, technical QA 6.2 s | the same run's stage log |
| f-offline | no AI model runs during the render; the scene check bans randomness, the clock and network | LumReels scene lint, offline guard ENFORCED |
| f-repeat | rendered twice: 624 of 1,110 frames bit-identical, the rest within encoder noise (lowest PSNR 55.5 dB) | runs T1547 and T1552 |
| f-script | the script is drafted by Claude in one owner-approved call | this request |
| f-engine | LumReels 0.1.0 (MIT), HyperFrames 0.9.102 (Apache-2.0), FFmpeg | from VIDEO_01 |
| f-voice | Kokoro-82M (Apache-2.0), local | from VIDEO_01 |

There are no price facts (A6: less licence and pricing).

The forbidden list adds:
- "bit-identical every time";
- "no AI was used";
- "AI-free";
- any price;
- "renders in seconds".

## Dry run (scratch pilot copy, no call)

| Check | Result |
|---|---|
| Request | CREATED, not HELD (it shows real artefacts) |
| SCRIPT agent input | 23,159 characters (cap 24,000). The first draft was 23,728, so the fact wording was tightened. |
| Director pack | 15 files; core, format F, hook, evidence, capture, code_view, screen_capture, the heroes, stat, chart, receipt, matrix |
| `artefactText` | 30 verified lines of `heroes.js` |
| Profile in the input | format F only; caption band 1110-1305 |

The dry run also caught a schema limit before the owner did: `captions.note` may be at most 200 characters.

The owner's `agent-plan` gives the exact digest to approve. The dry-run digest differs because the dry run uses pilot mode and another content key.

## Adapter fix after the owner's first agent-plan (input on stdin)

The owner's first `agent-plan` (input 23,164 chars) showed two blockers for `claude-code-cli`:
- "input 23164 chars > 20000";
- "command line ~35309 chars > 30000".

The input travelled as the `-p` argument, so the Windows command line (32,767 chars) bounded it. Fix:
- the input now goes to the CLI on stdin; argv holds only the fixed options (`-p` with no prompt argument);
- the approval digest binds `stdinSha256` instead of the input inside argv, so an approval still covers one exact input;
- `maxInputChars` is 24,000, the same as the production SCRIPT cap; the command-line check stays;
- the receipt argv shows `<stdin: input sha256 …>`; the input no longer appears in process listings.

Checks: 736 tests, typecheck, lint; mutants M169-M171, M175, M263 and new M372-M374 all KILLED.

A $0 check ran the real `claude.exe` with no credentials (empty HOME), using the dry-run input:
- the 23,159-char input on stdin was accepted ("Not logged in");
- empty stdin was rejected ("Input must be provided either through stdin or as a prompt argument");
- the command line is now about 11,222 chars.

The first agent-plan digest (`3a14a85a…`) is void. The owner reruns `agent-plan` for the new digest.

## Owner steps

### Batch 1: local data only (no model call, no upload)

```
cd E:\Downloads\wr-studio
node apps/cli/src/main.ts production profile work-rewired --file docs/wr-01/a7/research/creative-profile-wr-v3.json --data .tmp/a7-data --ws wr01
node apps/cli/src/main.ts production input work-rewired packages/production/assets/hero/heroes.js --data .tmp/a7-data --ws wr01
node apps/cli/src/main.ts production input work-rewired .tmp/a7-01b/capture/fcaea756cf59f1d7c2d25253d4f00eeca92be674759830c452f0621b31eb35fc.png --data .tmp/a7-data --ws wr01
node apps/cli/src/main.ts production receipt add work-rewired --file docs/wr-01/a7/video01b/receipt-rc-01b-code.json --data .tmp/a7-data --ws wr01
node apps/cli/src/main.ts production receipt add work-rewired --file docs/wr-01/a7/video01b/receipt-rc-01b-render.json --data .tmp/a7-data --ws wr01
node apps/cli/src/main.ts production request work-rewired --file docs/wr-01/a7/video01b/request-video01b.json --data .tmp/a7-data --ws wr01
node apps/cli/src/main.ts production agent-plan work-rewired a7-01-video01b --agents claude --data .tmp/a7-data --ws wr01
```

Expected results:
- the two `input` lines print the two sha256 values above;
- `request` shows status CREATED with no held reasons;
- `agent-plan` prints the input digest and the per-provider approval digest.

### Batch 2: the one live call (only after the owner approves the exact digest from batch 1)

```
node apps/cli/src/main.ts production start work-rewired a7-01-video01b --run --agents claude --approve-claude <digest> --note "<owner wording>" --engine lumreels --lumreels E:\Downloads\lumreels --python E:\Downloads\lumreels\.venv-tts\Scripts\python.exe --expected-head 355da7331bab9d9f02ae70cec415de9a3de0766d --data .tmp/a7-data --ws wr01
```

What batch 2 does:
- one Claude Code CLI call (Team subscription, no API key, single-use for that digest);
- then the local render;
- no upload.

## Risks the owner should know before approving

- **One call only.** If the bundle fails a check (for example a `code_view` line that is not verbatim), the queue BLOCKS before any render. A second call needs a new approval.
- **Quality is not guaranteed by the checks.** Step 8 showed that every automated check can pass while frames are wrong. The agent reviews the contact sheet and frames, then an independent reviewer, then the owner plays it back. HUMAN_PLAYBACK is never set automatically.
- **No upload.** The release stays HUMAN_PLAYBACK_PENDING.
