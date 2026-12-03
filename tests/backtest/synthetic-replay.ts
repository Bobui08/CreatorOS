/**
 * A2-T10 deterministic SYNTHETIC replay (not real data; REAL_BACKTEST = NOT_RUN — no repeated real snapshots exist).
 *
 * World: 3 competitors x 2 formats x 30 videos, published over 120 days before day 0, with lognormal-ish base velocity
 * from a seeded PRNG; a known 10% of videos are "true breakouts" whose velocity jumps x4..x8 after day 3 of age.
 * Snapshots at ages 2, 5, 9, 30 days (whichever are <= the replay day). At cutoff C (day 0 = 2026-11-01) the engine sees
 * only observations with observedAt <= C. Outcome = the same video's velocity at age 30 (observed later). We compare
 *   A) outlier/1 candidates (ratio >= 3, n >= 5) vs B) naive baseline: rank by raw views at cutoff (top-k, same k),
 * on precision@k against "true breakout". Sensitivity over outlierRatio 2/3/4. Purely descriptive of the synthetic world.
 *   node tests/backtest/synthetic-replay.ts [--out docs/wr-01/a2/evidence/s8]  -> backtest_synthetic.json (A2 output, unchanged)
 *   node tests/backtest/synthetic-replay.ts --r1 [--out docs/wr-01/a2-r1/evidence]  -> backtest_synthetic_r1.json: adds a C) naive
 *   views-per-day baseline (latest views / age in days at the cutoff) next to raw views. FIXTURE data; rule not tuned.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_OUTLIER_CONFIG, canonicalJson, sha256Hex } from '@wr/contracts';
import { runOutliers, type Obs } from '@wr/research';
import { resolveOutDir } from '../run-dir.ts';

const R1 = process.argv.includes('--r1');
// CR-A2-05: isolated run dir by default; accepted evidence only with an explicit --out (A2: docs/wr-01/a2/evidence/s8, R1: docs/wr-01/a2-r1/evidence).
const OUT = resolveOutDir(R1 ? 'backtest-r1' : 'backtest');
const DAY = 86_400_000;
const T0 = Date.parse('2026-11-01T00:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

interface V { id: string; comp: string; format: 'short' | 'long'; pub: number; base: number; breakout: boolean; mult: number }
function world(seed: number): V[] {
  const r = rng(seed);
  const vs: V[] = [];
  for (const comp of ['c1', 'c2', 'c3']) for (const format of ['short', 'long'] as const) for (let i = 0; i < 30; i++) {
    const base = Math.round(200 * Math.exp(r() * 2.5) * (format === 'short' ? 3 : 1));
    const breakout = r() < 0.1;
    vs.push({ id: `${comp}-${format}-${i}`, comp, format, pub: T0 - Math.floor(r() * 120) * DAY - DAY, base, breakout, mult: breakout ? 4 + r() * 4 : 1 });
  }
  return vs;
}
/** Cumulative views at age a days: base velocity, breakouts accelerate after day 3. */
const views = (v: V, a: number) => Math.round(v.base * Math.min(a, 3) + v.base * v.mult * Math.max(0, a - 3));

function snapshots(vs: V[], upTo: number): Obs[] {
  const out: Obs[] = [];
  for (const v of vs) for (const age of [2, 5, 9, 30]) {
    const at = v.pub + age * DAY;
    if (at > upTo) continue;
    out.push({ obsId: `${v.id}@${age}`, videoId: v.id, competitorId: v.comp, format: v.format, publishedAt: iso(v.pub), observedAt: iso(at), views: views(v, age), viewsStatus: 'VISIBLE', supersedes: null });
  }
  return out;
}

