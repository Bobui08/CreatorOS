// A7 Professional Mode in the production queue: a native composition is drawn by its own page, timed on the measured
// voice, wrapped with WR's overlay and gated (safety, facts) before any TTS; a bundle without one keeps the compiler.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { FakeEngine, type CreativeAgent } from '@wr/production';
import { tmpDir } from '@wr/testing';
import { WS } from './helpers.ts';
import { PILOT, drainProduction, fxPilotRequest, fxShotBundle, seedPilot } from './production-fixtures.ts';

const PAGE = (body = '', js = 'el.style.transform = "translateY(" + (WR.beats[1].s * 10 + t).toFixed(1) + "px)";') => `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" />
<link rel="stylesheet" href="./lib/fonts/fonts.css" />
<script src="./lib/runtime/scene.js"></script>
<style>#root { position:relative; width:1080px; height:1920px; background:#0B0B0C; } #dot { position:absolute; width:120px; height:120px; background:#C6FF00; }</style>
</head><body><div id="root"><div id="dot"></div>${body}</div>
<script>(function () { var el = document.getElementById('dot'); VideoScene.define({ render: function (t) { ${js} } }); })();</script>
</body></html>`;
const withPage = (html: string) => () => ({ ...fxShotBundle(), composition: { html, sfx: [{ beatId: 'b2', at: 0.3, name: 'pop' }] } });
const agentWith = (bundle: () => unknown): CreativeAgent => ({
  id: 'fx-native', label: 'FIXTURE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 96_000 }), health: async () => ({ available: true, reason: null }),
  invoke: async () => ({ outcome: 'OK', text: JSON.stringify(bundle()), tokensIn: null, tokensOut: null }),
});
function setup(a: CreativeAgent, over: Record<string, unknown> = {}) {
  const clock = new FakeClock('2026-12-10T12:00:00.000Z');
  const dataDir = tmpDir('wr-a7pro-');
  const engine = new FakeEngine({});
  const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine });
  const owner = svc.ownerPrincipal();
  seedPilot(svc, owner);
  svc.production.setAgents([a]);
  svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined, ...over }));
  return { svc, clock, owner, engine, dataDir };
}
type X = ReturnType<typeof setup>;
const stage = (x: X, s: string) => x.svc.production.status(x.owner, WS, PILOT, 'r1').stages.find((y) => y.stage === s)!;
function newest(dir: string, re: RegExp): string {
  const out: string[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (re.test(f.replace(/\\/g, '/'))) out.push(f); } };
  walk(dir);
  expect(out.length, String(re)).toBeGreaterThan(0);
  return out.sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs).pop()!;
}

describe('A7 Professional Mode (native composition) in the queue', () => {
  it('renders the page on the measured voice with WR captions/brand/AI tag and reaches review with the same gates', async () => {
    const x = setup(agentWith(withPage(PAGE())));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const d = stage(x, 'STORYBOARD').accepted!.detail as Record<string, unknown>;
    expect(d).toMatchObject({ renderPath: 'PROFESSIONAL_NATIVE', sceneSource: 'NATIVE_COMPOSITION:AGENT_FIXTURE:fx-native' });
    expect(x.engine.calls.synthVoice).toBe(1);
    const html = fs.readFileSync(newest(x.dataDir, /\/storyboard\/.*\/scene\/index\.html$/), 'utf8');
    expect(html).toContain('id="wr-data"');
    expect(html).toContain('WR.beats[1].s * 10 + t');
    const lin = JSON.parse(fs.readFileSync(newest(x.dataDir, /\/scene_lineage\.json$/), 'utf8'));
    expect(lin.native.checks.map((c: { id: string; status: string }) => `${c.id}:${c.status}`)).toEqual(['composition_safety:PASS', 'composition_numbers:PASS', 'composition_presentation:PASS', 'caption_semantics:PASS', 'composition_sfx:PASS']);
    const audio = JSON.parse(fs.readFileSync(newest(x.dataDir, /\/storyboard\/.*\/scene\/audio\.json$/), 'utf8'));
    const b2 = lin.beats.find((b: { id: string }) => b.id === 'b2');
    expect(audio.sfx).toEqual([{ t: Math.round((b2.startSec + 0.3) * 1000) / 1000, name: 'pop', gain: -15 }]);
    expect(audio.voice.lines.length).toBeGreaterThan(0);
    expect(stage(x, 'TECH_QA').accepted?.detail).toMatchObject({ verdict: 'PASS' });
    expect(stage(x, 'REVIEW_READY').accepted).toBeTruthy();
    expect(x.svc.production.status(x.owner, WS, PILOT, 'r1').release.contentQa).toBe('HUMAN_PLAYBACK_REQUIRED');
    x.svc.close();
  });

  it('an unsafe page is blocked before any TTS or render', async () => {
    const x = setup(agentWith(withPage(PAGE('', 'fetch("x"); el.style.opacity = Math.random();'))));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const j = stage(x, 'STORYBOARD').job!;
    expect(j.state).toBe('BLOCKED');
    expect(j.reason).toMatch(/^CREATIVE_GATE: composition_safety: contains a network API; contains a clock or unseeded randomness/);
    expect(x.engine.calls.synthVoice).toBe(0);
    expect(x.engine.calls.render).toBe(0);
    x.svc.close();
  });

  it('a number with no fact behind it is blocked before any TTS', async () => {
    const x = setup(agentWith(withPage(PAGE('<p>Saves 93 hours</p>'))));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').job!.reason).toMatch(/^CREATIVE_GATE: composition_numbers: number 93 /);
    expect(x.engine.calls.synthVoice).toBe(0);
    x.svc.close();
  });

  // A7 quality-first (owner directive): Professional Mode never falls back to the Standard compiler silently; with no page and
  // no approved authoring session the storyboard is BLOCKED before any TTS (was: rendered with a recorded fallback)
  it('a PROFESSIONAL brief whose agent returns no page is BLOCKED (no silent Standard fallback)', async () => {
    const facts = [{ id: 'c1', text: 'FIXTURE licence fact', source: 'https://example.com/licence', retrievedAt: '2026-12-08' }, { id: 'ev-fixture-1', text: 'A 3B model runs on 8 GB RAM (FIXTURE).', source: 'https://example.com/ram', retrievedAt: '2026-12-08' }];
    const artefacts = [{ id: 'a1', kind: 'CODE_FILE', description: 'the scene source', source: 'local repo file', sha256: 'a'.repeat(64) }];
    const x = setup(agentWith(() => fxShotBundle()), { brief: { topic: 't', facts, forbidden: [], artefacts, production: 'PROFESSIONAL' } });
    expect(x.svc.production.agentInputFor(x.owner, WS, PILOT, 'r1').directorPack.files).toContain('native-composition.md');
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').accepted).toBeFalsy();
    expect(stage(x, 'STORYBOARD').job!.reason).toMatch(/^PROFESSIONAL_AUTHORING_UNAVAILABLE/);
    x.svc.close();
  });

  it('without a composition the same request keeps the Standard compiler path', async () => {
    const x = setup(agentWith(() => fxShotBundle()));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').accepted!.detail).toMatchObject({ renderPath: 'STANDARD_COMPILER' });
    x.svc.close();
  });
});
