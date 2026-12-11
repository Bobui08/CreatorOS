# Executable reference scenes (WR-01.A7 Professional Mode)

Each folder holds a real LumReels scene: `index.html` (the source), `preview.jpg` (its REAL render by the pinned engine's
`preview.mjs`: 16 frames, left to right, top to bottom, at i/16 of the length) and `README.md` (purpose, techniques,
timeline, camera, assets, rights, how to adapt, known weaknesses). Study the ones that fit the beat; adapt ideas, never
copy a layout whole.

| Folder | Use it for | Main techniques |
|---|---|---|
| `proof-zoom-callouts` | showing a REAL proof picture (terminal, test output, UI) and pointing at the part that matters | one camera wrapper in picture coordinates, push-in/pan keys per beat, SVG stroke draw-on box, see-through spotlight, screen-space callout with connector |
| `kinetic-counter-hook` | a frame-0 hook built on a changing number, then a hard stop | accelerating counter with motion smear, canvas texture wall in 3D, slam with overshoot + flash, stamp, word wipe |
| `svg-flow-gate` | explaining a process or system (agent loop, pipeline) | SVG wires drawn on, a pulse moving along paths (getPointAtLength), state colours per node, camera that follows then pulls back |
| `before-after-payoff` | the transformation / result shot and the closing line | diagonal clip-path wipe with a seam, 3D card tilt, counters, word-by-word end line |
| `camera-world-25d` | a 2.5D "camera world": floor grid, depth layers, picture cards in space (WR video07) | perspective floor, parallax layers, camera dolly from measured beats, proof picture as a card |
| `shader-hero-three` | a cinematic hero object (Three.js shader) | Three.js ShaderMaterial, SVG streaks, word captions (LumReels' own job 001) |

All scenes follow the WR page rules (offline, deterministic `render(t)`, no timers, no `Math.random`) and keep content out of the
caption band (y 1400-1570) and the brand strip (y 160-236). The first four read `window.WR` when WR assembles them and fall
back to sample data when rendered alone. Numbers in them are SAMPLE values: in a real video every number on screen comes
from a brief fact or the narration.
