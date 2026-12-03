# WR-01.A3 - Implementation plan (PLAN ONLY)

**No A3 code exists; nothing scheduled.** A3 (monthly calendar proposal) is not authorized (owner decision 5). This
file describes how A3 could consume the A2 handoff once the owner promotes A2 and authorizes A3. Nothing below has been
built, and no A2 code calls into anything A3.

## 1. Input contract: `A3_RESEARCH_EXPORT` (`wr.a3-research-export/1`)

Produced by the A2 EXPORT job (`_research/exports/<runId>/export.json`; CLI `wr research export <ch> --wait --out
<dir>`). Field list and digest rule: `DATA_AND_STATE_CONTRACTS.md` section 6.

A3 must, before using an export:
1. Parse with `A3ResearchExportSchema` (strict; unknown keys rejected). Reject any other `schemaVersion`.
2. Recompute `sha256Hex(canonicalJson(export minus digest))` and require equality with `digest`.
3. Require `workspaceId`/`channelId` = the target channel; reject cross-channel exports.
4. Require `profileRevision`/`profileDigest` to match the channel's current research profile, or show the owner that
   the profile changed since the export.
5. Record `researchRunId`, `asOf`, `digest` and `dataClass` on everything A3 derives. Never mix `FIXTURE` and `REAL`
   exports; refuse to build a REAL calendar from a FIXTURE export.
6. Treat `asOf` age as freshness: candidates whose `recheckAt` is before the planning date need a new A2 export.

## 2. Rules A3 must keep

- **HOLD is binding.** A candidate with `score.priority` `HOLD` or `NO_SCORE`, or any `holdReasons`, cannot fill a
  calendar slot until a newer A2 export no longer holds it. A3 shows the hold reasons; it never edits them away.
  `DEMO_REQUIRED_UNAVAILABLE` and `UNSUPPORTED_RESULT_CLAIM` in particular need the owner's demo first.
- **Scores are research priority, not forecasts.** A3 may order by `conservativeScore` (A2 ranking), must show
  `observedScore`, `coverage` and `confidence` next to it, and must not present any score as expected views/revenue.
- **Mix scenarios are not a calendar.** `mixScenarios[]` have `isCalendar: false` and `notACalendar: true`; A3 may use
  them as hints for cadence options, never as slots.
- **Owner approval through the existing A1 path only.** A3 output is a plan *proposal*: `svc.proposePlan` (body
  `wr.plan/1.0`, `PlanBodySchema`) followed by the existing owner approval (`wr plan approve <ch> <planId> <version>`,
  `POST .../plans/:planId/versions/:v/approve`, sealed `Authorization`). A3 adds no approval mechanism and no
  auto-approve. Non-owner proposals must not supersede or invalidate a currently approved plan (owner decision 4).
- **No publishing, no scheduler activation, no live providers** (A5 remains HOLD).
- Respect `unresolved[]`: show every entry to the owner next to the proposal.

## 3. Mapping candidate -> plan slot (proposal)

| Plan slot field (`PlanSlotSchema`) | Source |
|---|---|
| `topic` (<= 200) | `candidate.body.title` (<= 120) |
| `pillar` | `candidate.body.pillar` (A2 checks it is a profile pillar; A3 must also check it is a brand pillar) |
| `format` | `candidate.body.format` (`short`\|`long`, same enum) |
| `claimType` | new mapping needed: A2 has no `claimType`; derive from owner choice (`educational`/`experiment`/`comparison`/`news`) |
| `monetization` | `ads`->`ads`, `affiliate`->`affiliate`, `none`->`none`, `digital-product`->`own-product` (enum names differ) |
| `evidenceRefs` (<= 20 x 300 chars) | `exportDigest:candidateId@revision` plus evidence ids of essential claims |
| `localDate`, `localTime`, `platforms` | owner capacity input + A3 proposal; never from the export |

## 4. Proposed storage and jobs (not built)

New additive migration (v4), channel-scoped with `CH_FK`, append-only where noted:
- `a3_export_imports` (append-only): `id`, `export_digest`, `research_run_id`, `as_of`, `data_class`,
  `profile_revision`, `validated_at`, `status` (`VALID`\|`REJECTED`), `reason`; unique (ws, ch, `export_digest`).
- `a3_calendar_proposals` (append-only revisions): `proposal_id`, `revision`, `export_digest` (FK to
  `a3_export_imports`), `capacity_json` (owner-entered minutes/week, demo availability), `body_json`, `digest`,
  `plan_id`/`plan_version` once proposed through A1.
- `a3_proposal_decisions` (append-only): owner tags per slot (accept/reject/hold), not approvals.

Jobs: either a new kind in the research queue (`A3_PROPOSE`, deterministic, no network, fenced adopt + effect key
`a3:<proposalId>@<revision>`) or the A1 queue; reuse the A2 queue pattern (lease, fence, attempt budget, idempotent
`idem_key`). The proposal step is deterministic code; any AI text is a proposal validated against the export.

## 5. Proposed test IDs

| ID | What it proves |
|---|---|
| A3-T01 | export schema/digest validation: tampered field, wrong version, wrong channel, FIXTURE->REAL refused |
| A3-T02 | HOLD/NO_SCORE candidates never appear in proposed slots; hold reasons shown |
| A3-T03 | mix scenarios never become slots; proposal carries `notACalendar` provenance until owner approval |
| A3-T04 | proposal goes through `proposePlan`; only the owner can approve; existing approved plan untouched (R-04/M47 style) |
| A3-T05 | monetization/claimType mapping, pillar/brand checks, DST/timezone slot validation reuse A1 rules |
| A3-T06 | determinism: same export + capacity input -> same proposal digest |
| A3-T07 | MCP can read/propose only; cannot approve or import exports from arbitrary paths |
| A3-T08 | migration v4 from an A2 (v3) DB keeps all research rows and A1 plans/approvals |

## 6. Risks

- Real evidence is thin: the REAL export has 27 candidates, 0 video snapshots, no Trends import, every candidate
  `competitorEvidence = null` (coverage <= 0.8) and 25 of 27 on HOLD; a calendar from it would mostly be empty or
  low-confidence.
- `measurementPlan` and `mixScenarios` are fixed strings in A2 (`research-service.ts:607-617`) and mention US/25-44
  regardless of profile; A3 must not treat them as channel-specific analysis.
- Export `dataClass` is never `MIXED` in A2; A3 cannot rely on that value to detect mixed inputs.
- SCORE/EXPORT as-of replay is not bitemporal for evidence (back-dated imports change earlier cutoffs); A3 should pin
  the export digest, not re-derive from the live DB.
- Owner capacity (minutes per video) is unknown (`resourceEstimate.minutes = null` for all real candidates).

## 7. Open owner inputs (block a meaningful A3)

| Input | Status at A2 handoff |
|---|---|
| Demo availability per candidate (`requiredDemo.available`) | `UNKNOWN` for all 27 real candidates; the 21 that need a demo are held `DEMO_REQUIRED_UNAVAILABLE` |
| Competitor video capture (`wr.youtube-videos/1`) | not captured; template + `dossier/raw/owner-capture-instructions.md` |
| Google Trends CSVs (`wr.trends-csv/1`, groups A-F in the capture guide) | not exported |
| Canary approval (owner decision 1: Claude S1 / agy S2) | not given; both BLOCKED_AWAITING_OWNER_APPROVAL |
| Owner production capacity and cadence preference | not provided |
| A2 promotion and explicit A3 authorization | not given |
