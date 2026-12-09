// A7 P0-5: post-render automated creative QA (pure parts): log parsers, contact-sheet times, verdict rules.
import { describe, expect, it } from 'vitest';
import { compileScene, contactSheetTimes, parseFrameStats, parseSceneChanges, postRenderCreativeQa, postRenderFailures } from '../src/index.ts';

const bundle = () => {
  const shot = (type: string, icons: string[] = []) => ({ at: 0, type, heading: 'Heading', words: ['Two', 'words'], items: type === 'checklist' ? ['One', 'Two'] : [], icons, strike: false, camera: 'push_in', illustration: false });
  const kinds = [shot('hook_result', ['pc']), shot('icon_scene', ['cloud', 'coin']), shot('checklist'), shot('endcard')];
  const beats = [0, 9, 18, 27].map((t, i) => ({ id: `b${i + 1}`, startSec: t, endSec: t + 9, purpose: 'explain', visual: 'v', motion: 'm', transition: 'cut', narration: 'n', caption: 'c', assets: [], sfx: [], shots: [kinds[i]!] }));
  return {
    schemaVersion: 'wr.creative-bundle/1', title: 'T', hook: { text: 'H', startSec: 0, endSec: 3 }, audienceHypothesis: 'A', claims: [], claimsDemonstration: false,
    voice: { speaker: 'am_michael', lines: beats.map((b) => ({ beatId: b.id, text: 'A short line here.' })) }, beats, music: { style: 'calm', gain: 0.3 }, safeZones: { topPx: 220, bottomPx: 420, sidePx: 60 }, cta: 'C', disclosures: [], assets: [],
  } as never;
};
const MV = { b1: 1.6, b2: 1.6, b3: 1.6, b4: 1.6 };
const isMid = (why: string) => why.endsWith('(mid)');

describe('post-render creative QA (A7 P0-5)', () => {
  it('parses ffmpeg scene cuts (merged within 0.5 s) and per-frame luma stats', () => {
    expect(parseSceneChanges('pts_time:1.0 x\npts_time:1.25 y\npts_time:3.5 z')).toEqual([1, 3.5]);
    const log = [
      '[Parsed_metadata_2 @ 0001] frame:0    pts:1536    pts_time:0.1', '[Parsed_metadata_2 @ 0001] lavfi.signalstats.YMIN=35', '[Parsed_metadata_2 @ 0001] lavfi.signalstats.YAVG=184.666',
      '[Parsed_metadata_2 @ 0001] lavfi.signalstats.YMAX=237', '[Parsed_metadata_2 @ 0001] frame:1    pts:46080   pts_time:3', '[Parsed_metadata_2 @ 0001] lavfi.signalstats.YMIN=24',
    ].join('\r\n');
    expect(parseFrameStats(log)).toEqual([{ t: 0.1, ymin: 35, ymax: 237, yavg: 184.666 }, { t: 3, ymin: 24, ymax: null, yavg: null }]);
  });
  it('samples every shot (midpoint) plus the hook, each cut and the last frame', () => {
    const b = bundle();
    const c = compileScene(b, { measuredVoiceSec: MV });
    const t = contactSheetTimes(c.lineage, b);
    expect(t.filter((x) => isMid(x.why))).toHaveLength(4);
    expect(t[0]).toEqual({ t: 0.1, why: 'hook frame' });
    expect(t.filter((x) => x.why.startsWith('cut into'))).toHaveLength(3);
    expect(t[t.length - 1]!.why).toBe('last frame');
    expect(t.every((x, k) => k === 0 || x.t - t[k - 1]!.t >= 0.2)).toBe(true);
  });
  it('a blank shot is a final FAIL; a clean render only reaches "human playback required"; no review is NOT_MEASURED', () => {
    const b = bundle();
    const c = compileScene(b, { measuredVoiceSec: MV });
    const times = contactSheetTimes(c.lineage, b);
    const frames = (blankMid?: number) => times.map((x) => ({ t: x.t, ymin: 20, ymax: blankMid !== undefined && Math.abs(x.t - blankMid) < 0.01 ? 25 : 230, yavg: 80 }));
    const mid2 = times.filter((x) => isMid(x.why))[1]!.t;
    const ok = postRenderCreativeQa({ bundle: b, lineage: c.lineage, measuredVoiceSec: MV, review: { sceneChanges: c.lineage.shots!.slice(1).map((s) => s.s + 0.1), frames: frames(), contactSheet: null, error: null } });
    expect(ok.verdict).toBe('AUTO_CHECKS_PASSED_HUMAN_PLAYBACK_REQUIRED');
    expect(ok.guidelines.find((g) => g.id === 'planned_cuts_visible')!.status).toBe('PASS');
    const bad = postRenderCreativeQa({ bundle: b, lineage: c.lineage, measuredVoiceSec: MV, review: { sceneChanges: [], frames: frames(mid2), contactSheet: null, error: null } });
    expect(bad.verdict).toBe('FAIL');
    expect(postRenderFailures(bad)).toEqual(['no_blank_shot=1']);
    expect(bad.guidelines.find((g) => g.id === 'planned_cuts_visible')!.status).toBe('WARN');
    const none = postRenderCreativeQa({ bundle: b, lineage: c.lineage, measuredVoiceSec: MV, review: null });
    expect(none.verdict).toBe('NOT_MEASURED_HUMAN_PLAYBACK_REQUIRED');
    for (const r of [ok, bad, none]) expect(r.verdict).not.toBe('PASS');
  });
  it('keeps the pre-render hard rules on the rendered lineage (a slideshow fails here too)', () => {
    const b = bundle();
    const c = compileScene(b, { measuredVoiceSec: MV });
    const slides = { ...c.lineage, shots: c.lineage.shots!.map((s) => ({ ...s, type: 'kinetic', textOnly: true, icons: 0 })) };
    const r = postRenderCreativeQa({ bundle: b, lineage: slides, measuredVoiceSec: MV, review: null });
    expect(r.verdict).toBe('FAIL');
    expect(postRenderFailures(r).join(' ')).toMatch(/card_share=1/);
  });
  it('a split or icon scene that shows only labels counts as a text card (VIDEO_01 cards); icons or real data do not', () => {
    const b = bundle() as unknown as { beats: Array<{ shots: Array<Record<string, unknown>> }> };
    b.beats[1]!.shots[0] = { ...b.beats[1]!.shots[0]!, type: 'split', icons: [] };
    const c = compileScene(b as never, { measuredVoiceSec: MV });
    expect(c.lineage.shots!.map((s) => [s.type, s.textOnly])).toEqual([['hook_result', false], ['split', true], ['checklist', true], ['endcard', true]]);
  });
});

