# A4 benchmark and capacity (measured, one Windows host)

Machine-readable: `BENCHMARK_AND_CAPACITY.json`. Host: i5-11400H, 12 logical CPUs, 23.8 GB RAM, Windows 11, LumReels
`355da733`, HyperFrames 0.9.102, ffmpeg 8.0. Workload: the 36 s pilot (1080 frames, 11 voice lines, 27 SFX).

| Run | Quality | Concurrency | Wall | Notes |
|---|---|---|---|---|
| draft (shell) | draft | 1 | 218 s render | includes the first Kokoro model load |
| final-r2 | looks | 1 | 181 s render / 211 s end-to-end | CPU 82% busy; end-to-end = doctor + 2 lints + render + full inspect |
| parallel-2 | draft | 2 | 264.5 s for both | CPU 94.7%, min free RAM 7.1 GB, both Kokoro, **16.3 video-min/hour** |

Derived (for A3 planning):
- One `looks` Short of 36 s takes about 3.5 min end to end, so about **17 Shorts/hour** serially. Two in parallel give about
  1.65× throughput (≈27 draft Shorts/hour). At 2 renders the host is CPU-bound, so 3 is not expected to scale (not measured).
- Disk is about 53 MB per attempt (scene lib, audio intermediates, silent and final MP4); final MP4s are about 7–9 MB.
- **Rendering is not the capacity constraint.** For any realistic cadence (a few to dozens of Shorts per week), the limits
  are creative authoring (a live agent is not verified; A4 used DEV_AGENT_AUTHORED) and owner review/playback time.
- Recommendation: default concurrency 1, max 2, keep ≥6 GB RAM free, cap a render at 15 min, and give every attempt its own
  fresh directory so voice provenance is re-proven.

Not measured: concurrency 3, `delivery` quality, 60 s Shorts, macOS, live-agent latency/tokens.
