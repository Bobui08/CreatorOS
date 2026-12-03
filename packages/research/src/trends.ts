import { AppError } from '@wr/contracts';

export interface TrendPointIn { importId: string; seriesKey: string; term: string; geo: string; property: string; category: string; periodStart: string; granularity: string; value: number | null; flag: 'VALUE' | 'LT1' | 'MISSING' }
export interface TrendBatchMeta { importId: string; retrievedAt: string }
export interface TrendConfig { version: 'trend/1'; windowPeriods: number; minCoverage: number; upThreshold: number; downThreshold: number; staleDays: number }
export const DEFAULT_TREND_CONFIG: TrendConfig = { version: 'trend/1', windowPeriods: 4, minCoverage: 0.75, upThreshold: 0.2, downThreshold: -0.2, staleDays: 7 };

export interface TermTrend {
  importId: string;
  seriesKey: string;
  term: string;
  geo: string;
  property: string;
  category: string;
  granularity: string;
  periods: number;
  recentMean: number | null;
  priorMean: number | null;
  growth: number | null;
  direction: 'UP' | 'DOWN' | 'FLAT' | null;
  nullReason: string | null;
  coverage: number;
  lt1Periods: number;
  missingPeriods: number;
  stale: boolean;
  retrievedAt: string;
  /** Relative interest 0..100 inside ONE export only; never absolute volume and never comparable across exports. */
  scale: 'RELATIVE_WITHIN_IMPORT';
}

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/**
 * Growth/direction per term computed only inside its own comparison group (one import/seriesKey). Recent window =
 * last `windowPeriods` periods, prior = the `windowPeriods` before. LT1 (<1) counts as 0 for the mean and is reported;
 * MISSING is excluded and lowers coverage; below `minCoverage` in either window -> no growth (null + reason). A zero
 * prior mean -> null growth (never infinity). No cross-import normalization is ever attempted.
 */
export function computeTrends(points: readonly TrendPointIn[], batches: readonly TrendBatchMeta[], asOf: string, cfg: TrendConfig = DEFAULT_TREND_CONFIG): TermTrend[] {
  if (cfg.windowPeriods < 1 || cfg.minCoverage <= 0 || cfg.minCoverage > 1) throw new AppError('VALIDATION_FAILED', 'invalid trend config');
  const asOfMs = Date.parse(asOf);
  const meta = new Map(batches.map((b) => [b.importId, b]));
  const groups = new Map<string, TrendPointIn[]>();
  for (const p of points) {
    if (p.periodStart > asOf.slice(0, 10)) continue; // no look-ahead
    const k = `${p.importId}\u0000${p.term}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
  }
  const out: TermTrend[] = [];
  for (const [, ps] of [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    ps.sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1));
    const f = ps[0]!;
    const m = meta.get(f.importId);
    const retrievedAt = m?.retrievedAt ?? '';
    const stale = !m || !(Date.parse(retrievedAt) >= asOfMs - cfg.staleDays * 86_400_000);
    const w = cfg.windowPeriods;
    const recent = ps.slice(-w);
    const prior = ps.slice(-2 * w, -w);
    const mean = (xs: TrendPointIn[]) => {
      const known = xs.filter((x) => x.flag !== 'MISSING');
      return { cov: xs.length === 0 ? 0 : known.length / w, mean: known.length === 0 ? null : known.reduce((a, x) => a + (x.value ?? 0), 0) / known.length };
    };
    const R = mean(recent);
    const P = mean(prior);
    let growth: number | null = null;
    let nullReason: string | null = null;
    if (ps.length < 2 * w) nullReason = `SHORT_WINDOW:${ps.length}<${2 * w}`;
    else if (R.cov < cfg.minCoverage || P.cov < cfg.minCoverage) nullReason = 'LOW_COVERAGE';
    else if (P.mean === null || P.mean === 0) nullReason = 'ZERO_PRIOR_BASELINE';
    else growth = r4((R.mean! - P.mean) / P.mean);
    out.push({
      importId: f.importId, seriesKey: f.seriesKey, term: f.term, geo: f.geo, property: f.property, category: f.category, granularity: f.granularity, periods: ps.length,
      recentMean: R.mean === null ? null : r4(R.mean), priorMean: P.mean === null ? null : r4(P.mean), growth,
      direction: growth === null ? null : growth >= cfg.upThreshold ? 'UP' : growth <= cfg.downThreshold ? 'DOWN' : 'FLAT', nullReason,
      coverage: r4(ps.filter((x) => x.flag !== 'MISSING').length / ps.length), lt1Periods: ps.filter((x) => x.flag === 'LT1').length,
      missingPeriods: ps.filter((x) => x.flag === 'MISSING').length, stale, retrievedAt, scale: 'RELATIVE_WITHIN_IMPORT',
    });
  }
  return out;
}

/** Guard used by any caller that wants to put two terms on one chart: allowed only inside one import. */
export function assertComparable(a: Pick<TermTrend, 'importId' | 'seriesKey'>, b: Pick<TermTrend, 'importId' | 'seriesKey'>): void {
  if (a.importId !== b.importId || a.seriesKey !== b.seriesKey) throw new AppError('VALIDATION_FAILED', 'trend series from different exports are not on a common scale and cannot be compared');
}
