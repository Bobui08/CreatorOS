# WR-01 A0 — Research & Reuse Matrix (checked 2026-12-03)

Detailed sources: `evidence/research/TRACK_A2_REPOS.md`, `TRACK_B_PLATFORMS.md`, `TRACK_C_AGENTS.md`, `TRACK_D2_SOURCES.md`, `npm_versions.json`. SHAs come from `git ls-remote` against the default branch. Licenses come from the GitHub API or LICENSE text. Star counts are deliberately omitted.

## 1. Repositories
| Repo | HEAD SHA (default branch) | License | Decision | Exact reuse / reason |
|---|---|---|---|---|
| lumtekvn/lumreels | upstream `699e9395d8ed3427674bf369b1065bd2e9dca8f4` (tag v0.2.0 exists); **local audited/rendered `355da7331bab9d9f02ae70cec415de9a3de0766d`** (2026-11-30; local `package-lock.json` modified by the owner's `npm audit fix`) | MIT (GitHub API reports NOASSERTION because LICENSE appends third-party notes) | **REUSE as an external engine (no fork, no edits)** | See §2 |
| heygen-com/hyperframes (npm `hyperframes` 0.9.102 pinned by LumReels; registry latest 0.10.10) | `b7cbbb0ac6126d68a6962cbe9bb53715c0a22132` | Apache-2.0 | REUSE indirectly through LumReels | Do not bump independently of LumReels |
| ComposioHQ/composio (default `next`) | `cab4f1c6ddfecf116262fae4e76b6cb3f5a073dc` | MIT (SDK `@composio/core` 0.33.0, ISC) | **EXTEND (SDK dependency)** for Facebook, and for YouTube where the schema suffices | Hosted service holds OAuth tokens and needs an API key; per-account schema must be snapshotted. The old `composio-core` package is deprecated |
| gitroomhq/postiz-app | `3b5a0572bab59c244dc07e0197284cff92633756` | AGPL-3.0 | REFERENCE_ONLY | Needs Postgres, Redis and Temporal. AGPL: no code copying |
| gitroomhq/postiz-agent | `b4f8a1133b9b452e856251b38240612451657855` | AGPL-3.0 (LICENSE text) | REFERENCE_ONLY | Client for a Postiz server |
| Upload-Post/upload-post-mcp | `6147848959887f630508beaabee50842b6320b3e` | MIT | REFERENCE_ONLY / REJECT for TikTok at $0 | SaaS API key; Free plan excludes TikTok |

## 2. LumReels interface map (local `355da73`, read from source)
| Need (spec) | LumReels surface | File / function | Notes |
|---|---|---|---|
| Create production job | CLI `make --template <id> --content <f> --duration <s> --ratio 9:16\|16:9\|4:3\|3:4 --mode manual --json`; REST `POST /api/jobs`; MCP `create_video` | `generator/jobs.mjs:createJob` | `mode=manual` → status `waiting_agent` and writes `PROMPT.md`. **This is the integration mode for WR**: our router produces the scene, so LumReels never calls AI itself |
| Submit agent-authored scene | MCP `submit_scene`; REST `POST /api/jobs/:id/scene` | `jobs.mjs:submitScene` | Static lint, size ≤ 2 MB; on lint error, keeps the previous version |
| Preview (16 frames + font check) | MCP `preview_job`; REST `POST /api/jobs/:id/preview` | `jobs.mjs:previewJob` → `engine/preview.mjs` | Feeds visual QA |
| Render | CLI `render <id> --quality draft\|looks\|delivery`; MCP `render_job`; REST `POST /api/jobs/:id/render`; direct `node engine/render.mjs <sceneDir> -o out.mp4` | `jobs.mjs:renderJob`, `engine/render.mjs:render` | Deterministic (frame = f(t)); ffprobe result is returned. **Proven in A0 by a direct engine call** |
| Audio (music, SFX, TTS, −14 LUFS) | CLI `audio <id>`; MCP `set_audio`; `scene/audio.json` | `engine/audio/*` | Music and SFX synthesized locally; Kokoro EN voice (Apache-2.0) in `.venv-tts`; not exercised in A0 |
| Status / artifact retrieval | CLI `show`/`list --json`; MCP `get_job`/`list_jobs`; REST `GET /api/jobs/:id` | `jobs.mjs:readJob` | statuses: queued, scheduled, waiting_agent, generating, previewing, rendering, done, error |
| Concurrency / resume | `.claim` file per job (pid liveness); `markStale()` on restart; HyperFrames slots `LUMREELS_HF_SLOTS` (default 3) | `jobs.mjs:claim`, `engine/lib.mjs:acquireSlot` | **WR must not use LumReels `--at`/`run-due` scheduling.** WR owns scheduling. LumReels claims are PID-file based, not fenced, so WR serializes render calls per host (1 heavy render) |
| Scene revision | resubmit `scene/index.html` → re-render | — | No per-scene partial re-render. A whole-video re-render is cheap for shorts |
| 16:9 / long-form | `--ratio 16:9`; duration 3 s–10 min | `engine/ratio.mjs`, `parseDuration` | **16:9 render NATIVE_LOCAL_VERIFIED (3 s probe)**; long-form NOT_RUN |
| Sandbox | `LUMREELS_JAIL`, CSP, offline Chromium, restricted mode for packs | `engine/sandbox.mjs` | Useful defense for agent-authored HTML |
| Edit own footage | `edit` (Whisper, MediaPipe) | `edit/` | Optional later (real screen-recording proof); about 6 GB setup; not in A1 |

Integration risks: (1) LumReels auto-update on `npm start` (`scripts/update.mjs`), so WR must run with `LUMREELS_SKIP_UPDATE=1` and a pinned commit; (2) Vietnamese-language log/status strings, so parse JSON fields only and never message text; (3) `jobs/` lives inside the LumReels repo dir, so WR copies the final `out.mp4` into its own artifact store with a hash; (4) the PID claim is not crash-fenced, so WR wraps each call in its own lease.

## 3. Research sources (FR02) — access summary
| Source | Access at $0 | Constraint | Evidence |
|---|---|---|---|
| Google Trends API | closed alpha, by application only | quota/terms UNKNOWN → use manual CSV exports | DOC_ONLY |
| YouTube Data API (public competitor metadata) | yes, own project key | `search.list` own bucket 100/day; `videos.list` 1 unit | DOC_ONLY |
| YouTube Analytics | own channel only, OAuth | demographics are percentages only | DOC_ONLY |
| GitHub REST | yes | 60 req/h unauthenticated | DOC_ONLY |
| Hacker News Firebase / Algolia | yes | Firebase "no rate limit" stated; Algolia limits UNKNOWN | DOC_ONLY / UNKNOWN |
| Reddit Data API | terms revised 2026-07-20 | commercial use needs a separate agreement; monetized-creator status is ambiguous → **manual/permitted reading only until the owner decides** (D-07); numeric limits UNKNOWN (wiki 403) | DOC_ONLY / UNKNOWN |
| vidIQ | no public API/export found | manual import only | UNKNOWN |

## 4. Reuse / extend / build summary for A1
- **REUSE:** LumReels engine (external process), HyperFrames (via LumReels), FFmpeg/ffprobe, Node core (`node:test` optional, `node:sqlite` fallback), official MCP SDK.
- **EXTEND:** Composio SDK behind our `PublisherAdapter` with capability snapshots; Claude/agy CLIs behind `ProviderAdapter`.
- **BUILD:** orchestrator/state machine, SQLite schema + queue, approval/authorization, router, publish reconciliation, dashboard, CLI, MCP facade. Only these have no compliant reusable implementation.
- **DEFER:** Python worker (no demonstrated need), TikTok automation, Codex adapter (not installed), analytics adapters (A6).
