import { canonicalJson, sha256Hex, type ScoreConfig } from '@wr/contracts';
import type { EvidenceRow } from './importers.ts';

export interface StoredEvidence extends EvidenceRow { evidenceId: string; importId: string | null; contentHash: string; dedupKey: string; createdAt: string }

/** Exact-content hash of a normalized evidence record (dedups byte-different but identical rows). */
export function evidenceContentHash(r: EvidenceRow): string {
  return sha256Hex(canonicalJson({ ...r }));
}
/**
 * Semantic dedup key: same source + canonical URL + kind + claim/metric + observation instant + excerpt = same record.
 * A later snapshot (different observedAt) or a different claim on the same page is a distinct record. Independent
 * sources never collapse into one another.
 */
export function evidenceDedupKey(r: EvidenceRow): string {
  return sha256Hex(canonicalJson({ s: r.sourceId, u: r.url, k: r.kind, ck: r.claimKey, cv: r.claimValue, m: r.metricName, v: r.value, o: r.observedAt, e: sha256Hex(r.excerpt), sup: r.supersedes }));
}

export type FreshnessStatus = 'FRESH' | 'STALE' | 'UNKNOWN';
const BY_OBSERVATION = new Set(['pricing', 'availability', 'affiliate-terms', 'popularity', 'discussion', 'competitor']);
/**
 * Freshness at `asOf`. Time-sensitive kinds (pricing/availability/terms/popularity/discussion/competitor) age from
 * their observation (what we verified and when); other kinds age from their origin publication date. Unknown
 * publication date = UNKNOWN freshness, which is treated as not current. Retrieval date is never a publication date.
 */
export function freshness(e: Pick<EvidenceRow, 'kind' | 'publishedAt' | 'observedAt'>, asOf: string, cfg: ScoreConfig['staleDays']): { status: FreshnessStatus; ageDays: number | null; limitDays: number; basis: 'observedAt' | 'publishedAt' } {
  const byObs = BY_OBSERVATION.has(e.kind);
  const limitDays = e.kind === 'pricing' || e.kind === 'availability' || e.kind === 'affiliate-terms' ? cfg.pricing : e.kind === 'popularity' || e.kind === 'competitor' || e.kind === 'discussion' ? cfg.competitor : cfg.evergreen;
  const t = byObs ? e.observedAt : e.publishedAt;
  if (!t) return { status: 'UNKNOWN', ageDays: null, limitDays, basis: 'publishedAt' };
  const ageDays = Math.round(((Date.parse(asOf) - Date.parse(t)) / 86_400_000) * 100) / 100;
  // A date after the as-of instant (beyond 1 day of clock skew) cannot be "fresh": it is unknown (R2-10).
  if (ageDays < -1) return { status: 'UNKNOWN', ageDays, limitDays, basis: byObs ? 'observedAt' : 'publishedAt' };
  return { status: ageDays > limitDays ? 'STALE' : 'FRESH', ageDays, limitDays, basis: byObs ? 'observedAt' : 'publishedAt' };
}

export interface ClaimAssessment {
  claimKey: string;
  status: 'SUPPORTED' | 'CONFLICT' | 'CHANGED_OVER_TIME' | 'SINGLE_SOURCE';
  currentValue: string | null;
  currentEvidenceIds: string[];
  conflictingEvidenceIds: string[];
  olderEvidenceIds: string[];
  independentSources: number;
  explanation: string;
}

/**
 * Claim support/conflict at `asOf` (only evidence observed <= asOf, corrections applied). Different values observed
 * within `simultaneousHours` of the latest observation = CONFLICT; an older different value = legitimate change over
 * time (older rows kept, marked historical). Syndicated copies (syndicationOf) are not independent corroboration.
 */
export function assessClaims(all: readonly StoredEvidence[], asOf: string, simultaneousHours = 48): ClaimAssessment[] {
  const superseded = new Set(all.map((e) => e.supersedes).filter((x): x is string => !!x));
  const live = all.filter((e) => e.claimKey && e.observedAt <= asOf && !superseded.has(e.evidenceId));
  const byKey = new Map<string, StoredEvidence[]>();
  for (const e of live) (byKey.get(e.claimKey!) ?? byKey.set(e.claimKey!, []).get(e.claimKey!)!).push(e);
  const out: ClaimAssessment[] = [];
  for (const [claimKey, es] of [...byKey.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    es.sort((a, b) => (a.observedAt < b.observedAt ? 1 : a.observedAt > b.observedAt ? -1 : a.evidenceId < b.evidenceId ? -1 : 1));
    const latest = es[0]!;
    const windowStart = Date.parse(latest.observedAt) - simultaneousHours * 3_600_000;
    const recent = es.filter((e) => Date.parse(e.observedAt) >= windowStart);
    const older = es.filter((e) => Date.parse(e.observedAt) < windowStart);
    const values = new Set(recent.map((e) => (e.claimValue ?? '').toLowerCase()));
    const independent = new Set(recent.filter((e) => !e.syndicationOf).map((e) => (e.url ? new URL(e.url).hostname : e.evidenceId))).size;
    let status: ClaimAssessment['status'];
    let current: StoredEvidence[] = recent;
    let conflicting: StoredEvidence[] = [];
    if (values.size > 1) {
      status = 'CONFLICT';
      conflicting = recent;
      current = [];
    } else if (older.some((e) => (e.claimValue ?? '').toLowerCase() !== (latest.claimValue ?? '').toLowerCase())) status = 'CHANGED_OVER_TIME';
    else status = independent >= 2 ? 'SUPPORTED' : 'SINGLE_SOURCE';
    out.push({
      claimKey, status, currentValue: status === 'CONFLICT' ? null : latest.claimValue, currentEvidenceIds: current.map((e) => e.evidenceId),
      conflictingEvidenceIds: conflicting.map((e) => e.evidenceId), olderEvidenceIds: older.map((e) => e.evidenceId), independentSources: independent,
      explanation:
        status === 'CONFLICT'
          ? `different values observed within ${simultaneousHours}h: ${[...values].join(' vs ')}`
          : status === 'CHANGED_OVER_TIME'
            ? `value changed over time; latest ${latest.claimValue ?? 'n/a'} at ${latest.observedAt}`
            : `${independent} independent source(s); syndicated copies not counted`,
    });
  }
  return out;
}
