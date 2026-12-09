import { describe, it, expect } from 'vitest';
import { LEARNING_DEFAULTS, allocateSlots, learnFromVideos, type LearningVideo } from '../src/index.ts';

const v = (videoId: string, arm: string, avp: number | undefined, o: Partial<LearningVideo> = {}): LearningVideo => ({ videoId, arm, ageDays: 10, values: { views: 500, ...(avp === undefined ? {} : { averageViewPercentage: avp }) }, source: 'FIXTURE', ...o });

describe('A6 S5 learning rules (FIXTURE inputs: validates the engine, never live learning)', () => {
  it('no videos: evidence NONE, no decisions', () => {
    const r = learnFromVideos([]);
    expect(r).toMatchObject({ evidence: 'NONE', arms: [], baseline: { counted: 0, median: null } });
  });

  it('decides per arm against the median of all counted videos, with the thresholds echoed; fixture stays FIXTURE', () => {
    const vids = [v('a1', 'tools', 80), v('a2', 'tools', 90), v('a3', 'tools', 85), v('b1', 'workflow', 40), v('b2', 'workflow', 45), v('b3', 'workflow', 50), v('c1', 'auto', 62), v('c2', 'auto', 66), v('c3', 'auto', 64)];
    const r = learnFromVideos(vids);
    expect(r.evidence).toBe('FIXTURE');
    expect(r.config).toEqual(LEARNING_DEFAULTS);
    expect(r.baseline).toEqual({ counted: 9, median: 64 });
    const by = Object.fromEntries(r.arms.map((a) => [a.arm, a.decision]));
    expect(by).toEqual({ tools: 'KEEP_MORE', workflow: 'DEPRIORITIZE', auto: 'NO_CLEAR_DIFFERENCE' });
    expect(r.arms.find((a) => a.arm === 'tools')!.videos.map((x) => x.value)).toEqual([80, 90, 85]);
  });

  it('unsettled, low-view and missing-metric videos are excluded with a reason (never counted as zero)', () => {
    const r = learnFromVideos([v('n1', 'x', 70, { ageDays: 2 }), v('n2', 'x', 70, { values: { views: 12, averageViewPercentage: 70 } }), v('n3', 'x', undefined), v('n4', 'x', 70, { values: { averageViewPercentage: 70 } }), v('ok', 'x', 70)]);
    expect(r.excluded).toEqual([{ videoId: 'n1', reason: 'NOT_SETTLED' }, { videoId: 'n2', reason: 'BELOW_MIN_VIEWS' }, { videoId: 'n3', reason: 'METRIC_MISSING' }, { videoId: 'n4', reason: 'METRIC_MISSING' }]);
    expect(r.arms[0]).toMatchObject({ arm: 'x', counted: 1, decision: 'INSUFFICIENT_DATA' });
  });

  it('thresholds are configurable and REAL evidence needs every input to be real', () => {
    const real = [v('a', 'p', 60, { source: 'API' }), v('b', 'p', 61, { source: 'API' }), v('c', 'q', 40, { source: 'MANUAL_IMPORT' })];
    const r = learnFromVideos(real, { minVideosPerArm: 1, minRelativeDiff: 0.1 });
    expect(r.evidence).toBe('REAL');
    expect(r.config.minVideosPerArm).toBe(1);
    expect(r.arms.map((a) => a.decision)).toEqual(['NO_CLEAR_DIFFERENCE', 'DEPRIORITIZE']);
  });
});

