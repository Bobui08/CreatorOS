import { AppError, canonicalJson, sha256Hex, OutlierConfigSchema, type OutlierConfig } from '@wr/contracts';

/** Minimal observation shape the engine needs (DB rows and fixtures both map to this). */
export interface Obs {
  obsId: string;
  videoId: string;
  competitorId: string;
  format: 'short' | 'long' | 'unknown';
  publishedAt: string;
  observedAt: string;
  views: number | null;
  viewsStatus: 'VISIBLE' | 'ROUNDED' | 'HIDDEN' | 'UNKNOWN';
  supersedes: string | null;
  /** Bitemporal guard for corrections: when the correction became known (commit time). Null = known at observedAt. */
  knownAt?: string | null;
}

export type Confidence = 'HIGH' | 'EXPLORATORY' | 'INSUFFICIENT';
export interface Exclusion { videoId: string; obsId: string | null; reason: string }
export interface OutlierResult {
  videoId: string;
  competitorId: string;
  format: Obs['format'];
  obsId: string | null;
  ageDays: number | null;
  ageBand: string | null;
  views: number | null;
  velocity: number | null;
  baselineMedian: number | null;
  ratio: number | null;
  ratioNullReason: string | null;
  peerCount: number;
  peerVideoIds: string[];
  excludedPeers: Exclusion[];
  confidence: Confidence;
  isCandidateOutlier: boolean;
  roundedInputs: boolean;
}
export interface OutlierRun {
  algorithm: 'outlier/1';
  config: OutlierConfig;
  cutoff: string;
  inputDigest: string;
  results: OutlierResult[];
  excluded: Exclusion[];
  counts: { videos: number; scored: number; candidateOutliers: number; insufficient: number; excluded: number };
}

const DAY = 86_400_000;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** Exact median (even n: mean of the two middle values). Empty -> null. */
export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Age band label for ageDays: bands are [lo, hi) — lower bound inclusive, upper exclusive; hi null = open. */
export function ageBand(ageDays: number, bands: OutlierConfig['ageBands']): string | null {
  for (const [lo, hi] of bands) if (ageDays >= lo && (hi === null || ageDays < hi)) return `${lo}-${hi ?? 'inf'}`;
  return null;
}

/**
 * Choose, per video, the single observation valid at `cutoff`: latest observedAt <= cutoff; a correction (supersedes)
 * replaces the row it corrects only if the correction was known (knownAt) by the cutoff. No look-ahead: anything observed
 * after the cutoff is invisible.
 */
export function asOfObservations(all: readonly Obs[], cutoff: string): { chosen: Map<string, Obs>; excluded: Exclusion[] } {
  const excluded: Exclusion[] = [];
  const visible = all.filter((o) => {
    if (o.observedAt > cutoff) {
      excluded.push({ videoId: o.videoId, obsId: o.obsId, reason: 'OBSERVED_AFTER_CUTOFF' });
      return false;
    }
    if (o.supersedes && o.knownAt && o.knownAt > cutoff) {
      excluded.push({ videoId: o.videoId, obsId: o.obsId, reason: 'CORRECTION_KNOWN_AFTER_CUTOFF' });
      return false;
    }
    return true;
  });
  const superseded = new Set(visible.map((o) => o.supersedes).filter((x): x is string => !!x));
  const chosen = new Map<string, Obs>();
  for (const o of visible) {
    if (superseded.has(o.obsId)) {
      excluded.push({ videoId: o.videoId, obsId: o.obsId, reason: 'SUPERSEDED_BY_CORRECTION' });
      continue;
    }
    const cur = chosen.get(o.videoId);
    if (!cur || o.observedAt > cur.observedAt || (o.observedAt === cur.observedAt && o.obsId > cur.obsId)) chosen.set(o.videoId, o);
  }
  return { chosen, excluded };
}

/**
 * Deterministic, versioned outlier engine (A2 S4). For each target video: lifetime-average velocity = views/ageDays at
 * its as-of observation; baseline = median velocity of qualifying peers (same competitor channel, same known format,
 * same age band, metric visible, age >= minAgeDays, not the target, one observation per video). ratio = velocity /
 * baseline when baseline > 0. n < minPeers -> no ranked ratio. Not causality, not viral probability.
 */
