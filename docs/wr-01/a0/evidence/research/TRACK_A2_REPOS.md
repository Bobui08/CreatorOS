# TRACK A2 — Repository reuse audit (WR-01 / A0)

- Checked: 2026-12-03
- Method: unauthenticated `api.github.com/repos/<r>` (+ `/license`, `/readme`), `git ls-remote <url> HEAD`, `registry.npmjs.org`. No clone, no install, no scripts run, no login. README content treated as untrusted data (claims below are "README says", not verified behaviour).
- Stars = `stargazers_count` as returned by API on the check date.

## Summary table

| Repo | Exists | Default branch | HEAD SHA (ls-remote) | License (SPDX) | Last push (pushed_at) | Archived | Lang | Stars | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| lumtekvn/lumreels | yes | main | 699e9395d8ed3427674bf369b1065bd2e9dca8f4 | API: NOASSERTION; LICENSE file text = MIT (+ third-party notices) | 2026-12-01T15:47:55Z | false | JavaScript | 393 | EXTEND |
| ComposioHQ/composio | yes | next | cab4f1c6ddfecf116262fae4e76b6cb3f5a073dc | MIT | 2026-12-02T21:30:59Z | false | TypeScript | 31408 | REFERENCE_ONLY (optional adapter later) |
| gitroomhq/postiz-app | yes | main | 3b5a0572bab59c244dc07e0197284cff92633756 | AGPL-3.0 | 2026-12-03T04:00:21Z | false | TypeScript | 42936 | REFERENCE_ONLY |
| gitroomhq/postiz-agent | yes | main | b4f8a1133b9b452e856251b38240612451657855 | API: NOASSERTION; LICENSE file text = AGPL-3.0 | 2026-11-18T08:27:00Z | false | TypeScript | 604 | REFERENCE_ONLY |
| Upload-Post/upload-post-mcp | yes | main | 6147848959887f630508beaabee50842b6320b3e | MIT | 2026-12-03T01:12:10Z | false | TypeScript | 24 | REFERENCE_ONLY (optional paid adapter, off by default) |
| heygen-com/hyperframes | yes | main | b7cbbb0ac6126d68a6962cbe9bb53715c0a22132 | Apache-2.0 | 2026-12-03T04:52:24Z | false | TypeScript | 94884 | REUSE (as npm dependency) |

URLs: https://github.com/lumtekvn/lumreels · https://github.com/ComposioHQ/composio · https://github.com/gitroomhq/postiz-app · https://github.com/gitroomhq/postiz-agent · https://github.com/Upload-Post/upload-post-mcp · https://github.com/heygen-com/hyperframes (all checked 2026-12-03)

## Per-repo notes

### lumtekvn/lumreels — EXTEND
- Offers (README): text → 9:16 MP4 in 100+ styles, scene code (HTML/SVG/WebGL) rendered via HyperFrames; MCP server (`mcp/server.mjs`, stdio), CLI and REST; README mentions "schedule" and Google Drive export of MP4; local TTS (Kokoro/VieNeu, edge-tts fallback).
- Hosting/credentials: local-first (Node 22+, ffmpeg, Chrome); keys stored locally (`~/.lumreels`, `.env`, `ANTHROPIC_API_KEY`) or uses local `claude` CLI login. No hosted server/DB/Redis required per README. Does not publish to social platforms (UNKNOWN beyond Drive export).
- License caveat: GitHub API returns NOASSERTION because LICENSE file appends third-party notices; first block is MIT text. README says `templates/ref/` and `templates/priva…` (truncated) carry separate terms — must read full LICENSE before copying templates. GSAP is "GreenSock standard license" (not OSI) — check before redistribution.
- Verdict reason: same stack family (Node, MCP, local render), MIT core; extend/integrate as the render engine rather than rewrite. Exclude non-MIT template dirs until verified.

### ComposioHQ/composio — REFERENCE_ONLY
- Offers: TS SDK `@composio/core` 0.33.0 (ISC on npm; repo MIT), 1000+ toolkits, hosted MCP endpoint per session, CLI.
- Hosting/credentials: requires `COMPOSIO_API_KEY` from Composio dashboard; sessions and connected-account OAuth tokens are managed by Composio's hosted service (third-party token custody). Pricing/free-tier: UNKNOWN (not checked).
- Verdict reason: conflicts with local-first and token-custody goals; usable only as an optional, opt-in adapter. `composio-core` npm package is deprecated.

