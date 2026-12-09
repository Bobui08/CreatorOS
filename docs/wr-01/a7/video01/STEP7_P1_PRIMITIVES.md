# A7 step 7: P1 primitives, scene inputs and the director pack (owner decision 3, amendments A2-A5)

- Date: 2026-12-08. Operator: the agent. Local only: no model call, no upload, no install, no network.
- Scope: everything is FIXTURE-tested code. No live bundle has used it yet; that is Benchmark 01b (step 8).

## What was built

### 1. Eight typed shot types (A2: deterministic primitives first)

Contracts (`packages/contracts/src/production.ts`) add `data_chart`, `code_view`, `screen_capture`, `receipt_card`, `verdict_matrix`, `stat_counter`, `image` and `hero`. Each carries exactly one typed payload (`SHOT_PAYLOAD`). The schema refuses:
- a missing or foreign payload;
- a number on screen whose fact id no claim cites;
- a highlight past the last code line;
- a code line over 44 characters, or one with tabs or control characters.

The compiler (`packages/production/src/scene-shots.ts`) draws each type on the brand canvas, as a pure function of `t`:
- bars grow from 0, or a line draws;
- counters count up and then hold;
- receipt rows and matrix rows land in turn;
- code is typed in and its highlights light up;
- captures and images sit in a frame and push in;
- three reviewed hero compositions draw on canvas: `particle_assemble` (5x7 glyph targets), `code_to_motion` (its own four drawing lines switch on their shapes) and `wireframe_globe`.

No agent JS runs. The hero list is fixed in the contracts.

**The hero code is real.** Self-review found a problem: `code_to_motion` used to show four lines that only described the drawing (`circle({ r: 150 })`), while the page drew with other code (`g.arc(...)`). That is a false claim in a "built with code" video.

The fix:
- All three heroes now live in one reviewed file, `packages/production/assets/hero/heroes.js`.
- The compiler inlines that file verbatim into any scene with a hero shot, and the lineage records `heroSource { file, sha256 }`.
- `code_to_motion` calls its four composition lines, and the drawing uses the values they set.
- The lines shown on screen are read from the file, between `@composition:start` and `@composition:end`.

A `vm` test runs the file, checks the recorded shapes, changes one shown value and checks the shape changes. A `code_view` of the same file (a `CODE_FILE` artefact) shows the same lines verbatim.

### 2. Scene inputs (A3: visual asset intelligence)

`packages/production/src/scene-inputs.ts` and the STORYBOARD stage. A shot reaches the screen only through a brief artefact (`brief.artefacts[].receiptId` is new; `IMAGE` is a new artefact kind). The artefact must pass all of these, or the storyboard is BLOCKED with `SCENE_INPUTS: <artefact>: <reason>` before any TTS or render:
- **Kind:** the artefact's kind fits the shot. `code_view` needs `CODE_FILE`. `screen_capture` needs a recording (`DEMO_CAPTURE`, `SCREEN_RECORDING`, `RENDERED_ANIMATION` or `BEFORE_AFTER`). `image` needs `IMAGE`.
- **File:** exactly one regular file named `<sha256>.<ext>` exists in `<media>/<ws>/<ch>/_inputs/`, and its bytes hash to the brief's sha256. The name is not trusted.
- **Type:** a picture is PNG, JPEG or WebP by magic bytes and 4 MB or less (12 MB for all pictures). Code is UTF-8 text of 256 KB or less.
- **Rights:** the receipt is CLEARED (effective rights, so a revocation, expiry or supersession applies), of a matching kind (`CODE_ENGINE`; `DEMO_CAPTURE` or `FOOTAGE`; `IMAGE`), and names this file's sha256.
- **Code:** every `code_view` line appears verbatim and in file order, and none looks like a credential or a private path (the same redaction rules as logs).

Outputs:
- `asset_manifest.json` (`wr.asset-manifest/1`), next to the storyboard: artefact, use, sha256, bytes, scene file, source, receipt, rights, licence, attribution, and the beats and shots that show it.
- The artefacts' rights are part of the storyboard's input digest, so a later revocation re-runs the storyboard and blocks it.
- The artefact receipts count as used, so ASSETS and the release status check them too.
- Pictures ship as `assets/media-<sha16>.<ext>`, inside the engine's scene-file allowlist.
- On-screen credits come from the receipt's attribution. Fact sources show as "host, date".

