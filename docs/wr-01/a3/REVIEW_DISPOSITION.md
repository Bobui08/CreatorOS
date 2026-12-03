# A3 independent source review: disposition

- **Reviewer:** one independent subagent (Claude, same provider). It was given the code, not the author's conclusions,
  and it changed nothing in the repo. Its probes ran from a scratch test outside the repo.
- **Usage:**
  - first pass: 186,791 tokens, 29 tool calls, 319 s;
  - re-check: 216,310 tokens, 12 tool calls, 129 s;
  - final check: see `FINAL_RE_REVIEW.md`.
  All REPORTED.
- **Scope:** the uncommitted A2.R1 + A3 diff:
  - snapshot, planner, approval and run gates;
  - strategy advice;
  - HTTP, CLI and MCP;
  - A2.R1 fetch and YouTube adapter.
- **Limitation:** this is not a cross-provider review. CROSS_PROVIDER_SOURCE_REVIEW stays NOT_RUN: Codex is
  NOT_INSTALLED, agy is BLOCKED, and no external provider was approved.

| Id | Finding (short) | Disposition | Fix | Proof |
|---|---|---|---|---|
| P1-1 | An agent's production-only run of a rejected/unapproved version blocks the approved version's slot forever | **FIXED** | `startRun`: a planner slot runs only from a version with a currently valid owner approval, production-only included. The dedupe now keys on the candidate. | planner A3-T12/T16 (MCP + owner run of rejected/unapproved version gives APPROVAL_REQUIRED); M108 |
| P1-2 | Readiness frozen at proposal; approval and runs accept a plan whose profile changed or whose recheckAt passed | **FIXED** | `a3FreshnessProblems` (core) checks profile revision and recheckAt (channel-local date) in `approvePlan` and `authorizationProblems`, which covers runs, the publish gate and status | planner A3-T04/T17/T18/T19 (approve refused, existing approval reports PROFILE_CHANGED, run refused); A3-T21 (RECHECK_DUE after the date passes); M109, M110 |
| N-1 (re-check of P1-1) | The first fix counted production-only runs as executed, so render-first then publish was blocked | **FIXED** | Only live publish runs count (`include_publish = 1`). Production-only runs may repeat. | A3-T04 (owner prod, then agent prod, then publish OK, then second publish CONFLICT); M116 |
| P2-1 | Snapshot creation not owner-only in the service | **FIXED** | `requireOwner` in `createSnapshot` | A3-T12/T16 (agent gives FORBIDDEN); M111 |
| P2-2 | Strategy fails over on invalid output; budget and refusal per provider, not per digest | **FIXED** | Per-digest ledger across providers. Invalid output never fails over. QUOTA/TRANSIENT fail over at most once per provider. A refusal by any provider is sticky. | A3-T20 (`[invalid, ok]` gives 2 calls and NO_VALID_ADVICE, and the next provider gets 0 calls; `[quota, refuse]` sticky; quota provider not re-called); M96, M97, M112 |
| P2-3 | Logical slot = date: a moved candidate can run twice; a different candidate on the same date is refused | **FIXED** | Execute-once is keyed on the candidate across plans, revisions and dates (`executedCandidates`). Executed candidates count as ALREADY_PLANNED. | A3-T04/T17/T18/T19 (same candidate on another plan/date gives CONFLICT; v3 excludes it); M107, M114 |
| P2-4 | Same-cutoff re-export silently idempotent; `rebuild` not exposed | **FIXED (exposed)** | CLI `wr research export --rebuild`; HTTP already accepted `rebuild`. The default stays idempotent on purpose: the ADR documents it, and the snapshot pins bytes, not replay. | ADR "Cutoff semantics"; A3-T03 covers rebuild giving a new digest |
| P2-5 | A3-T22-CLI fails (wall clock) | **FIXED (root cause differs)** | The test picked "the first evidence id", which is random, and sometimes picked an undated/old row. It now picks a FRESH row. Fixture timestamps are also shifted by whole days relative to now, so recheckAt does not expire. | 3 consecutive passes; the test is renamed A3-T23 to match the prompt's numbering |
| P3-a | Model input not scrubbed | **FIXED** | URLs masked as `[url]`. The instruction marks candidate text as untrusted data. | A3-T20 tainted-title check; M113 |
| P3-b | `tokens_basis` never ESTIMATED; only `tokensIn` checked | **FIXED (honest label)** | REPORTED only when both in and out are reported, else UNKNOWN. A3 has no estimator, so it never claims ESTIMATED. Usage now sums tokens per basis, and UNKNOWN stays null. | A3-T20 usage row `tokensBasis: UNKNOWN, tokensIn: null` |
| P3-c | Strategy call made before PAST_START / agent-supersede checks | **FIXED** | Both are checked before any strategy call (shared `assertStartNotPast`, `hasLiveOwnerApproval`) | M100 now disables the shared check; A3-T04 (agent FORBIDDEN) |
| P3-d | Novelty set built before an `await`, not re-checked in the propose transaction | **ACCEPTED (documented)** | Single local process. Novelty is advisory. The binding guard is execute-once at `startRun`, inside a transaction. | P2-3 fix |
| P3-e | DST gap at 23:xx wraps to 00:xx of the same date | **FIXED** (second pass) | No wrap. The first fix kept an invalid time, and the reviewer showed that body validation then rejected the whole proposal. Now the candidate is simply not placed (`DST_GAP_UNRESOLVED` in `rejected`). | A3-T11 `gap23` stub; M115 |
| P3-f | `demoAvailable` / `rightsCleared` come from the request, so an agent can submit a READY proposal | **ACCEPTED** | By design an agent may propose. Only the owner can approve, and approval shows these inputs (capacity, rights) in the digest. | A3-T12/T16 (agent cannot approve) |
| P3-g | YouTube file cache never purged (30-day retention) | **DEFERRED (owner decision)** | Part of the open YouTube terms decision in `../a2-r1/A2_R1_SOURCE_STATUS.md`. The adapter is BLOCKED by default, and no API row exists. | none |

The reviewer verified as correct:

- snapshot re-verification everywhere;
- eligibility and HOLD binding;
- the approval mechanics;
- OFF/LIVE strategy;
- the HTTP CSRF/session wrapper;
- no network in A3;
- A2.R1 key handling and DNS guard.

The re-check after these fixes is in `FINAL_RE_REVIEW.md`.
