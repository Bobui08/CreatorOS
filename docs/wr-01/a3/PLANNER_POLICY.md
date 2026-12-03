# A3 planner policy (`planner/1`)

Code: `packages/planner/src/monthly.ts` (pure, deterministic, no I/O), service wiring in
`packages/service/src/planner-service.ts`. Request contract: `PlannerRequestSchema` and `PlannerCapacitySchema`
(`packages/contracts/src/planner.ts`). Output is a `wr.plan/1.1` body (`PlanBodySchema` with `a3`), proposed through the
existing A1 `proposePlan`.

## Inputs

- A pinned research snapshot (see `ADR_RESEARCH_SNAPSHOT.md`).
- The channel's IANA timezone (from the channel record, not hardcoded).
- The request:
  - `startDate` (channel-local; never before today), `days` (1-31, default 30), `publishTime` (a configurable
    hypothesis, not a proven best time);
  - `platforms` (destinations), `formats`;
  - `capacity`;
  - `strategy` (`OFF` by default, or `FIXTURE`), `experimentVariable`.
- Capacity:
  - owner minutes per week and minutes per item per format (`MEASURED`, `ESTIMATED` or `UNKNOWN`);
  - `maxPostsPerWeek`, `maxPerDay`, `maxConcurrentRender`, `renderMinutesPerDay`;
  - `safetyMargin` (0-0.9), `bufferDays` (3-7);
  - per-candidate `demoAvailable`, `rightsCleared` (true, false or null).

A0 LumReels timings are a historical draft-only reference, not production throughput, and are not used as MEASURED.

## Eligibility (each candidate gets exactly one outcome; reasons are kept in `a3.rejected`)

1. A format that was not requested gives `FORMAT_NOT_REQUESTED`.
2. A `score.priority` other than `HIGH_PRIORITY` or `RESEARCH_MORE` (HOLD, LOW_PRIORITY, NO_SCORE) is rejected with the
   A2 hold reasons. **HOLD is binding whatever the score.**
3. A candidate already scheduled by another live (PROPOSED, not rejected) plan of this channel in an overlapping window,
   or one that already has a live publish run in this channel (any plan, any date), gives `ALREADY_PLANNED`.
4. The same normalized title as an earlier eligible candidate gives `DUPLICATE_TOPIC`.

Order: `HIGH_PRIORITY` before `RESEARCH_MORE`, then conservative score (A2 ranking). Optional advice may only
**reorder** eligible candidates. Unknown ids are reported as `ADVICE_IGNORED` and are never added.

## Capacity arithmetic (recorded in `a3.capacityMath`)

```
budget/week   = ownerMinutesPerWeek x (1 - safetyMargin)
capacity/week = floor(budget / max(minutes per requested format))   (conservative: most expensive format, no averaging)
posts/week    = min(capacity/week, maxPostsPerWeek, advice.postsPerWeek if any)   (advice can only lower it)
target        = floor(posts/week x days / 7)
content slots = min(eligible, target, days - bufferDays)  (<= maxPerDay per day; 1 in planner/1)
```

When any input is UNKNOWN, a placeholder of at most 2 per week is used for layout only, and every slot stays DRAFT
(`CAPACITY_UNKNOWN`).

## Calendar shape

- The first `bufferDays` days are `BUFFER` (production lead time). No post is ever placed in the buffer.
- Content slots are spread evenly over the rest of the horizon. The day before each slot is `PRODUCTION`. The other days
  are `REST` (zero-post days are normal). With no eligible candidate, every day is `RESEARCH`, and no topic is invented.
- Each content slot is one master asset (`masterAssetKey`) and one render. Its destinations are the requested platforms
  (long format goes to YouTube only). The summary counts `renders` and `destinations` separately.
- Time: a DST gap moves the slot one hour later and records `DST_GAP` in `rejected`. A gap at 23:xx is never wrapped to
  00:xx of the same date; that slot stays DRAFT (`DST_GAP_UNRESOLVED`). An ambiguous fall-back time records
  `offsetPolicy: 'earlier'`. Month and year rollover are handled by date arithmetic in the channel timezone.
- Slot id `s-YYYYMMDD-1` names the date. The unit that is **published once** is the candidate (one master asset):
  - Production-only runs (render first) may repeat and never block.
  - Once a candidate has a live publish run in this channel, every further run of it, in any plan, revision or date, is
    refused (`SLOT_ALREADY_RUN`). The exception is when every earlier publish run was cancelled or failed for good.
- A planner slot runs only from a plan version that has a currently valid owner approval. This also applies to
  production-only simulations requested by an agent.
  - The MCP process holds no owner authority, so `production.request_simulation` returns `APPROVAL_REQUIRED` for planner
    plans. This is least privilege by design.
  - An in-process agent may run production-only simulations of an approved version.

## Readiness

A slot is **READY** only when all of the following hold. Otherwise it is DRAFT, with every reason listed:

- capacity is known;
- priority is `HIGH_PRIORITY` with no hold;
- the required demo is available (`YES`, owner override per candidate);
- `rightsCleared === true`;
- the candidate's `recheckAt` has not passed (`RECHECK_DUE`).

