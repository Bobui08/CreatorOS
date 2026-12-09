/**
 * WR-01.A6 S5 / §8: transparent feedback-loop rules over the owner's OWN per-video values. Pure, deterministic, no I/O.
 *
 * - Every threshold is in LEARNING_DEFAULTS and can be overridden per call; the result echoes the thresholds used.
 * - A video counts only when it is settled (>= minAgeDays) and has >= minViews; others are listed as excluded, with why.
 * - Similar videos only: an arm is compared with the median of the counted videos of its own COHORT (format, length
 *   bucket, audience). Videos without a cohort share the cohort `unspecified`. A cohort needs >= minCohortVideos counted
 *   videos to be a baseline at all; arms are never compared across cohorts.
 * - An arm (pillar, hook style, ...) gets a decision only with >= minVideosPerArm counted videos; else INSUFFICIENT_DATA.
 * - The decision compares the arm's median of ONE raw YouTube metric against its cohort's median. The median is an
 *   internal decision statistic, not a new metric shown as YouTube data (raw values stay listed per video).
 * - Association, never causation: every decision is labelled ASSOCIATION_ONLY with the confounders it cannot rule out.
 * - Exploration: `allocateSlots` always keeps explorationShare of the slots (at least one when there are >= 2 slots)
 *   for arms without a clear result, so a DEPRIORITIZE or INSUFFICIENT_DATA arm is never starved forever.
 * - Missing values are never zero: a video without the metric is excluded (reason METRIC_MISSING).
 * - Any FIXTURE input makes the whole result FIXTURE evidence (never REAL), so a test can never pass for live learning.
 */
export const LEARNING_VERSION = 'wr.learning/2';
export interface LearningConfig {
  /** Raw metric compared (YouTube Analytics column). */
  metric: 'averageViewPercentage' | 'views' | 'engagedViews' | 'averageViewDuration';
  minAgeDays: number;
  minViews: number;
  minVideosPerArm: number;
  /** Relative difference of medians needed for KEEP_MORE / DEPRIORITIZE. Below it: NO_CLEAR_DIFFERENCE. */
  minRelativeDiff: number;
  /** A cohort with fewer counted videos is no baseline (its arms stay INSUFFICIENT_DATA). */
  minCohortVideos: number;
  /** Share of planned slots reserved for exploration (arms without a clear result). */
  explorationShare: number;
}
export const LEARNING_DEFAULTS: Readonly<LearningConfig> = Object.freeze({
  metric: 'averageViewPercentage',
  minAgeDays: 7,
  minViews: 100,
  minVideosPerArm: 3,
  minRelativeDiff: 0.2,
  minCohortVideos: 3,
  explorationShare: 0.2,
});

/** What makes two videos comparable. Topic arms are compared only inside one cohort. */
export interface LearningCohort {
  format: string;
  lengthBucket?: string;
  audience?: string;
}
export interface LearningVideo {
  videoId: string;
  arm: string;
  ageDays: number;
  values: Partial<Record<'views' | 'engagedViews' | 'averageViewPercentage' | 'averageViewDuration', number>>;
  source: 'API' | 'MANUAL_IMPORT' | 'FIXTURE';
  cohort?: LearningCohort;
}
export type ArmDecision = 'KEEP_MORE' | 'DEPRIORITIZE' | 'NO_CLEAR_DIFFERENCE' | 'INSUFFICIENT_DATA';
export const LEARNING_CAVEAT =
  'Association only, not causation: a difference can come from topic, timing, audience mix, recommendation luck or chance. Small samples; a decision changes slot weights only, never a claim about why.';