describe('A6 §8 learning hardening: similar videos only, exploration slots, association not causation', () => {
  const c = (format: string) => ({ cohort: { format, lengthBucket: '30-60s', audience: 'us-office' } });
  it('arms are compared only with videos of the same cohort; a thin cohort is no baseline', () => {
    const vids = [
      v('s1', 'tools', 80, c('short')), v('s2', 'tools', 82, c('short')), v('s3', 'tools', 81, c('short')),
      v('s4', 'workflow', 40, c('short')), v('s5', 'workflow', 42, c('short')), v('s6', 'workflow', 44, c('short')),
      // long videos have a far lower average view percentage; mixing them would make every short arm look good
      v('l1', 'tools', 30, c('long')), v('l2', 'tools', 28, c('long')),
    ];
    const r = learnFromVideos(vids);
    expect(r.cohorts.map((x) => [x.cohort, x.counted, x.usable])).toEqual([['long|30-60s|us-office', 2, false], ['short|30-60s|us-office', 6, true]]);
    const short = r.arms.filter((a) => a.cohort.startsWith('short'));
    expect(Object.fromEntries(short.map((a) => [a.arm, a.decision]))).toEqual({ tools: 'KEEP_MORE', workflow: 'DEPRIORITIZE' });
    const long = r.arms.find((a) => a.cohort.startsWith('long'))!;
    expect(long).toMatchObject({ decision: 'INSUFFICIENT_DATA' });
    expect(long.reason).toMatch(/2\/3 settled videos/);
  });

  it('decisions are association only, with the caveat; no causal wording', () => {
    const r = learnFromVideos([v('a1', 'tools', 80), v('a2', 'tools', 90), v('a3', 'tools', 85), v('b1', 'x', 40), v('b2', 'x', 45), v('b3', 'x', 50)]);
    expect(r.interpretation).toBe('ASSOCIATION_ONLY');
    expect(r.caveat).toMatch(/not causation/);
    const text = JSON.stringify(r.arms.map((a) => a.reason));
    expect(text).toMatch(/associated with/);
    expect(text).not.toMatch(/\b(causes?|because|drives?|leads to)\b/i);
  });

  it('exploration slots: always kept (>= 1 of 2+), never starve a weak or new arm; no data means all exploration', () => {
    const vids = [v('a1', 'tools', 80), v('a2', 'tools', 90), v('a3', 'tools', 85), v('b1', 'weak', 40), v('b2', 'weak', 45), v('b3', 'weak', 50)];
    const r = learnFromVideos(vids);
    const a = allocateSlots(r, 10, ['new-pillar']);
    expect(a.exploit.length + a.explore.length).toBe(10);
    expect(a.explore.length).toBe(2);
    expect(a.explore).toEqual(['new-pillar', 'weak']);
    expect(a.exploit.every((x) => x === 'tools')).toBe(true);
    expect(allocateSlots(r, 2).explore).toHaveLength(1);
    const none = allocateSlots(learnFromVideos([v('n', 'x', 70, { ageDays: 1 })]), 4, ['p1', 'p2']);
    expect(none.exploit).toEqual([]);
    expect(none.explore).toEqual(['p1', 'p2', 'x', 'p1']);
    expect(none.note).toMatch(/all 4 slots are exploration/);
  });

  it('review finding 6: arms deduped across cohorts, KEEP_MORE weighted over neutral, least-known explored first, rotation, share clamped', () => {
    const r = learnFromVideos([v('a1', 'tools', 80), v('a2', 'tools', 90), v('a3', 'tools', 85), v('b1', 'weak', 40), v('b2', 'weak', 45), v('b3', 'weak', 50)]);
    const dup = { ...r, arms: [...r.arms, ...r.arms.map((a) => ({ ...a, cohort: 'other' }))] };
    const d = allocateSlots(dup, 10, ['p-new', 'p-new']);
    expect(d.explore).toEqual(['p-new', 'weak']);
    const keepVsNeutral = { ...r, arms: [{ ...r.arms[0]!, arm: 'k', decision: 'KEEP_MORE' as const }, { ...r.arms[0]!, arm: 'n', decision: 'NO_CLEAR_DIFFERENCE' as const }] };
    const kn = allocateSlots(keepVsNeutral, 7);
    expect(kn.exploit.filter((x) => x === 'k').length).toBeGreaterThan(kn.exploit.filter((x) => x === 'n').length);
    const fewFirst = { ...r, arms: [{ ...r.arms[0]!, arm: 'many', decision: 'NO_CLEAR_DIFFERENCE' as const, counted: 9 }, { ...r.arms[0]!, arm: 'few', decision: 'INSUFFICIENT_DATA' as const, counted: 1 }] };
    expect(allocateSlots(fewFirst, 10).explore[0]).toBe('few');
    expect(allocateSlots(fewFirst, 10, [], { cycle: 1 }).explore[0]).toBe('many');
    for (const bad of [-1, 5, Number.NaN]) {
      const a = allocateSlots({ ...r, config: { ...r.config, explorationShare: bad } }, 6);
      expect(a.exploit.length + a.explore.length).toBe(6);
      expect(a.explore.length).toBeGreaterThanOrEqual(1);
    }
  });
});
