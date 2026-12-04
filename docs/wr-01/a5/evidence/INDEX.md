# WR-01.A5 evidence index

| Path | What |
|---|---|
| `s0/preflight.txt` | S0 baseline: HEAD b57f1325, schema v5, owner DB v3 untouched, lumreels HEAD 355da733, free RAM/disk |
| `capability/{composio,youtube,facebook,tiktok}.md`, `capability/capability.json` | S3 capability claims (78) with source URLs and evidence levels (DOC_VERIFIED / UNKNOWN / BLOCKED). Documentation only; no account-linked queries |
| `demo/a5_fixture_demo.json` | Fixture demo: 2 channels; YouTube VERIFIED; Facebook ambiguous then reconciled; TikTok MANUAL_REQUIRED plus the package; restart gives ALREADY_VERIFIED, 1 remote object per destination; no token |
| `stress/summary.json`, `stress/publishing_a5_stress_{11,23,37}.json` | Final A5 publishing stress after the review fixes (3 seeds × 125 jobs × 30 claimers, 0 violations) |
| `mutation/round1_a5_mutation_report.{json,md}` | Mutation round 1, before the review fixes (22: 16 killed, 5 survived, 1 invalid) |
| `mutation/a5_mutation_report.{json,md}` | Round 2 (29: 25 killed, 1 survived, 3 invalid) |
| `mutation/round2b_a5_mutation_report.{json,md}` | Round 2b re-run of the 4 non-kills (3 killed, 1 survived: M202) |

Notes:
- After generation, the home-directory prefix in the mutation reports was redacted to `~`. Nothing else was changed.
- E2E screenshots (`*-publishing-approval.png`, `*-publishing-revoked.png`) are kept outside git, in the Playwright evidence directory.
- Raw logs are kept outside git, under `.tmp/a5-final/`.
