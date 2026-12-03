/**
 * Deterministic STORYBOARD derivation from a creative bundle, and a PLACEHOLDER scene used only when no authored scene is
 * supplied (FIXTURE runs). The placeholder is labelled as such; a native pilot supplies its authored scene files.
 */
import { bundleTotalSec, type CreativeBundle } from '@wr/contracts';

export function storyboard(b: CreativeBundle) {
  return {
    schema: 'wr.storyboard/1',
    title: b.title,
    totalSec: bundleTotalSec(b),
    fps: 30,
    frames: Math.round(bundleTotalSec(b) * 30),
    safeZones: b.safeZones,
    shots: b.beats.map((x) => ({ beatId: x.id, startSec: x.startSec, endSec: x.endSec, startFrame: Math.round(x.startSec * 30), endFrame: Math.round(x.endSec * 30), visual: x.visual, motion: x.motion, transition: x.transition, caption: x.caption, assets: x.assets, sfx: x.sfx })),
    voice: b.voice,
    music: b.music,
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** PLACEHOLDER scene (static text cards, pure function of t, no network, no randomness). Never a native pilot input. */
export function placeholderScene(b: CreativeBundle): Array<{ path: string; content: string }> {
  const total = bundleTotalSec(b);
  const beats = JSON.stringify(b.beats.map((x) => ({ s: x.startSec, e: x.endSec, c: x.caption })));
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(b.title)} (PLACEHOLDER)</title></head>
<body><div id="root" data-composition-id="main" data-duration="${total}" data-fps="30" data-width="1080" data-height="1920"></div>
<script>/* WR-01.A4 PLACEHOLDER scene: FIXTURE only, not a native pilot scene */
window.__WR_PLACEHOLDER__ = { total: ${total}, beats: ${beats} };</script></body></html>
`;
  const audio = { music: { style: b.music.style, gain: b.music.gain, seed: 1 }, sfx: [], voice: { speaker: b.voice.speaker, lines: b.voice.lines.map((l) => ({ t: b.beats.find((x) => x.id === l.beatId)?.startSec ?? 0, text: l.text })) } };
  return [
    { path: 'index.html', content: html },
    { path: 'audio.json', content: JSON.stringify(audio, null, 2) },
  ];
}
