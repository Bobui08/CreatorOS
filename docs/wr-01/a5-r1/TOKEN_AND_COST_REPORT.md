# WR-01.A5.R1: token and cost report

- **Extra cost: $0.** No paid API, cloud project, subscription or quota was used. No network request to YouTube, Google OAuth, Facebook, TikTok or Composio. The only web access was reading public official documentation pages (listed in `YOUTUBE_LIVE_PREP_AND_CANARY_PLAN.md` §2).
- **Model usage:** Claude Code on the owner's Team plan, with no usage credits enabled.
  - One long main session, plus one doc-verification subagent, one independent reviewer and one re-reviewer.
  - The session hit the 5-hour plan limit once and continued after the reset.
  - At the end, weekly plan usage was about 89% (all models). This is a plan quota, not a billed amount.
- **Local compute:**
  - three mutation runs (51 + 29 + 4 mutants), one at a time, concurrency 2;
  - `pnpm verify`, `test:a0`, `test:e2e`, the A5 stress run and the A1 stress run, each run once on the final code, sequentially.
- **Not used:** external AI agents and paid tools.
