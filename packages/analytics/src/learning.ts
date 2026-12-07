/**
 * WR-01.A6 S5: transparent feedback-loop rules over the owner's OWN per-video values. Pure, deterministic, no I/O.
 *
 * - Every threshold is in LEARNING_DEFAULTS and can be overridden per call; the result echoes the thresholds used.
 * - A video counts only when it is settled (>= minAgeDays) and has >= minViews; others are listed as excluded, with why.
 * - An arm (pillar, hook style, ...) gets a decision only with >= minVideosPerArm counted videos; else INSUFFICIENT_DATA.
 * - The decision compares the arm's median of ONE raw YouTube metric against the median of all counted videos. The
 *   median is an internal decision statistic, not a new metric shown as YouTube data (raw values stay listed per video).
 * - Missing values are never zero: a video without the metric is excluded (reason METRIC_MISSING).
 * - Any FIXTURE input makes the whole result FIXTURE evidence (never REAL), so a test can never pass for live learning.
 */
export const LEARNING_VERSION = 'wr.learning/1';
export interface LearningConfig {
  /** Raw metric compared (YouTube Analytics column). */
  metric: 'averageViewPercentage' | 'views' | 'engagedViews' | 'averageViewDuration';
  minAgeDays: number;
  minViews: number;
  minVideosPerArm: number;
  /** Relative difference of medians needed for KEEP_MORE / DEPRIORITIZE. Below it: NO_CLEAR_DIFFERENCE. */
  minRelativeDiff: number;
}
export const LEARNING_DEFAULTS: Readonly<LearningConfig> = Object.freeze({
  metric: 'averageViewPercentage',
  minAgeDays: 7,
  minViews: 100,
  minVideosPerArm: 3,
  minRelativeDiff: 0.2,
});

export interface LearningVideo {
  videoId: string;
  arm: string;
  ageDays: number;
  values: Partial<Record<'views' | 'engagedViews' | 'averageViewPercentage' | 'averageViewDuration', number>>;
  source: 'API' | 'MANUAL_IMPORT' | 'FIXTURE';
}
export type ArmDecision = 'KEEP_MORE' | 'DEPRIORITIZE' | 'NO_CLEAR_DIFFERENCE' | 'INSUFFICIENT_DATA';
export interface LearningResult {
  version: typeof LEARNING_VERSION;
  evidence: 'REAL' | 'FIXTURE' | 'NONE';
  config: Readonly<LearningConfig>;
  baseline: { counted: number; median: number | null };
  arms: Array<{ arm: string; counted: number; median: number | null; relativeDiff: number | null; decision: ArmDecision; reason: string; videos: Array<{ videoId: string; value: number }> }>;
  excluded: Array<{ videoId: string; reason: 'NOT_SETTLED' | 'BELOW_MIN_VIEWS' | 'METRIC_MISSING' }>;
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const r4 = (x: number) => Math.round(x * 10_000) / 10_000;

export function learnFromVideos(videos: readonly LearningVideo[], override: Partial<LearningConfig> = {}): LearningResult {
  const config = Object.freeze({ ...LEARNING_DEFAULTS, ...override });
  const excluded: LearningResult['excluded'] = [];
  const counted: Array<{ v: LearningVideo; value: number }> = [];
  for (const v of [...videos].sort((a, b) => a.videoId.localeCompare(b.videoId))) {
    const value = v.values[config.metric];
    const views = v.values.views;
    if (!(v.ageDays >= config.minAgeDays)) excluded.push({ videoId: v.videoId, reason: 'NOT_SETTLED' });
    else if (typeof views !== 'number' || views < config.minViews) excluded.push({ videoId: v.videoId, reason: 'BELOW_MIN_VIEWS' });
    else if (typeof value !== 'number' || !Number.isFinite(value)) excluded.push({ videoId: v.videoId, reason: 'METRIC_MISSING' });
    else counted.push({ v, value });
  }
  const base = median(counted.map((c) => c.value));
  const armNames = [...new Set(videos.map((v) => v.arm))].sort();
  const arms = armNames.map((arm) => {
    const mine = counted.filter((c) => c.v.arm === arm);
    const m = median(mine.map((c) => c.value));
    const vids = mine.map((c) => ({ videoId: c.v.videoId, value: c.value }));
    if (mine.length < config.minVideosPerArm || m === null || base === null || base === 0) {
      return { arm, counted: mine.length, median: m, relativeDiff: null, decision: 'INSUFFICIENT_DATA' as const, reason: `${mine.length}/${config.minVideosPerArm} settled videos with >= ${config.minViews} views and ${config.metric}`, videos: vids };
    }
    const d = r4((m - base) / base);
    const decision: ArmDecision = d >= config.minRelativeDiff ? 'KEEP_MORE' : d <= -config.minRelativeDiff ? 'DEPRIORITIZE' : 'NO_CLEAR_DIFFERENCE';
    return { arm, counted: mine.length, median: m, relativeDiff: d, decision, reason: `median ${config.metric} ${m} vs all ${base} (${(d * 100).toFixed(1)}%, threshold ${(config.minRelativeDiff * 100).toFixed(0)}%)`, videos: vids };
  });
  const evidence = videos.length === 0 ? 'NONE' : videos.some((v) => v.source === 'FIXTURE') ? 'FIXTURE' : 'REAL';
  return { version: LEARNING_VERSION, evidence, config, baseline: { counted: counted.length, median: base }, arms, excluded };
}
