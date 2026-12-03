# A1-T22 mutation report

Generated 2026-12-03T16:07:33.959Z on win32 10.0.26340 / Node v24.15.0 / HEAD b5c99dfd6f40.

Command: `node tests/mutation/run-mutations.ts --only M82,M83,M84,M85,M86,M87,M88,M89 --no-a0 --out docs/wr-01/a2-r1/evidence --report mutation_r1`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 8 | 8 | 8 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M82 | a2r1-network | research/src/fetch.ts | guarded DNS lookup no longer wired into the HTTPS transport (CR-A2-03) | KILLED | CR-A2-03 guarded DNS is wired into the HTTPS transport request options: guarded lookup, no shared keep-alive agent, port 443, only allowlisted extra headers |
| M83 | a2r1-network | research/src/fetch.ts | empty DNS answer accepted by the guarded lookup (FRR N-5) | KILLED | CR-A2-03 guarded DNS is wired into the HTTPS transport guarded lookup: empty answers, mixed public/private answers and rebinding are refused |
| M84 | a2r1-import | service/src/research-service.ts | channel snapshot correction dropped silently (FRR N-4) | KILLED | FRR N-4 channel snapshot corrections a corrected channel snapshot (same competitor + observed_at, different values) is reported; the original stays |
| M85 | a2r1-import | research/src/importers.ts | unknown Trends meta geo accepted without a header cross-check (FRR N-6) | KILLED | FRR N-6 Trends geo cross-check an unknown meta geo is refused at file level, so it can never feed a country demand series |
| M86 | a2r1-youtube | research/src/youtube-api.ts | YouTube API adapter runs without the explicit owner flag | KILLED | A2.R1 YouTube Data API v3 adapter (disabled by default, mock transport) BLOCKED by default and whenever one gate is closed; zero transport calls |
| M87 | a2r1-youtube | research/src/youtube-api.ts | per-run YouTube quota hard cap not enforced (retries uncounted) | KILLED | A2.R1 YouTube Data API v3 adapter (disabled by default, mock transport) per-run quota hard cap counts retries; errors are redacted |
| M88 | a2r1-youtube | research/src/youtube-api.ts | YouTube request cache ignored (repeat run spends quota again) | KILLED | A2.R1 YouTube Data API v3 adapter (disabled by default, mock transport) cache hit = zero transport calls and keeps the original observed_at; TTL expiry refetches; cache never holds the key |
| M89 | a2r1-network | research/src/fetch.ts | API key may be sent to a route without a credential header | KILLED | CR-A2-03 guarded DNS is wired into the HTTPS transport URL policy, redirects, size, rate limits and bounded retries (mock transport) |
