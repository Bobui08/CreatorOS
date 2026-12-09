// A7 P1 in the queue (owner decision 3, amendments A2-A4): an agent bundle shows real code and a real capture only through
// brief artefacts whose hashed files and CLEARED receipts check out; the agent gets the selected, pinned director pack and
// the verified first lines of the code; a revoked receipt or a line not in the file blocks the storyboard before any render.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { FakeEngine, type CreativeAgent } from '@wr/production';
import { makePng, tmpDir } from '@wr/testing';
import { WS } from './helpers.ts';
import { productionCmd } from '../../apps/cli/src/production-cmd.ts';
import { PILOT, drainProduction, fxBundle, fxPilotRequest, fxProfile, seedPilot } from './production-fixtures.ts';

const PNG = makePng(96, 54);
const CODE = 'const ring = circle({ r: 150 });\nring.dash({ spin: 260 });\nbars([0.45, 0.8, 0.55]);\n';
const s0 = { at: 0, heading: '', words: [] as string[], items: [] as string[], icons: [] as string[], strike: false, camera: 'still', illustration: false };
function p1Bundle(codeLines = ['const ring = circle({ r: 150 });', 'ring.dash({ spin: 260 });']) {
  const b = fxBundle();
  const shots = [
    { ...s0, type: 'hero', heading: 'Drawn by code', hero: { id: 'code_to_motion', text: 'CODE' } },
    { ...s0, type: 'code_view', heading: 'The source', code: { artefactId: 'a-code', lang: 'js', lines: codeLines, highlight: [1] } },
    { ...s0, type: 'screen_capture', heading: 'The render', media: { artefactId: 'a-cap', zoom: 1.3 } },
    { ...s0, type: 'stat_counter', heading: 'Frames', stat: { value: 900, decimals: 0, prefix: '', unit: 'frames', factIds: ['f1'] } },
  ];
  return { ...b, claims: [{ id: 'c1', text: 'It rendered 900 frames locally.', sourceIds: ['f1'], kind: 'ESSENTIAL' }], beats: b.beats.map((x, i) => ({ ...x, shots: [shots[i]] })) };
}
const agentOf = (bundle: () => unknown): CreativeAgent => ({
  id: 'fx-p1', label: 'FIXTURE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 }), health: async () => ({ available: true, reason: null }),
  invoke: async () => ({ outcome: 'OK', text: JSON.stringify(bundle()), tokensIn: null, tokensOut: null }),
});
const receipt = (id: string, kind: string, fileSha256: string, attribution = '') => ({ receiptId: id, kind, source: 'FIXTURE owner file', license: 'Owner original', licenseUrl: null, attribution, restrictions: '', fileSha256, verifiedBy: 'OWNER_ATTESTATION', status: 'CLEARED' });

function setup(bundle = () => p1Bundle()) {
  const clock = new FakeClock('2026-12-08T12:00:00.000Z');
  const dataDir = tmpDir('wr-a7p1-');
  const engine = new FakeEngine({});
  const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine });
  const owner = svc.ownerPrincipal();
  seedPilot(svc, owner);
  svc.production.setAgents([agentOf(bundle)]);
  const src = tmpDir('wr-a7p1src-');
  fs.writeFileSync(path.join(src, 'scene.js'), CODE);
  fs.writeFileSync(path.join(src, 'frame.png'), PNG);
  const code = svc.production.importSceneInput(owner, WS, PILOT, path.join(src, 'scene.js'));
  const cap = svc.production.importSceneInput(owner, WS, PILOT, path.join(src, 'frame.png'));
  svc.production.addAssetReceipt(owner, WS, PILOT, receipt('rc-code', 'CODE_ENGINE', code.sha256));
  svc.production.addAssetReceipt(owner, WS, PILOT, receipt('rc-cap', 'DEMO_CAPTURE', cap.sha256));
  const brief = {
    topic: 'built with code', formatId: 'F', forbidden: [],
    facts: [{ id: 'f1', text: 'The render wrote 900 frames.', source: 'https://example.org/render-log', retrievedAt: '2026-12-08' }],
    artefacts: [
      { id: 'a-code', kind: 'CODE_FILE', description: 'the scene source', source: 'repo/scene.js', sha256: code.sha256, receiptId: 'rc-code' },
      { id: 'a-cap', kind: 'RENDERED_ANIMATION', description: 'a frame of the render', source: 'render/frame.png', sha256: cap.sha256, receiptId: 'rc-cap' },
    ],
  };
  svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined, claimIds: ['f1'], brief } as never));
  return { svc, clock, owner, dataDir, code, cap };
}
type X = ReturnType<typeof setup>;
const stage = (x: X, s: string) => x.svc.production.status(x.owner, WS, PILOT, 'r1').stages.find((y) => y.stage === s)!;
const detail = (x: X, s: string) => stage(x, s).accepted?.detail as Record<string, any> | undefined;
function findFiles(dir: string, re: RegExp, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) findFiles(f, re, out);
    else if (re.test(f.replace(/\\/g, '/'))) out.push(f);
  }
  return out;
}

