import { describe, it, expect } from 'vitest';
import { LEARNING_DEFAULTS, learnFromVideos, type LearningVideo } from '../src/index.ts';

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
    const r = learnFromVideos([v('n1', 'x', 70, { ageDays: 2 }), v('n2', 'x', 70, { values: { views: 12, averageViewPercentage: 70 } }), v('n3', 'x', undefined), v('ok', 'x', 70)]);
    expect(r.excluded).toEqual([{ videoId: 'n1', reason: 'NOT_SETTLED' }, { videoId: 'n2', reason: 'BELOW_MIN_VIEWS' }, { videoId: 'n3', reason: 'METRIC_MISSING' }]);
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
