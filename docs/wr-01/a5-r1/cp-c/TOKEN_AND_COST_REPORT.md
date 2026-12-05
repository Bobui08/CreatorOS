# CP-C token and cost report

- **EXTRA_COST = $0.** Usage credits were disabled. No paid API, no external AI model, no Claude runtime canary, no cloud resource.
- **Plan usage at the end of S8:** the 5-hour window was 56% used and the weekly window 15% (Team plan).
- **Agents:** one lead agent and one focused reviewer (3 read-only rounds, about 0.62 M subagent tokens in total). One implementation sub-track, the bounded inbox, was delegated once. There was no swarm.
- **Kept small on purpose:**
  - No re-reading of the A0–A5 history; only the CP-A recipe lines that were needed.
  - Mutation runs limited to the affected guards (33 + 3), not the full suite.
  - One full vitest run after each fix round.
- **Native work:** non-elevated only (DPAPI under the agent account, whoami, SDDL reads, fixture rehearsal in a disposable folder, Stage 1 build). Nothing elevated was run, and `E:\wr-publisher` was not written.
