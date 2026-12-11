# WR-01.A7 RCV bounded fixes (ChatGPT ACCEPT_WITH_CONDITIONS, 2026-12-11)

All fixes are code-only. No model call, install, upload or push was made. EXTRA_COST = $0.

## RCV-01: required proof completeness
**Before.** `requiredText` was built from the captures that had been built successfully. A required AUDIENCE_PROOF code artefact whose capture failed, or that no shot showed, simply dropped out of the list.

**Now.** `requiredCodeProof(requiredCodeIds, captures)` in `packages/production/src/authoring.ts` derives the obligations from the brief: every AUDIENCE_PROOF `CODE_FILE` id.
- A required id that no shot shows is a problem.
- A shot whose capture failed is a problem.
- Each built capture becomes an exact obligation (see RCV-02).
- The service puts these problems in front of the page-measurement problems, so proof fails closed before the render.

Tests:
- `code-capture.test.ts`: the RCV-01 cases (no shot; lines not in the file; two shots of one file).
- `proof-probe.test.ts`

## RCV-02: proof identity
**Before.** A capture counted as proof by its `data-source` label alone.

**Now.**
- `RequiredCapture = { captureId, artefactId, source, span, text }`.
- The page probe (`MEASURE_TEXT`) reads each capture's `data-lines` and its exact row text (`.pc-t`).
- `proofProblems` accepts only the element with WR's capture id, and only if its source, line span and text are exactly what WR built.
- Another element with the same source label, other lines, or edited text does not count. It is reported as "not the one WR made".
- Several excerpts from one source are separate obligations.

Tests:
- `proof-probe.test.ts` unit cases: two excerpts from the same source; one missing; wrong text; wrong span; another id.
- `proof-probe.test.ts` real Chromium page: the probe reads `span` and `text` exactly.

## RCV-03: audio measurement honesty
**Before.** A missing `silenceSegments` was read as an empty list and treated as PASS.

**Now.** `audioQa(findings, { silence, voiceTiming })` returns:
- FAIL if any audio failure was found;
- else NOT_MEASURED (listing the measurements that did not run) if a mandatory measurement is missing;
- else PASS.

`AUDIO_PERCEPTUAL_QA` stays NOT_RUN, with OWNER_LISTENING as the gate. Nothing was installed.

Tests:
- `production.test.ts`: unit cases.
- `a7-audio-first.test.ts`: `techqa.json` from a real run shows PASS, and NOT_MEASURED when silencedetect returned nothing.

## RCV-04: forbidden wording versus the disclaimer
**Before.** `brief.forbidden` was only an instruction in the prompt; nothing checked it. The request forbade "legal advice" while a required fact says "not legal advice".

**Now.** `forbiddenWordingProblems(text, forbidden)` matches whole words, ignoring case and spacing. A phrase directly after a negation ("not", "n't", "never", "no", with up to one word in between) counts as the disclaimer, not the claim. It is applied:
- to every string of the SCRIPT bundle (ids and sources skipped). A match blocks with `AGENT_FORBIDDEN_WORDING`.
- to the authored page's visible words (new check `composition_wording`), both in production and in the agent's preview tool.

The disclaimer fact is unchanged.

Tests:
- `native-composition.test.ts`
- `a7-authoring.test.ts`: forbidden wording in the bundle is blocked; a negated use is accepted.

## RCV-05: execution and digest integrity
**Before.** `budget.maxModelCalls` was a literal 0 that nothing enforced; the SCRIPT call was dispatched anyway.

**Now.**
- The schema allows 0–4 LIVE model sessions per request.
- The SCRIPT ledger records `BLOCKED` without dispatching once the request's LIVE sessions (dispatched SCRIPT calls) reach the cap.
- The authoring stage refuses a new session with `MODEL_CALL_BUDGET` once SCRIPT sessions plus earlier authoring sessions reach it. Resuming a checkpoint is not a new session.
- Every session still needs its own single-use owner approval of its exact digest. The cap adds to that approval; it never replaces it.
- r3 uses 3: SCRIPT + one authoring session + one spare for a dispatched failure. The spare exists because of the 0-token weekly-limit failure of 2026-12-11.

**moduleClosure.**
- It now follows only real `import`/`export` statements and `import()` calls.
- Before, an example inside the TASK template text (`./lib/vendor/three.module.js`) was hashed as a "missing" dependency.
- An import that resolves to no file is listed in `unresolved`, and the author gate refuses the session.
- The real MCP closure: 23 files, 0 unresolved.
- No new dependency framework was added. Third-party packages are pinned by the lockfile, not by this closure; this is documented.

Tests:
- `production.test.ts`: an approved LIVE agent on a request capped at 0 is never dispatched.
- `a7-authoring.test.ts`: a cap of 0 refuses authoring; a cap of 1 allows one session.
- `authoring.test.ts`: unresolved imports are listed and gated; the statement-only import scan.

## Earlier draft digests
All of them are void: `5a679f77…`, `da280e56…` (spent: TRANSIENT, weekly limit) and `f76e1d23…`. r3 gets new digests after the final regression (see `new-topic/APPROVAL_PACKAGE_A7_05_R3.md`).

## Evidence
- Mutants: `MUTANTS_RCV.json`.
- Regression: `REGRESSION_RCV.log`.
