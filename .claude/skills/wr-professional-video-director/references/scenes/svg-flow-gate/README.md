# svg-flow-gate

**Purpose.** Explain a process as a living diagram: steps light up as a pulse travels, a failure loops back (red), a
guardrail drops across the loop and the flow exits to a safe end. Good for agent loops, pipelines, approvals.

**Timeline (fallback, 10 s).**
- b1 0-3.3: camera close on Agent (1.35x), wires draw on ahead of the pulse: Agent -> Tool call -> Check.
- b2 3.3-6.8: Check fails (red), the pulse runs the loop-back arc twice with a "loop n" tag; a gate drops on the arc with its label; the pulse bounces off and leaves through the out wire to "Stop + report".
- b3 6.8-10: camera pulls back (0.78x) to the whole system; small lines fade (they would go under 30 px); the headline lands.

**Techniques.** World div in its own units with one camera transform (keys {S, fx, fy, cy}); SVG paths drawn with
stroke-dasharray/offset from t; pulse position from `path.getPointAtLength(len * k)`; node states by colour (idle, on,
error); glow via an SVG blur filter on a second circle.

**Assets.** None. **Rights.** Original work for WR-01.

**Adapt.** Rename nodes to the real steps of your topic; keep at most 4-5 nodes per screen; tie the gate drop to the
narration's limit line; never invent numbers on the gate label.

**Known weaknesses.** At 1.0x the "loop n" tag sits near the right edge; move it inside the arc for long labels.