function replay(seed: number, ratio: number) {
  const vs = world(seed);
  const cutoff = iso(T0);
  const obs = snapshots(vs, T0);
  const run = runOutliers(obs, cutoff, { ...DEFAULT_OUTLIER_CONFIG, outlierRatio: ratio });
  // Evaluate only videos young enough that the age-30 outcome lies AFTER the cutoff (true out-of-sample).
  const young = new Set(vs.filter((v) => v.pub + 30 * DAY > T0 && T0 - v.pub >= DAY).map((v) => v.id));
  const scored = run.results.filter((r) => young.has(r.videoId));
  const picks = scored.filter((r) => r.isCandidateOutlier).map((r) => r.videoId);
  const k = picks.length;
  const naive = scored.filter((r) => r.views !== null).sort((a, b) => b.views! - a.views! || (a.videoId < b.videoId ? -1 : 1)).slice(0, k).map((r) => r.videoId);
  // C) views per day at the cutoff: latest visible snapshot / age (days) at that snapshot.
  const latest = new Map<string, Obs>();
  for (const o of obs) if (!latest.has(o.videoId) || latest.get(o.videoId)!.observedAt < o.observedAt) latest.set(o.videoId, o);
  const vpd = (id: string) => {
    const o = latest.get(id)!;
    return o.views! / Math.max(1, (Date.parse(o.observedAt) - Date.parse(o.publishedAt)) / DAY);
  };
  const naiveVpd = scored.filter((r) => latest.has(r.videoId)).sort((a, b) => vpd(b.videoId) - vpd(a.videoId) || (a.videoId < b.videoId ? -1 : 1)).slice(0, k).map((r) => r.videoId);
  const truth = new Set(vs.filter((v) => v.breakout).map((v) => v.id));
  const prec = (xs: string[]) => (xs.length ? +(xs.filter((x) => truth.has(x)).length / xs.length).toFixed(3) : null);
  const evaluable = scored.filter((r) => r.ratio !== null).length;
  return {
    seed, outlierRatio: ratio, cutoff, observationsVisible: obs.length, youngVideosInWindow: young.size, scoredWithRatio: evaluable,
    insufficient: scored.filter((r) => r.ratio === null).length, k, precisionOutlier: prec(picks), precisionNaiveRawViews: prec(naive), ...(R1 ? { precisionNaiveViewsPerDay: prec(naiveVpd) } : {}),
    breakoutsInWindow: [...young].filter((x) => truth.has(x)).length, recallOutlier: (() => { const t = [...young].filter((x) => truth.has(x)); return t.length ? +(picks.filter((x) => truth.has(x)).length / t.length).toFixed(3) : null; })(),
    lookAheadObservations: obs.filter((o) => o.observedAt > cutoff).length, inputDigest: run.inputDigest,
  };
}

const rows = [];
for (const seed of [11, 23, 37]) for (const ratio of [2, 3, 4]) rows.push(replay(seed, ratio));
const report = {
  kind: 'SYNTHETIC_REPLAY', ...(R1 ? { dataClass: 'FIXTURE', r1: 'adds precisionNaiveViewsPerDay (baseline C); outlier rule unchanged' } : {}), realBacktest: 'NOT_RUN (no repeated real snapshots; 0 real video observations imported in A2)', algorithm: 'outlier/1', config: DEFAULT_OUTLIER_CONFIG,
  caveat: 'Synthetic world with planted breakouts. Shows the engine behaves as designed (no look-ahead, peer-relative ranking); says nothing about real YouTube performance or US demand.',
  rows, digest: sha256Hex(canonicalJson(rows)),
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, R1 ? 'backtest_synthetic_r1.json' : 'backtest_synthetic.json'), JSON.stringify(report, null, 2) + '\n');
for (const r of rows) process.stdout.write(`seed ${r.seed} ratio>=${r.outlierRatio}: k=${r.k} precision outlier=${r.precisionOutlier} naive=${r.precisionNaiveRawViews}${R1 ? ` vpd=${(r as { precisionNaiveViewsPerDay?: number | null }).precisionNaiveViewsPerDay}` : ''} recall=${r.recallOutlier} scored=${r.scoredWithRatio}/${r.youngVideosInWindow} lookAhead=${r.lookAheadObservations}\n`);
