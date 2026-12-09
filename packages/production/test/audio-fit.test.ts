// A7 step 6 (fixes from the $0 local verification render): beats follow the measured narration (no 3.5-4 s dead air),
// caption chunks break at phrases (not "drawn by code, not" | "by an AI"), and brand tokens are derived when the profile
// has no palette (cards and the caption box were invisible on the background colour).
import { describe, expect, it } from 'vitest';
import { brandPalette, captionChunks, compileScene, MAX_PAUSE_SEC, minBeatSec, mixHex } from '../src/index.ts';

const shot = (type: string, at = 0, icons: string[] = []) => ({ at, type, heading: 'Heading', words: ['Two', 'words'], items: type === 'checklist' ? ['One', 'Two'] : [], icons, strike: false, camera: 'push_in', illustration: false });
const bundle = () => {
  const kinds = [shot('hook_result', 0, ['pc']), shot('icon_scene', 0, ['cloud', 'coin']), shot('checklist'), shot('endcard')];
  const beats = [0, 9, 18, 27].map((t, i) => ({ id: `b${i + 1}`, startSec: t, endSec: t + 9, purpose: 'explain', visual: 'v', motion: 'm', transition: 'cut', narration: 'n', caption: 'c', assets: [], sfx: [], shots: [kinds[i]!] }));
  return {
    schemaVersion: 'wr.creative-bundle/1', title: 'T', hook: { text: 'H', startSec: 0, endSec: 3 }, audienceHypothesis: 'A', claims: [], claimsDemonstration: false,
    voice: { speaker: 'am_michael', lines: beats.map((b) => ({ beatId: b.id, text: 'A short line here.' })) }, beats, music: { style: 'calm', gain: 0.3 }, safeZones: { topPx: 220, bottomPx: 420, sidePx: 60 }, cta: 'C', disclosures: [], assets: [],
  } as never;
};
const lens = (mv: Record<string, number>) => compileScene(bundle(), { measuredVoiceSec: mv }).lineage.beats.map((b) => Math.round((b.endSec - b.startSec) * 1000) / 1000);
const sum = (a: number[]) => Math.round(a.reduce((n, x) => n + x, 0) * 1000) / 1000;

describe('A7 step 6: beats follow the measured narration', () => {
  it('trims a beat to its line plus at most MAX_PAUSE_SEC of silence', () => {
    // 6.5 s lines in 9 s beats: need = 0.15 + 6.5 + 0.35 = 7.0 s; the beat keeps 1 s of pause, not 2 s
    const l = lens({ b1: 6.5, b2: 6.5, b3: 6.5, b4: 6.5 });
    expect(l).toEqual([8, 8, 8, 8]);
    expect(MAX_PAUSE_SEC).toBe(1);
  });
  it('never goes below the 30 s floor: trimmed beats get time back in proportion to what they lost', () => {
    const l = lens({ b1: 5, b2: 5, b3: 5, b4: 5 });
    expect(sum(l)).toBeGreaterThanOrEqual(30);
    expect(sum(l)).toBeLessThan(30.01);
    expect(l.every((x) => x < 9)).toBe(true);
  });
  it('a lengthened beat stays lengthened when the floor gives time back to the others', () => {
    const l = lens({ b1: 9, b2: 1, b3: 1, b4: 1 });
    expect(l[0]).toBe(9.5);
    expect(sum(l)).toBeGreaterThanOrEqual(30);
  });
  it('a trimmed beat keeps the minimum time of its shots (a checklist needs 2.5 s)', () => {
    const l = lens({ b1: 9, b2: 9, b3: 0.5, b4: 9 });
    expect(sum(l)).toBeGreaterThanOrEqual(30);
    expect(l[2]).toBe(2.5);
    expect(minBeatSec([shot('kinetic'), shot('kinetic', 3)] as never, 6)).toBe(3);
    expect(minBeatSec([shot('kinetic'), shot('kinetic', 5)] as never, 6)).toBe(6);
    expect(minBeatSec(undefined, 6)).toBe(1.5);
    // review #11: a code_swarm hero keeps 3.6 s (its word is fully formed at about 3.07 s); other heroes keep 3 s
    expect(minBeatSec([{ type: 'hero', at: 0, hero: { id: 'code_swarm' } }] as never, 8)).toBe(3.6);
    expect(minBeatSec([{ type: 'hero', at: 0, hero: { id: 'code_to_motion' } }] as never, 8)).toBe(3);
  });
});

describe('A7 step 6: caption chunks break at phrases', () => {
  it('a full chunk breaks after its last comma (VIDEO_01-style "drawn by code, not")', () => {
    expect(captionChunks('This animation was drawn by code, not by an AI video tool.', 0, 5).map((c) => c.text)).toEqual(['This animation was drawn by code,', 'not by an AI video tool.']);
    expect(captionChunks('It runs offline, renders every frame locally today', 0, 5).map((c) => c.text)).toEqual(['It runs offline,', 'renders every frame locally today']);
  });
  it('without a comma it never ends on a weak word', () => {
    const t = captionChunks('Every shape here was drawn by the renderer for you today', 0, 6).map((c) => c.text);
    expect(t[0]).toBe('Every shape here was drawn');
    expect(t.join(' ')).toBe('Every shape here was drawn by the renderer for you today');
  });
});

describe('A7 step 6: brand tokens without a palette', () => {
  it('derives a visible surface, border and muted text from background and text', () => {
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    const p = brandPalette({ background: '#101113', accent: '#C7F94E', text: '#F5F5F0' });
    expect(p.card).not.toBe(p.bg);
    expect(p.blob).not.toBe(p.card);
    expect(p.sub).not.toBe(p.fg);
    expect(brandPalette({ background: '#101113', accent: '#C7F94E', text: '#F5F5F0', palette: { surface: '#181A1E' } }).card).toBe('#181A1E');
  });
});