export interface LearningResult {
  version: typeof LEARNING_VERSION;
  evidence: 'REAL' | 'FIXTURE' | 'NONE';
  interpretation: 'ASSOCIATION_ONLY';
  caveat: string;
  config: Readonly<LearningConfig>;
  /** all counted videos (kept for compatibility; decisions use the cohort baselines) */
  baseline: { counted: number; median: number | null };
  cohorts: Array<{ cohort: string; counted: number; median: number | null; usable: boolean }>;
  arms: Array<{ arm: string; cohort: string; counted: number; median: number | null; relativeDiff: number | null; decision: ArmDecision; reason: string; videos: Array<{ videoId: string; value: number }> }>;
  /** DATA_INELIGIBLE: the caller withheld the values (stale, blocked, revoked or policy-problem store); never a 0 */
  excluded: Array<{ videoId: string; reason: 'NOT_SETTLED' | 'BELOW_MIN_VIEWS' | 'METRIC_MISSING' | 'DATA_INELIGIBLE' }>;
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const r4 = (x: number) => Math.round(x * 10_000) / 10_000;
export const cohortKey = (c: LearningCohort | undefined): string => (c ? [c.format, c.lengthBucket ?? '*', c.audience ?? '*'].join('|') : 'unspecified');

export function learnFromVideos(videos: readonly LearningVideo[], override: Partial<LearningConfig> = {}): LearningResult {
  const config = Object.freeze({ ...LEARNING_DEFAULTS, ...override });
  const excluded: LearningResult['excluded'] = [];
  const counted: Array<{ v: LearningVideo; value: number; cohort: string }> = [];
  for (const v of [...videos].sort((a, b) => a.videoId.localeCompare(b.videoId))) {
    const value = v.values[config.metric];
    const views = v.values.views;
    if (!(v.ageDays >= config.minAgeDays)) excluded.push({ videoId: v.videoId, reason: 'NOT_SETTLED' });
    // missing views are METRIC_MISSING, never "below" a threshold (missing data is never 0)
    else if (typeof views !== 'number' || !Number.isFinite(views)) excluded.push({ videoId: v.videoId, reason: 'METRIC_MISSING' });
    else if (views < config.minViews) excluded.push({ videoId: v.videoId, reason: 'BELOW_MIN_VIEWS' });
    else if (typeof value !== 'number' || !Number.isFinite(value)) excluded.push({ videoId: v.videoId, reason: 'METRIC_MISSING' });
    else counted.push({ v, value, cohort: cohortKey(v.cohort) });
  }
  const cohortNames = [...new Set(videos.map((v) => cohortKey(v.cohort)))].sort();
  const cohorts = cohortNames.map((cohort) => {
    const xs = counted.filter((c) => c.cohort === cohort).map((c) => c.value);
    const m = median(xs);
    return { cohort, counted: xs.length, median: m, usable: xs.length >= config.minCohortVideos && m !== null && m !== 0 };
  });
  const pairs = [...new Set(videos.map((v) => `${cohortKey(v.cohort)}\u0000${v.arm}`))].sort().map((k) => k.split('\u0000') as [string, string]);
  const arms = pairs.map(([cohort, arm]) => {
    const base = cohorts.find((c) => c.cohort === cohort)!;
    const mine = counted.filter((c) => c.v.arm === arm && c.cohort === cohort);
    const m = median(mine.map((c) => c.value));
    const vids = mine.map((c) => ({ videoId: c.v.videoId, value: c.value }));
    if (mine.length < config.minVideosPerArm || m === null || !base.usable || base.median === null) {
      const why = mine.length < config.minVideosPerArm
        ? `${mine.length}/${config.minVideosPerArm} settled videos with >= ${config.minViews} views and ${config.metric} in cohort ${cohort}`
        : `cohort ${cohort} has ${base.counted}/${config.minCohortVideos} comparable videos; no baseline`;
      return { arm, cohort, counted: mine.length, median: m, relativeDiff: null, decision: 'INSUFFICIENT_DATA' as const, reason: why, videos: vids };
    }
    const d = r4((m - base.median) / base.median);
    const decision: ArmDecision = d >= config.minRelativeDiff ? 'KEEP_MORE' : d <= -config.minRelativeDiff ? 'DEPRIORITIZE' : 'NO_CLEAR_DIFFERENCE';
    return { arm, cohort, counted: mine.length, median: m, relativeDiff: d, decision, reason: `associated with median ${config.metric} ${m} vs ${base.median} for similar videos (cohort ${cohort}; ${(d * 100).toFixed(1)}%, threshold ${(config.minRelativeDiff * 100).toFixed(0)}%); association only`, videos: vids };
  });
  const evidence = videos.length === 0 ? 'NONE' : videos.some((v) => v.source === 'FIXTURE') ? 'FIXTURE' : 'REAL';
  return { version: LEARNING_VERSION, evidence, interpretation: 'ASSOCIATION_ONLY', caveat: LEARNING_CAVEAT, config, baseline: { counted: counted.length, median: median(counted.map((c) => c.value)) }, cohorts, arms, excluded };
}

/**
 * Splits `slots` planned videos into exploit and explore. Exploit slots go to KEEP_MORE arms first, then
 * NO_CLEAR_DIFFERENCE; explore slots (explorationShare, at least 1 when slots >= 2) rotate over arms without a clear
 * result (INSUFFICIENT_DATA, NO_CLEAR_DIFFERENCE, DEPRIORITIZE) and any `newArms` the owner wants tried. Deterministic.
 */
export function allocateSlots(r: LearningResult, slots: number, newArms: readonly string[] = [], opts: { cycle?: number } = {}): { exploit: string[]; explore: string[]; note: string } {
  const n = Math.max(0, Math.floor(slots));
  // review finding 6: the share is clamped to [0, 1] (a bad config can never produce negative or extra slots)
  const raw = r.config.explorationShare;
  const share = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : LEARNING_DEFAULTS.explorationShare;
  const explore = n >= 2 ? Math.min(n, Math.max(1, Math.round(n * share))) : 0;
  const exploitN = n - explore;
  // one arm can appear in several cohorts: decide per arm name once (best decision wins for exploit, counts summed for explore)
  const uniq = (xs: string[]) => [...new Set(xs)];
  const counted = new Map<string, number>();
  for (const a of r.arms) counted.set(a.arm, (counted.get(a.arm) ?? 0) + a.counted);
  const keep = uniq(r.arms.filter((a) => a.decision === 'KEEP_MORE').map((a) => a.arm)).sort();
  const neutral = uniq(r.arms.filter((a) => a.decision === 'NO_CLEAR_DIFFERENCE').map((a) => a.arm)).filter((a) => !keep.includes(a)).sort();
  // KEEP_MORE arms get twice the exploit weight of NO_CLEAR_DIFFERENCE arms
  const exploitPool = keep.length ? [...keep, ...keep, ...neutral] : neutral;
  // exploration: new arms first, then the arms with the FEWEST counted videos (the least known), never a KEEP_MORE-only arm
  const known = uniq(r.arms.filter((a) => a.decision !== 'KEEP_MORE').map((a) => a.arm)).filter((a) => !keep.includes(a));
  known.sort((a, b) => (counted.get(a) ?? 0) - (counted.get(b) ?? 0) || a.localeCompare(b));
  const base = uniq([...newArms, ...known]);
  // optional rotation (e.g. the plan's week number) so consecutive plans explore different arms
  const rot = base.length ? ((Math.floor(opts.cycle ?? 0) % base.length) + base.length) % base.length : 0;
  const explorePool = [...base.slice(rot), ...base.slice(0, rot)];
  const fill = (pool: string[], k: number) => (pool.length ? Array.from({ length: k }, (_, i) => pool[i % pool.length]!) : []);
  const exploit = fill(exploitPool, exploitN);
  const exp = fill(explorePool.length ? explorePool : uniq(exploitPool), explore + (exploitPool.length ? 0 : exploitN));
  return { exploit, explore: exp, note: exploitPool.length ? `${exploit.length} exploit / ${exp.length} explore (${Math.round(share * 100)}% exploration)` : `no arm has a usable result yet: all ${exp.length} slots are exploration` };
}

