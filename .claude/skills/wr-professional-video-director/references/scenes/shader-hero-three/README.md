# shader-hero-three (LumReels job 001, internal reference)

**Purpose.** A cinematic hero object drawn with a Three.js ShaderMaterial (a black hole with an accretion disc), SVG
light streaks, a character and word-by-word captions. Shows what the engine can do with WebGL in a deterministic scene.

**Source.** Copied read-only from the LumReels checkout (`jobs/261201103318-001-3b08/scene/index.html`, its own
`preview.jpg`). Vietnamese brief, English narration.

**Techniques.** `import * as THREE from './lib/vendor/three.module.js'` in a module script; a full-screen ShaderMaterial
driven by a `uTime` uniform set from t; fontsReady before drawing text; word captions with per-word highlight.

**Do NOT copy into a WR page.** It draws its own brand, episode pill and captions: in WR, captions, brand and the
AI-ASSISTED tag are WR's overlay. A WebGL canvas drawn OVER a proof picture counts as covering it.

**Rights.** LumReels engine output from the owner's local install, used as an internal technique reference only.
