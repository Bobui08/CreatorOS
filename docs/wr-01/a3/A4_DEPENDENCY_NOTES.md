# A4 dependency notes (not authorized; nothing implemented)

A4 is not started. These are the inputs A4 needs from A3 and the gaps A3 leaves open on purpose.

| A4 needs | A3 provides | Open item |
|---|---|---|
| Approved monthly scope | `wr.plan/1.1` plan version + A1 HMAC authorization, pinned research snapshot (`a3.researchSnapshot`) | Owner must approve a READY REAL plan. None exists, because the real pilot is an exploratory draft. |
| Per-slot production unit | `slotId` (stable `s-YYYYMMDD-n`), `masterAssetKey`, `candidateRef {candidateId, revision}`, title/hook, format, `durationSec` (null), disclosures, evidenceRefs | Duration and script are not planned. A4 decides them per slot within the approved bounds. |
| One render to N destinations | Slot `platforms[]`, summary `renders` vs `destinations` | Platform metadata and consent are A5 (HOLD). |
| Capacity truth | `capacityMath` with basis ESTIMATED or UNKNOWN; A0 timings are draft-only | A4 must measure real minutes per item (research, script, render, QA) and feed them back as `MEASURED`. |
| Execute once | `SLOT_ALREADY_RUN` guard (a candidate / master asset is published once per channel across plans, revisions and dates; production-only renders may repeat); `SLOT_NOT_READY`; a valid owner approval is required even for production-only runs; snapshot, profile and recheckAt re-checked at start | A4 must key its jobs and artifacts by `masterAssetKey`, not by date. |
| Demo and rights | `demoAvailable` per candidate, `rightsCleared`, A2 hold reasons such as `DEMO_REQUIRED_UNAVAILABLE` | The owner has to record demos. Most real candidates are held on this. |
| Measurement | Slot `experiment` (one variable, 24h/72h/7d/28d windows), export `measurementPlan[]` | Collectors are A6. A4 only tags outputs with slot and experiment ids. |
| Strategy advice | `StrategyProvider` contract, persisted ledger `planner_strategy_calls` | LIVE providers are BLOCKED until a provider is verified with billing proof and owner approval of an exact command (S1 pending, S2 BLOCKED, Codex NOT_INSTALLED). |

## Constraints A4 inherits

- No live publishing, no scheduler activation, no paid calls. `LIVE_PUBLISHING_READY` stays NO and A5_SECURITY_GATE stays
  HOLD.
- A material change of any approved field needs a new plan version and a new owner approval. An agent or MCP can only
  propose.
- YouTube Data API rows, once real, are subject to the developer-policy questions in `../a2-r1/A2_R1_SOURCE_STATUS.md`:
  30-day refresh, derived metrics, aggregation. They stay out of A4 automation until the owner decides.