### gitroomhq/postiz-app — REFERENCE_ONLY (AGPL-3.0, no code copy)
- Offers: full social scheduling platform (Instagram, YouTube, TikTok, Facebook, … ), calendar, MCP, CLI, public API.
- Hosting: self-host needs Postgres (Prisma), Redis, Temporal, storage, Docker; and your own developer apps per platform (README: Meta/YouTube/TikTok approval "can take weeks"). Cloud edition holds OAuth tokens on Postiz infra.
- Verdict reason: AGPL-3.0 + heavy infra (Postgres/Redis/Temporal) vs SQLite single-process target. Use only as design reference (provider list, post lifecycle draft→schedule).

### gitroomhq/postiz-agent — REFERENCE_ONLY
- Offers: `postiz` CLI (npm 2.0.29, AGPL-3.0) + agent skill/plugins; talks to Postiz API; hosted MCP `https://mcp.postiz.com/mcp-oauth-dynamic`; OAuth device flow via hosted `cli-auth.postiz.com` or `POSTIZ_API_KEY`.
- Hosting/credentials: needs a Postiz instance (cloud or self-hosted); tokens live in Postiz.
- Verdict reason: AGPL and depends on Postiz backend. Could be invoked as an external CLI by the user, but no code reuse.

### Upload-Post/upload-post-mcp — REFERENCE_ONLY (optional adapter)
- Offers: MCP server (`npx @upload-post/mcp`, stdio) with ~58 tools: upload video/photo/text, schedule list/cancel/edit, analytics, YouTube/TikTok helpers; idempotency keys; async `request_id` polling. npm `upload-post` 2.30.0 MIT.
- Hosting/credentials: local MCP process, but every call goes to Upload-Post SaaS with `UPLOAD_POST_API_KEY`; social OAuth tokens held by Upload-Post (third party). Pricing/free tier: UNKNOWN (not checked).
- Verdict reason: MIT code is fine, but service is paid/third-party custody → violates $0/local-first by default. Good reference for MCP tool shape (idempotency, async status). Optional adapter behind a flag only.

### heygen-com/hyperframes — REUSE (npm dependency)
- npm `hyperframes@0.9.102`: license Apache-2.0, repository `git+https://github.com/heygen-com/hyperframes.git`, directory `packages/cli` (https://registry.npmjs.org/hyperframes/0.9.102). Latest on registry: 0.10.10 (Apache-2.0).
- Offers: HTML/CSS/JS → deterministic MP4 via headless Chrome + FFmpeg; CLI (`init/preview/render`), skills, block registry. Requires Node 22.19+ and FFmpeg.
- Hosting/credentials: local render needs no account; optional `hyperframes cloud render` / `auth login` / `share` use HeyGen hosted services — keep disabled.
- Verdict reason: Apache-2.0, local, already used by LumReels. Pin exact version; note 0.9.x → 0.10.x jump (breaking-change risk UNKNOWN).

## Supporting stack checks (registry.npmjs.org/<pkg>/latest, 2026-12-03)
See `npm_versions.json`. Highlights:
- `node:sqlite`: Stability 1.2 — Release candidate on both https://nodejs.org/docs/latest-v24.x/api/sqlite.html (doc v24.23.0) and https://nodejs.org/api/sqlite.html (doc v26.14.0). Not "Stable (2)" → viable with fallback. Local Node here: v24.15.0. Current LTS per https://nodejs.org/dist/index.json: v26.14.0 "Lithium" (2026-11-30).
- `better-sqlite3` 13.2.0 MIT, engines node >=22, `gypfile:false`, no install script; prebuilt `.node` binaries bundled inside the npm tarball for win32-x64/arm64, darwin, linux, linuxmusl (verified via https://unpkg.com/better-sqlite3@13.2.0/?meta). GitHub releases v13.x have 0 assets (prebuilds ship in tarball, not releases). Recommendation: better-sqlite3 primary, node:sqlite as zero-dependency alternative.
- fastify 5.12.8 MIT · @modelcontextprotocol/sdk 1.32.2 MIT · zod 4.6.7 MIT · vitest 5.1.2 MIT · playwright 1.65.2 Apache-2.0 · react 19.3.1 MIT · vite 8.4.1 MIT · @composio/core 0.33.0 ISC.

## UNKNOWN / not verified
- Composio and Upload-Post pricing / free-tier limits.
- Full lumreels LICENSE tail (terms for `templates/ref/`, `templates/priva…`).
- Whether lumreels "schedule" means social publishing or only local job scheduling.