export function runOutliers(observations: readonly Obs[], cutoff: string, cfgIn: OutlierConfig): OutlierRun {
  const cfg = OutlierConfigSchema.parse(cfgIn);
  if (cfg.highConfidencePeers < cfg.minPeers) throw new AppError('VALIDATION_FAILED', 'highConfidencePeers must be >= minPeers');
  const cutMs = Date.parse(cutoff);
  if (!Number.isFinite(cutMs)) throw new AppError('VALIDATION_FAILED', 'cutoff must be an ISO instant');
  const { chosen, excluded } = asOfObservations(observations, cutoff);
  type E = { o: Obs; ageDays: number | null; band: string | null; velocity: number | null; reason: string | null };
  const evals: E[] = [];
  for (const o of [...chosen.values()].sort((a, b) => (a.videoId < b.videoId ? -1 : a.videoId > b.videoId ? 1 : 0))) {
    const age = (Date.parse(o.observedAt) - Date.parse(o.publishedAt)) / DAY;
    let reason: string | null = null;
    if (!Number.isFinite(age)) reason = 'BAD_DATES';
    else if (Date.parse(o.publishedAt) > cutMs) reason = 'PUBLISHED_AFTER_CUTOFF';
    else if (age <= 0) reason = 'NONPOSITIVE_AGE';
    else if (age < cfg.minAgeDays) reason = 'EARLY_VOLATILITY_AGE_BELOW_MIN';
    else if (o.format === 'unknown') reason = 'FORMAT_UNKNOWN';
    else if (o.views === null || o.viewsStatus === 'HIDDEN' || o.viewsStatus === 'UNKNOWN') reason = 'METRIC_UNAVAILABLE';
    const band = Number.isFinite(age) && age > 0 ? ageBand(age, cfg.ageBands) : null;
    if (!reason && band === null) reason = 'AGE_OUTSIDE_BANDS';
    evals.push({ o, ageDays: Number.isFinite(age) ? r6(age) : null, band, velocity: !reason ? r6(o.views! / age) : null, reason });
  }
  const results: OutlierResult[] = [];
  for (const t of evals) {
    const peers: E[] = [];
    const exPeers: Exclusion[] = [];
    for (const p of evals) {
      if (p.o.videoId === t.o.videoId || p.o.competitorId !== t.o.competitorId) continue;
      if (p.reason) exPeers.push({ videoId: p.o.videoId, obsId: p.o.obsId, reason: p.reason });
      else if (p.o.format !== t.o.format) exPeers.push({ videoId: p.o.videoId, obsId: p.o.obsId, reason: 'FORMAT_MISMATCH' });
      else if (p.band !== t.band) exPeers.push({ videoId: p.o.videoId, obsId: p.o.obsId, reason: 'AGE_BAND_MISMATCH' });
      else peers.push(p);
    }
    const n = peers.length;
    const med = median(peers.map((p) => p.velocity!));
    let ratio: number | null = null;
    let nullReason: string | null = null;
    if (t.reason) nullReason = `TARGET_INELIGIBLE:${t.reason}`;
    else if (n < cfg.minPeers) nullReason = `INSUFFICIENT_PEERS:${n}<${cfg.minPeers}`;
    else if (med === null || med <= 0) nullReason = 'ZERO_OR_UNDEFINED_BASELINE';
    else ratio = r6(t.velocity! / med);
    const confidence: Confidence = ratio === null ? 'INSUFFICIENT' : n >= cfg.highConfidencePeers ? 'HIGH' : 'EXPLORATORY';
    results.push({
      videoId: t.o.videoId, competitorId: t.o.competitorId, format: t.o.format, obsId: t.o.obsId, ageDays: t.ageDays, ageBand: t.band, views: t.o.views,
      velocity: t.velocity, baselineMedian: med === null ? null : r6(med), ratio, ratioNullReason: nullReason, peerCount: n,
      peerVideoIds: peers.map((p) => p.o.videoId), excludedPeers: exPeers, confidence,
      isCandidateOutlier: ratio !== null && ratio >= cfg.outlierRatio,
      roundedInputs: t.o.viewsStatus === 'ROUNDED' || peers.some((p) => p.o.viewsStatus === 'ROUNDED'),
    });
  }
  // Deterministic order: ratio desc (nulls last), then videoId.
  results.sort((a, b) => (a.ratio === b.ratio ? (a.videoId < b.videoId ? -1 : 1) : a.ratio === null ? 1 : b.ratio === null ? -1 : b.ratio - a.ratio));
  const inputDigest = sha256Hex(canonicalJson([...observations].map((o) => ({ ...o })).sort((a, b) => (a.obsId < b.obsId ? -1 : 1))));
  return {
    algorithm: 'outlier/1', config: cfg, cutoff, inputDigest, results, excluded,
    counts: { videos: results.length, scored: results.filter((r) => r.ratio !== null).length, candidateOutliers: results.filter((r) => r.isCandidateOutlier).length, insufficient: results.filter((r) => r.ratio === null).length, excluded: excluded.length },
  };
}

/** Sensitivity: rerun with each threshold/band variant and report how the candidate set changes. */
export function outlierSensitivity(observations: readonly Obs[], cutoff: string, base: OutlierConfig) {
  const variants: { name: string; cfg: OutlierConfig }[] = [
    { name: 'base', cfg: base },
    { name: 'ratio>=2', cfg: { ...base, outlierRatio: 2 } },
    { name: 'ratio>=5', cfg: { ...base, outlierRatio: 5 } },
    { name: 'minPeers=10', cfg: { ...base, minPeers: 10, highConfidencePeers: Math.max(10, base.highConfidencePeers) } },
    { name: 'single-band', cfg: { ...base, ageBands: [[base.minAgeDays, null]] } },
  ];
  return variants.map((v) => {
    const r = runOutliers(observations, cutoff, v.cfg);
    return { name: v.name, candidateOutliers: r.results.filter((x) => x.isCandidateOutlier).map((x) => x.videoId), scored: r.counts.scored };
  });
}
