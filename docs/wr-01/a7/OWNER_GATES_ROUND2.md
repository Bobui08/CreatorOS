# WR-01.A7: owner round 2, VIDEO_01 through the normal production queue

Done in round 1 (2026-12-08):
- A1 settings restored.
- Plan v2 APPROVED (`auth-8mwfrxdynzcq`).
- Profile rev 2 set.
- agy canary USABLE_OUTPUT.
- S15 deployed.

Each step below runs only when the owner runs it. Run them in a normal PowerShell window (not admin), from `E:\Downloads\wr-studio`.

## V1. Rights receipts (owner attestation, 5 files, the same values as A6)

`docs/wr-01/a7/video01/receipt-*.json` holds:
- Kokoro voice (Apache-2.0);
- LumReels music and SFX (MIT, generated);
- OFL fonts;
- the engine (MIT + Apache-2.0 + GSAP no-charge; the owner's GSAP licence read is still pending, as in A6).

```powershell
Get-ChildItem docs\wr-01\a7\video01\receipt-*.json | ForEach-Object { node apps/cli/src/main.ts production receipt add work-rewired --file $_.FullName --data .tmp/a7-data --ws wr01 }
```

## V2. The production request for slot a7-01 (PLANNER mode, plan v2)

`docs/wr-01/a7/video01/request-video01.json` contains the brief:
- topic, title and hook from the plan;
- 3 dated facts: After Effects US$22.99/mo annual-billed-monthly (2026-12-07), LumReels 0.1.0 MIT + HyperFrames, Kokoro Apache-2.0;
- a forbidden list.

The agent may cite only these facts. The quality setting is `looks`.

```powershell
node apps/cli/src/main.ts production request work-rewired --file docs/wr-01/a7/video01/request-video01.json --data .tmp/a7-data --ws wr01
```

Expected: `"status": "CREATED"`, `heldReasons: []`. A dry run on a copy of the data passed.

## V3. Dry run: what the agent gets and the approval digest (no call)

```powershell
node apps/cli/src/main.ts production agent-plan work-rewired a7-01-video01 --agents claude --data .tmp/a7-data --ws wr01
```

Expected:
- `approvalDigest` `c6b965368accd80e0a651e44acdff4482925defcf48caf2c4208dc21276366bc`;
- `auth.subscriptionType` `team`;
- `gateProblemsWithoutApproval` = only `no owner approval for this exact command`.

If anything else is listed, stop and send it.

## V4. Run: 1 Claude call (Team quota) + local render

This is the owner's approval of that exact digest. One live call, no repair, no API key. The rest of the pipeline is local:
- V2 scene compile;
- Kokoro voice;
- LumReels render;
- tech QA.

Nothing is uploaded.

```powershell
node apps/cli/src/main.ts production start work-rewired a7-01-video01 --run --agents claude --approve-claude c6b965368accd80e0a651e44acdff4482925defcf48caf2c4208dc21276366bc --note "owner duyet VIDEO_01: 1 Claude call (Team) + local render" --engine lumreels --lumreels E:\Downloads\lumreels --python E:\Downloads\lumreels\.venv-tts\Scripts\python.exe --expected-head 355da7331bab9d9f02ae70cec415de9a3de0766d --data .tmp/a7-data --ws wr01
```

If SCRIPT stops at WAITING_AGENT or BLOCKED, send the output. The agent explains why and gives the exact `retry` command. Approvals are single-use.

## V4 result (2026-12-08)

The Claude call succeeded: 1 call, Team quota, 34 s, ledger `claude-code-cli OK attempt 1`.

VALIDATE then BLOCKED with `SCENE_VALIDATION_FAILED: wr:voice`:
- The bundle's `voice.speaker` was the free text `Kokoro-82M am_michael (local, synthetic)`.
- The prompt example said `narrator`.

Fix:
- The compiler now normalizes to the one Kokoro id in that text (`am_michael`) and records `voiceSpeaker {given, used}` in `scene_lineage.json`.
- The prompt (version 3) asks for a bare id.

The SCRIPT stage digest has no prompt version in it, so the accepted bundle is reused and there is no new Claude call. A dry run on a copy of the data confirmed: SCRIPT SKIPPED, STORYBOARD/ASSETS/VALIDATE SUCCEEDED.

## V5. Re-run from STORYBOARD (no Claude call, local render only)

```powershell
node apps/cli/src/main.ts production cancel work-rewired a7-01-video01 --data .tmp/a7-data --ws wr01
```

```powershell
node apps/cli/src/main.ts production redo work-rewired a7-01-video01 STORYBOARD --data .tmp/a7-data --ws wr01
```

```powershell
node apps/cli/src/main.ts production start work-rewired a7-01-video01 --run --engine lumreels --lumreels E:\Downloads\lumreels --python E:\Downloads\lumreels\.venv-tts\Scripts\python.exe --expected-head 355da7331bab9d9f02ae70cec415de9a3de0766d --data .tmp/a7-data --ws wr01
```

Expected:
- PREPARE and SCRIPT `SKIPPED: accepted receipt ...`.
- Then STORYBOARD → REVIEW_READY.
- No `--agents`, so no model call is possible.

Known after V5: `rightsPending: DEMO_RECEIPT_REQUIRED`.
- The bundle sets `claimsDemonstration: true`: its hook shows the scene code beside the chart.
- Release (not render, not playback) needs a CLEARED `DEMO_CAPTURE` receipt in the request.
- The request has no amend path. Adding one means a new request, which means a new SCRIPT, which means one more Claude call with its own approval.
- Decide this after playback.

## After V4/V5

- **Tech QA** is automatic: LUFS, true peak, format, offline guard.
- **Human playback** is the owner's. It is never auto-PASS:

```powershell
node apps/cli/src/main.ts production review work-rewired a7-01-video01 <masterArtifactId> PASS --notes "..." --data .tmp/a7-data --ws wr01
```

- Only after an accepted master comes the publisher round:
  1. `scope-init` + `yt-connect wr01 work-rewired`;
  2. `export-authorization`;
  3. `import-plan`;
  4. `slot-release`;
  5. `slot-bind`;
  6. one private `slot-upload`.

  The agent prepares each command at that time.

## Open decision: agy paid-credit protection

agy rewrites `settings.json` at every start. It drops `useG1Credits`, which it does not recognize. So that setting never limited paid credits. While this is open, the queue gate refuses every agy call, because the setting is missing again.

To use agy as a fallback, the owner must first confirm at account level that no paid AI credits or overage can be charged. Until then, VIDEO_01 uses Claude only.