The owner adds files with `ProductionService.importSceneInput` (owner only, audited). It names the file by its hash, sniffs the type and refuses anything else.

`scripts/a7-frame-capture.ts` (A3 priorities 1-2) produces such a file from a real local run, and also writes the matching brief artefact and receipt input. It works two ways:
- **A video frame:** ffmpeg with an argument array, no shell.
- **A local page:** Playwright's bundled Chromium. Every non-local request is aborted, and any blocked request fails the capture.

The receipt is CLEARED only for `--own-render` (a frame of a WR render of WR code). Anything else stays UNKNOWN until the owner clears it.

### 3. The director pack (A4)

`packages/production/src/director-pack.ts`. The skill's `pack/*.md` snippets are selected per request:
- format (`brief.formatId`, new);
- beat roles;
- the artefact kinds the brief actually lists;
- a demo receipt.

They are budgeted to 6,500 characters by a fixed priority order; what is cut comes from the tail and is recorded.

Each file is read only if:
- its name is in the pinned table;
- it is a regular file in the pack folder (no link);
- its LF-normalised content hashes to its pin.

The pack sits under `.claude/`, which agents can write, so anything else fails closed: SCRIPT is BLOCKED with `AGENT_DIRECTOR_PACK_INVALID`, and `agent-plan` refuses.

Prompt v5 carries:
- `directorPack` (version, digest, files, rules);
- `artefactText` (the first 30 verified, redacted, printable lines of each hashed `CODE_FILE`, for verbatim `code_view` lines);
- only the brief's format from the creative profile.

The SCRIPT receipt records the pack version, digest, files and dropped files. The measured input for a Benchmark-01b-shaped request (format F, code plus render frame, profile v2, 30-line excerpt) is about 22,000 characters, under the 24,000 cap.

The skill references and pack now describe what the code does:
- the payload field names and limits;
- that beats are trimmed to the measured line plus at most 1 s;
- the shot minimum times;
- that text cards include `receipt_card` and `verdict_matrix`;
- that a push-in on a picture is not a visual change (A5).

Colour instructions the agent cannot act on were removed.

### 4. Creative QA (A5)

- A picture (hero, chart, counter, code, capture, image) may open the hook.
- `receipt_card` and `verdict_matrix` count as text cards, even with icons.
- `code_view` and `screen_capture` count as proof.
- A Ken Burns push-in is not a visual event; typed shots record their in-shot events (bars, rows, highlights, the count landing).

The gates are unchanged, and no threshold was lowered.

## Evidence

See the table below for the test files, mutants and full-suite results.

| Check | Result |
|---|---|
| `packages/production/test/p1-primitives.test.ts` | 14/14 (incl. the hero honesty tests) |
| `packages/production/test/scene-inputs.test.ts` | 13/13 |
| `tests/integration/a7-p1-inputs.test.ts` (queue end to end with FakeEngine) | 6/6 |
| Full suite | 726/726 (69 files) |
| `npm run typecheck` (root and dashboard), `npm run lint` | PASS; lint OK (10 rules, 160 files) |
| Mutants M323-M357 (35 new) and M262, M274, M290, M292, M307, M311 (search strings updated for the moved code) | all KILLED; real-tree integrity OK. The first pass left 11 INVALID and 1 SURVIVED (M335). They were fixed by narrowing-safe mutations, assertions that fail as assertions, and new tests: a wordless picture opens the hook; a text file named `.png` is refused. |

## Not done here

- **Hero feasibility on the real renderer:**
  - the LumReels restricted lint on a compiled page;
  - a $0 render of every type;
  - frame checks.

  This is step 8, before any live call.
- **Agent-written scene JS (A2 isolation):** not built. The reviewed hero recipes cover the hook and the payoff without executing generated code.
- **Wikimedia Commons / Openverse API lookups (A3 priority 4):** not built. An image enters only as an owner-imported file with a receipt.