describe('A7 P1 scene inputs in the queue', () => {
  it('the agent input carries the selected, pinned director pack and the verified code lines, under the cap', () => {
    const x = setup();
    x.svc.production.setCreativeProfile(x.owner, WS, PILOT, fxProfile());
    const a = x.svc.production.agentInputFor(x.owner, WS, PILOT, 'r1');
    const o = JSON.parse(a.input);
    expect(a.inputChars).toBeLessThan(24_000);
    expect(o.promptVersion).toBe('production-script-prompt/5');
    expect(o).toHaveProperty('directorPack.version', 'wr-director-pack/1');
    expect(o.directorPack.files.slice(0, 3)).toEqual(['core.md', 'standards.md', 'format-F.md']);
    expect(o.directorPack.files).toContain('primitive-code_view.md');
    expect(o.directorPack.digest).toBe(a.directorPack.digest);
    // the brief chose format F: the profile sends only that format's rules (the pack carries the rest)
    expect(o.creativeProfile.formats.map((f: { id: string }) => f.id)).toEqual(['F']);
    expect(o.artefactText).toEqual({ 'a-code': ['const ring = circle({ r: 150 });', 'ring.dash({ spin: 260 });', 'bars([0.45, 0.8, 0.55]);', ''] });
    x.svc.close();
  });

  it('renders real code and the hashed capture; the receipts are used; the manifest maps each file to its shots', async () => {
    const x = setup();
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(detail(x, 'SCRIPT')!.directorPack).toMatchObject({ version: 'wr-director-pack/1', files: expect.arrayContaining(['primitive-screen_capture.md']) });
    const sb = detail(x, 'STORYBOARD')!;
    expect(sb.artefacts).toEqual([
      { id: 'a-code', use: 'code', sha256: x.code.sha256, receiptId: 'rc-code' },
      { id: 'a-cap', use: 'capture', sha256: x.cap.sha256, receiptId: 'rc-cap' },
    ]);
    const pic = findFiles(x.dataDir, new RegExp(`/storyboard/.*/scene/assets/media-${x.cap.sha256.slice(0, 16)}\\.png$`));
    expect(pic).toHaveLength(1);
    expect(fs.readFileSync(pic[0]!).equals(PNG)).toBe(true);
    const man = JSON.parse(fs.readFileSync(findFiles(x.dataDir, /\/storyboard\/.*\/asset_manifest\.json$/)[0]!, 'utf8'));
    expect(man.schema).toBe('wr.asset-manifest/1');
    expect(man.artefacts.map((a: { artefactId: string; shots: Array<{ beatId: string }> }) => [a.artefactId, a.shots.map((s) => s.beatId)])).toEqual([['a-code', ['b2']], ['a-cap', ['b3']]]);
    expect(detail(x, 'ASSETS')!.receipts).toBeGreaterThanOrEqual(4);
    expect(detail(x, 'ASSETS')!.notCleared).toEqual([]);
    expect(detail(x, 'VALIDATE')).toMatchObject({ ok: true });
    expect(stage(x, 'RENDER').accepted).toBeTruthy();
    // a later revocation re-runs the storyboard (the artefact's rights are part of its input) and blocks it
    x.svc.production.recordRightsEvent(x.owner, WS, PILOT, { eventId: 'ev-late', targetReceiptId: 'rc-cap', action: 'REVOKE', effectiveAt: '2026-12-08T12:00:00.000Z', reason: 'owner withdrew the frame' });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    expect(await drainProduction(x.svc, x.clock)).toContain('STORYBOARD#1:BLOCKED');
    expect(stage(x, 'RENDER').job?.state).not.toBe('SUCCEEDED');
    expect(JSON.stringify(x.svc.production.status(x.owner, WS, PILOT, 'r1'))).toContain('SCENE_INPUTS: a-cap: receipt rc-cap is REVOKED');
    x.svc.close();
  });

  it('a revoked capture receipt blocks the storyboard before any voice or render', async () => {
    const x = setup();
    x.svc.production.recordRightsEvent(x.owner, WS, PILOT, { eventId: 'ev-1', targetReceiptId: 'rc-cap', action: 'REVOKE', effectiveAt: '2026-12-08T11:00:00.000Z', reason: 'owner withdrew the frame' });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const sbj = x.svc.production.status(x.owner, WS, PILOT, 'r1');
    expect(JSON.stringify(sbj)).toContain('SCENE_INPUTS: a-cap: receipt rc-cap is REVOKED, not CLEARED');
    expect(stage(x, 'RENDER').accepted).toBeFalsy();
    x.svc.close();
  });

  it('a code line that is not in the hashed file blocks the storyboard (never typed from memory)', async () => {
    const x = setup(() => p1Bundle(['const ring = circle({ r: 150 });', 'ring.dash({ spin: 999 });']));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(JSON.stringify(x.svc.production.status(x.owner, WS, PILOT, 'r1'))).toContain('SCENE_INPUTS: a-code: line 2 is not in the file');
    expect(stage(x, 'STORYBOARD').accepted).toBeFalsy();
    x.svc.close();
  });

  it('a brief with only a licensed image is still HELD (an image illustrates; it demonstrates nothing)', () => {
    const x = setup();
    const brief = { topic: 'image only', forbidden: [], facts: [{ id: 'f1', text: 't', source: 'https://example.org', retrievedAt: '2026-12-08' }], artefacts: [{ id: 'a-img', kind: 'IMAGE', description: 'a photo', source: 'commons', sha256: x.cap.sha256, receiptId: 'rc-cap' }] };
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r2', { creative: undefined, claimIds: ['f1'], brief } as never));
    expect(x.svc.production.start(x.owner, WS, PILOT, 'r2')).toMatchObject({ started: false, status: 'HELD', heldReasons: ['BRIEF_NO_DEMONSTRABLE_ARTEFACT'] });
    x.svc.close();
  });

  it('only the owner can add scene inputs', () => {
    const x = setup();
    expect(() => x.svc.production.importSceneInput({ kind: 'AGENT', id: 'a1' } as never, WS, PILOT, 'frame.png')).toThrow(/owner/i);
    x.svc.close();
  });
  it('the owner adds a scene input from the CLI: wr production input <ch> <file>', async () => {
    const x = setup();
    const dir = tmpDir('wr-a7cli-');
    const pic = makePng(64, 36);
    fs.writeFileSync(path.join(dir, 'shot.png'), pic);
    const shown: unknown[] = [];
    const code = await productionCmd(x.svc, x.owner, WS, ['input', PILOT, path.join(dir, 'shot.png')], {}, (v) => void shown.push(v), () => null);
    expect(code).toBe(0);
    expect(shown[0]).toMatchObject({ ext: 'png', bytes: pic.length });
    expect(fs.existsSync(path.join(x.svc.production.mediaRoot, WS, PILOT, '_inputs', `${(shown[0] as { sha256: string }).sha256}.png`))).toBe(true);
    x.svc.close();
  });
});
