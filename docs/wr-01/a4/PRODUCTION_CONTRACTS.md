# A4 production contracts (frozen before implementation; changes need a note here)

Reuse: A1 `runs`/`jobs` (lease, fence, attempts, cancel, retry), `artifacts` (content_id + version + sha256 + label),
`audit_events`, heavy-suite lock, A3 authorization/freshness gates. New: migration **v5** with three append-mostly tables.
No new queue, database, renderer or agent router.

## Identities (CR-A3-06)
| Identity | Key | Meaning |
|---|---|---|
| Content identity | `contentKey = ch + candidateId` (planner) or `pilot:<topicSlug>` (isolated pilot) | one idea/angle; "published once" (A3 guard) stays keyed here and is NOT weakened |
| Distinct angle | `contentKey + '#' + angleId` | a later legitimate different angle on the same candidate needs a new owner-approved plan slot naming the angle; never automatic |
| Master asset revision | `masterAssetKey@rN` (artifact `content_id`, `version`) | each successful render of the content; production retries create new revisions, never block |
| Destination delivery | `(masterAssetKey@rN, platform, accountId)` | A5 only. A4 creates **no** publish intents; A5 must reconcile per platform/account and never re-upload a successful destination |

## Production request `wr.production-request/1`
`{ requestId, channelId, mode: 'PLANNER' | 'ISOLATED_PILOT', planRef?: {planId, version, slotId, authorizationId},
pilotAuth?: {grantedBy:'DEV_TASK_A4', scope:'production-only, no publish', note}, contentKey, candidateRef?, claimIds[],
language:'en-US', format:{aspect:'9:16', width:1080, height:1920, fps:30, targetSec:[30,60]}, brandStyle,
receipts: {demo?: receiptId, rights: receiptId[]}, budget: {maxModelCalls:0 (A4 default), maxRenderMin, maxDiskMB},
enginePin: {name:'lumreels', head, version} }` — strict Zod, digest = sha256(canonical JSON).
- PLANNER mode: at entry and before RENDER the A3 gates are re-checked (valid owner authorization, snapshot, profile,
  recheckAt, scope digest). Failure → HELD with reasons; nothing is approved or un-held automatically.
- ISOLATED_PILOT mode: separate pilot workspace/channel only; cannot reference a plan; can never create publish intents.

## Stages (existing job kinds extended; one job per stage, DAG via job_deps)
`PREPARE → SCRIPT → STORYBOARD → ASSETS → VALIDATE → RENDER → TECH_QA → CONTENT_QA → REVIEW_READY`
Job states reuse A1: QUEUED/RUNNING/SUCCEEDED/RETRYABLE/FAILED_FINAL/CANCELLED/BLOCKED (+ HELD reason). REVIEW_READY is
**not** publish approval.

`production_stage_receipts` (v5): `(ws, ch, requestId, stage, attemptFence, inputDigest, outputDigest, artifactIds[],
engineVersion, startedAt, endedAt, accepted 0/1)`; UNIQUE accepted per (request, stage); promotion is atomic in one tx
and only when the job fence still matches (stale worker cannot overwrite). Each attempt writes to
`<media>/<ws>/<ch>/_production/<requestId>/<stage>/attempt-<fence>-<runId>/`, promoted by recording the receipt (files are content-addressed, never
moved over an accepted artifact). On restart, a stage whose accepted receipt inputDigest matches is **skipped**; a changed
upstream digest invalidates only downstream stages of that request.

Media route (review M1): `GET /api/channels/:ch/production/artifacts/:artifactId/media` serves **only** the artifact an
ACCEPTED `RENDER` receipt of that channel names as its master (kind `render`, `.mp4`). The file is read once and the
SHA-256 is computed over exactly the bytes sent (`X-Content-SHA256`); any other artifact is 403, a changed file is 400.

## Rights and demo receipts (CR-A3-04) `production_asset_receipts` (v5)
`(ws, ch, receiptId, kind: VOICE|MUSIC|SFX|FONT|IMAGE|FOOTAGE|DEMO_CAPTURE|CODE_ENGINE, source, license, licenseUrl,
attribution, restrictions, fileSha256, verifiedBy: 'FILE_LICENSE'|'OWNER_ATTESTATION'|'GENERATED_ORIGINAL', status:
CLEARED|UNKNOWN|RESTRICTED, createdAt)` — append-only. RELEASE_READY requires every used asset CLEARED and the demo
receipt when the script claims a demonstration. Request booleans (`demoAvailable`, `rightsCleared`) are no longer evidence
for A4 release status; they stay as A3 planning inputs only.

## Creative bundle `wr.creative-bundle/1` (one per short; DEV_AGENT_AUTHORED in A4)
title, hook (0-3 s), audience hypothesis, claims[{id, text, sourceIds[], kind: ESSENTIAL|SUPPORTING}], voice script with
beat timing, beats[{id, startSec, endSec, purpose, visual, motion, transition, narration, caption, assets[], sfx[]}],
music cue, safe zones, CTA, disclosures. Caps: 24k chars in / 24k out. Validation rejects unknown asset ids, essential
claims without a source, beat gaps/overlaps, total duration outside 30-60 s.

## Agent adapters (S3)
Interface `{ id, capability(), health(), invoke(input, caps) → receipt }`; LIVE disabled by default; FIXTURE + DEV_AUTHORED
only in A4. Shared per-digest ledger reused from A3 (`planner_strategy_calls` semantics, CR-A3-02): 1 call + 1 repair per
input digest across providers, sticky refusal, QUOTA/TRANSIENT failover only, all unavailable → WAITING_AGENT.

## Engine adapter (S1)
`doctor() / prepare(job) / validate(dir) / render(dir, out, {timeoutMs, signal}) / inspect(mp4) / cancel()`. execFile
with argument arrays, controlled cwd and a minimal env allowlist (PATH, SYSTEMROOT, TEMP, LUMREELS_PYTHON…); owned
process tree killed on cancel/timeout; outputs only inside the request media dir (path containment, no symlink/junction).
