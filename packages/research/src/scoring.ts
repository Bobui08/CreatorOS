import { ScoreConfigSchema, SCORE_COMPONENTS, type CandidateBody, type ScoreConfig, type ScoreResult } from '@wr/contracts';
import { similarity } from './text.ts';

export interface EvidenceState { exists: boolean; stale: boolean; conflicted: boolean }
export interface ScoreInput { candidateId: string; revision: number; body: CandidateBody }

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** Titles/angles that assert first-hand results need test evidence; otherwise conditional wording + demo. */
const RESULT_CLAIM = /\b(i tested|we tested|tested|results|proven|guaranteed|saved me|i saved|will save you|made \$|earn \$)\b/i;

/**
 * Transparent weighted score (A2 S6). observed = Σ(w·s)/Σw over KNOWN components; coverage = Σw_known/100;
 * conservative = Σ(w·s)/100 (unknowns contribute no positive evidence and are not stored as 0). Holds apply
 * irrespective of score. Same body + evidence states + config => same result. Not a viral probability.
 */
export function scoreCandidate(c: ScoreInput, cfgIn: ScoreConfig, ev: (id: string) => EvidenceState, others: readonly ScoreInput[] = []): ScoreResult {
  const cfg = ScoreConfigSchema.parse(cfgIn);
  const b = c.body;
  const comps = SCORE_COMPONENTS.map((key) => {
    const x = b.components[key];
    const w = cfg.weights[key];
    return { key, weight: w, score: x.score, basis: x.basis, contribution: x.score === null ? null : r4((w * x.score) / 100), evidenceIds: x.evidenceIds };
  });
  const known = comps.filter((x) => x.score !== null);
  const knownW = known.reduce((a, x) => a + x.weight, 0);
  const sum = known.reduce((a, x) => a + x.weight * x.score!, 0);
  const coverage = r4(knownW / 100);
  const observed = knownW === 0 ? null : r4(sum / knownW);
  const conservative = knownW === 0 ? null : r4(sum / 100);

  const holds: string[] = [];
  const stale = new Set<string>();
  const conflicted = new Set<string>();
  const allIds = new Set<string>([...comps.flatMap((x) => x.evidenceIds), ...b.claims.flatMap((x) => x.evidenceIds)]);
  for (const id of [...allIds].sort()) {
    const s = ev(id);
    if (!s.exists) holds.push(`EVIDENCE_NOT_FOUND:${id}`);
    if (s.stale) stale.add(id);
    if (s.conflicted) conflicted.add(id);
  }
  if (b.components.demand.score === null) holds.push('DEMAND_EVIDENCE_MISSING');
  for (const x of comps) if (x.basis === 'MEASURED' && x.evidenceIds.length === 0) holds.push(`MEASURED_WITHOUT_EVIDENCE:${x.key}`);
  for (const cl of b.claims.filter((x) => x.essential)) {
    if (cl.status !== 'EVIDENCED' || cl.evidenceIds.length === 0) holds.push(`ESSENTIAL_CLAIM_UNVERIFIED:${cl.text.slice(0, 60)}`);
    else {
      if (cl.evidenceIds.some((id) => ev(id).conflicted)) holds.push(`CLAIM_CONFLICT:${cl.text.slice(0, 60)}`);
      if (cl.evidenceIds.every((id) => ev(id).stale)) holds.push(`STALE_EVIDENCE:${cl.text.slice(0, 60)}`);
    }
  }
  if (b.requiredDemo.needed && b.requiredDemo.available !== 'YES') holds.push('DEMO_REQUIRED_UNAVAILABLE');
  if ((RESULT_CLAIM.test(b.title) || RESULT_CLAIM.test(b.angle)) && b.requiredDemo.available !== 'YES') holds.push('UNSUPPORTED_RESULT_CLAIM');
  for (const x of b.blockers) holds.push(`BLOCKER:${x.slice(0, 80)}`);

  const nearDuplicates = others
    .filter((o) => o.candidateId !== c.candidateId)
    .map((o) => ({ candidateId: o.candidateId, similarity: Math.max(similarity(b.title, o.body.title), similarity(`${b.title} ${b.angle}`, `${o.body.title} ${o.body.angle}`)) }))
    .filter((x) => x.similarity >= cfg.similarityThreshold)
    .sort((a, b2) => b2.similarity - a.similarity || (a.candidateId < b2.candidateId ? -1 : 1));

  let priority: ScoreResult['priority'];
  if (knownW === 0) priority = 'NO_SCORE';
  else if (holds.length) priority = 'HOLD';
  else if (conservative! >= cfg.highPriority.conservativeMin && coverage >= cfg.highPriority.coverageMin) priority = 'HIGH_PRIORITY';
  else if (conservative! >= cfg.researchMoreMin || coverage < cfg.highPriority.coverageMin) priority = 'RESEARCH_MORE'; // incomplete evidence -> research more (spec §6), never LOW_PRIORITY
  else priority = 'LOW_PRIORITY';

  const measuredW = known.filter((x) => x.basis === 'MEASURED').reduce((a, x) => a + x.weight, 0);
  const confidence: ScoreResult['confidence'] =
    knownW === 0 ? 'NONE' : coverage >= 0.8 && stale.size === 0 && conflicted.size === 0 && measuredW >= 40 ? 'HIGH' : coverage >= 0.6 && conflicted.size === 0 ? 'MEDIUM' : 'LOW';

  const unknown = comps.filter((x) => x.score === null).map((x) => x.key);
  const explanation = [
    `config ${cfg.version}; conservative ${conservative ?? 'n/a'} (Σw·s/100), observed ${observed ?? 'n/a'} over known weight ${knownW}/100 (coverage ${Math.round(coverage * 100)}%).`,
    unknown.length ? `Unknown (no positive evidence, not zero): ${unknown.join(', ')}.` : 'All components known.',
    `Editorial judgments: ${comps.filter((x) => x.basis === 'EDITORIAL_JUDGMENT').map((x) => x.key).join(', ') || 'none'}.`,
    holds.length ? `HOLD: ${holds.join('; ')}.` : 'No holds.',
    'Score ranks research priority; it is not a probability of views or virality.',
  ].join(' ').slice(0, 2000);

  return {
    candidateId: c.candidateId, revision: c.revision, configVersion: cfg.version, observedScore: observed, conservativeScore: conservative, coverage, confidence, priority,
    holdReasons: holds.map((h) => h.slice(0, 200)), components: comps.map(({ key, weight, score, basis, contribution }) => ({ key, weight, score, basis, contribution })),
    nearDuplicates, staleEvidence: [...stale], conflictedEvidence: [...conflicted], explanation,
  };
}

/** Deterministic ranking: conservative desc (null last), then observed desc, then candidateId asc. */
export function rankScores(rs: readonly ScoreResult[]): ScoreResult[] {
  const k = (x: number | null) => (x === null ? -1 : x);
  return [...rs].sort((a, b) => k(b.conservativeScore) - k(a.conservativeScore) || k(b.observedScore) - k(a.observedScore) || (a.candidateId < b.candidateId ? -1 : a.candidateId > b.candidateId ? 1 : 0));
}
