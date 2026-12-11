# A1-T22 mutation report

Generated 2026-12-10T11:53:16.908Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M476,M477,M478,M479,M480,M481,M482,M483,M484,M485,M486 --no-a0 --concurrency 2 --out docs/wr-01/a7/evidence/mutation-author`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 11 | 11 | 10 | 0 | 1 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: FAILED — see JSON.

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M476 | a7-author | service/src/production-service.ts | Professional Mode silently falls back to the Standard compiler | KILLED | A7 quality-first: Professional Mode authoring stage a PROFESSIONAL brief with no page and no authoring session is BLOCKED before any TTS (never a silent Standard fallback) |
| M477 | a7-author | service/src/production-service.ts | an unapproved authoring session is only refused after the TTS ran | KILLED | A7 quality-first: Professional Mode authoring stage an authoring session without a matching owner approval is BLOCKED before any TTS and never spawns |
| M478 | a7-author | service/src/production-service.ts | a required proof picture that is not shown still renders | INVALID | typecheck failed: packages/service/src/production-service.ts(1248,87): error TS18047: 'proof' is possibly 'null'. |
| M479 | a7-author | production/src/authoring.ts | an authoring approval can be used more than once | KILLED | A7 quality-first: Professional Mode authoring stage an approved session authors on the measured timeline; its page is re-checked, the proof is measured, evidence is kept; the approval is single-use |
| M480 | a7-author | production/src/authoring.ts | authoring may run on paid API billing | KILLED | A7 quality-first: the authoring gate (single-use owner approval of the exact command + request) passes only with the owner approval of this exact digest, the subscription login and no API env |
| M481 | a7-author | production/src/authoring.ts | the authoring agent is not restricted (command tools, web) | KILLED | A7 quality-first: Professional Mode authoring stage the command is boxed: restricted file tools in the workspace only, no Bash/web/agents, reads and writes outside blocked, two WR tools |
| M482 | a7-author | production/src/native-composition.ts | an authored own file may call the network or use clocks | KILLED | A7 quality-first: the authoring workspace reads the page, own files and SFX; refuses odd names and folders; the safety check covers own files |
| M483 | a7-author | production/src/authoring.ts | the authoring child receives API keys and tokens | KILLED | A7 quality-first: the authoring gate (single-use owner approval of the exact command + request) the child gets no API keys or tokens, only the minimal env |
| M484 | a7-author | production/src/authoring.ts | an edited MCP tool server keeps the old approval | KILLED | A7 quality-first: the authoring gate (single-use owner approval of the exact command + request) the digest pins the MCP server bytes: an edited tool server needs a new approval |
| M485 | a7-author | production/src/authoring-mcp.ts | the preview tool renders an unsafe page | KILLED | A7 quality-first: the agent’s tools check_page runs WR’s own checks on scene/; render_preview refuses an unsafe page without rendering |
| M486 | a7-author | production/src/proof-probe.ts | a proof picture flashed in many short bits counts as shown | KILLED | A7 quality-first: proof problems a required picture must be on screen long enough in one run; optional pictures are not required; page errors count |