A plan is **READY** only when all of the following hold:

- capacity is known;
- it has at least one slot, and every slot is READY;
- the data class is not MIXED;
- the research profile revision still equals the snapshot's (`PROFILE_CHANGED`).

Readiness is computed at proposal **and re-checked** at approval and on every authorization check (`startRun`, publish
gate, plan status). If the profile revision changed, or a scheduled candidate's `recheckAt` passed (channel-local date),
approval is refused and existing approvals report `PROFILE_CHANGED` / `RECHECK_DUE`, so no work starts.

`unresolved[]` from the export is always shown. On a READY plan it is listed as non-blocking research gaps.

Only READY plans can be approved (`PLAN_NOT_READY` otherwise). A DRAFT slot can never start a run (`SLOT_NOT_READY`).
A FIXTURE plan is labelled "FIXTURE plan — simulation only". A non-READY plan is labelled "EXPLORATORY DRAFT — not a
production calendar".

## Approval lifecycle (A1 mechanism reused, nothing parallel)

- **Pin a snapshot:** owner only (enforced in the service, not only by the MCP tool list).
- **Propose:** owner, agent or MCP. A new immutable version. A1 R-04 still applies: a non-owner cannot supersede a plan
  that has a live owner approval.
- **Approve and revoke:** owner only, through the existing routes (HMAC-sealed authorization bound to version and digest,
  with expiry). The approval covers everything in the plan digest: snapshot pin, window, destinations, formats, topics,
  claims, disclosures, capacity and experiment.
- **Reject:** owner only, append-only `plan_rejections`. It is refused while that version has an approval (revoke
  instead). A rejected version can never be approved. Its candidates become free for other plans.
- **Material change:** any change gives a new version (new digest), and the old approval reports
  `PLAN_SUPERSEDED_REAPPROVAL_REQUIRED`. New trends or analytics only produce a new draft version, never an in-place
  edit.
- **Diff:** `planner.diff` lists added, removed and changed slots (with field names), scope fields and whether the
  snapshot changed.

## Optional strategy advice (bounded; AI OFF by default)

- **Reuse decision:** the A1 agent router (queue fences, spawned CLIs, artifacts) is too heavy for one advisory call. A3
  uses a minimal `StrategyProvider` interface. It reuses the A1 policy constants and concepts: `LIMITS.repairsPerProvider`,
  sticky policy refusal, and LIVE disabled. There is no new SDK or dependency.
- **Providers:** only FIXTURE providers run in A3. A LIVE provider is recorded as `BLOCKED` and **never invoked**,
  because there is no verified billing or consent.
- **Input:** at most 20 eligible candidates (ids, title, pillar, format, priority, scores, coverage, holds, demo flag),
  plus capacity and window. Capped at 24,000 characters by deterministic trimming. No raw evidence, URLs, logs or
  secrets.
- **Output:** at most 12,000 characters, strict `StrategyAdviceSchema`. It can only reorder candidates, lower
  posts per week within capacity, and pick the experiment variable.
- **Cache key:** sha256 of {workspace, channel, input digest, profile revision, planner version, provider, prompt
  version, schema}. No cross-channel reuse. A cache hit means zero calls.
- **Budget per input digest, across all providers:** 1 call + 1 repair, persisted in `planner_strategy_calls`, so it
  survives restarts.
  - A cache hit from any provider means zero calls.
  - A policy refusal from any provider is sticky for the digest. It is never cached as success, never retried, and
    never shopped to another provider.
  - Invalid output uses the repair budget and never fails over.
  - Only QUOTA and TRANSIENT fail over to the next provider, and each provider gets at most one such try per digest.
  - Planning never depends on advice: a deterministic plan is always produced.
- **Untrusted text:** candidate titles, holds and unresolved notes are marked as data in the instruction, and every URL is
  masked (`[url]`) before the input is built.
- **Order:** cheap refusals (past start date, agent superseding a live approval) happen before any strategy call.
- **Token accounting:** tokens are labelled `REPORTED`, `ESTIMATED` or `UNKNOWN`. UNKNOWN is never shown as $0.

## Measurement plan (A6 implements collection; nothing is collected now)

- Each slot carries `experiment {variable: topic|hook|format|time|none, hypothesis, windows: 24h/72h/7d/28d}`. There is
  one primary variable per plan.
- The export's `measurementPlan[]` is shown next to the plan: US share and age buckets kept separate, stayed-to-watch
  and retention, shares, subscribers, link clicks, and comparison to the channel median at the same age.
- No invented joint demographics, RPM or outcome estimates.

## Interfaces

- Dashboard: Calendar, then "Monthly planner (A3)": month/week/day zoom, capacity math, readiness and hold reasons,
  snapshot reference, approve/reject/revoke, diff, SIMULATION and NO LIVE PUBLISHING labels.
- CLI: `wr planner …` (usage in `apps/cli/src/planner-cmd.ts`).
- HTTP: `/api/channels/:ch/planner/*`.
- MCP: `planner.snapshots.list`, `planner.plan.propose`, `planner.plan.status`, `planner.plan.diff` only.
