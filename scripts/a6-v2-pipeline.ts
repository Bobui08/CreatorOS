// A6 V2: render a compiled shot scene through the production pipeline (queue -> stages -> native LumReels adapter, with
// the scene sealed, rights hash-bound and the recorded voice samples mixed in by the adapter). Isolated data dir and media
// root outside Git. No owner DB, no model call, no publish.
// Usage: node scripts/a6-v2-pipeline.ts --base <new dir> --bundle <bundle.json> --scene <compiled scene dir>
//          --capture <demo capture dir> --request <id> --source DEV_AGENT_AUTHORED|NATIVE_AGENT [--quality looks|draft]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { createLumReelsEngine } from '@wr/production';
import { WORK_REWIRED } from '@wr/testing';

const args = process.argv.slice(2);
const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const BASE = flag('--base'), bundleFile = flag('--bundle'), sceneDir = flag('--scene'), capDir = flag('--capture'), requestId = flag('--request');
const source = flag('--source') as 'DEV_AGENT_AUTHORED' | 'NATIVE_AGENT' | undefined;
if (!BASE || !bundleFile || !sceneDir || !capDir || !requestId || !source || !['DEV_AGENT_AUTHORED', 'NATIVE_AGENT'].includes(source)) { console.error('usage: see header'); process.exit(2); }
if (fs.existsSync(BASE)) throw new Error('pipeline dir exists; runs are immutable');
const dataDir = path.join(BASE, 'data'), mediaRoot = path.join(BASE, 'media');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(mediaRoot, { recursive: true });
const LR = 'E:/Downloads/lumreels';
const HEAD = '355da7331bab9d9f02ae70cec415de9a3de0766d';
const engine = createLumReelsEngine({ root: LR, workDir: mediaRoot, python: 'E:/Downloads/lumreels/.venv-tts/Scripts/python.exe', expectHead: HEAD });
const clock = new FakeClock(new Date().toISOString());
const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine, creativeAgents: [], productionMediaRoot: mediaRoot });
const owner = svc.ownerPrincipal();
const WS = 'ws-main', CH = 'a6-pilot';
svc.createChannel(owner, WS, { ...WORK_REWIRED.channel, id: CH, name: 'A6 V2 pilot (isolated)', handle: null }, WORK_REWIRED.brand, []);
svc.production.setPilotChannel(owner, WS, CH, true);
const bundle = JSON.parse(fs.readFileSync(bundleFile, 'utf8'));
const rc = (receiptId: string, kind: string, src: string, license: string, licenseUrl: string | null, verifiedBy: string, restrictions = '', fileSha256: string | null = null) =>
  svc.production.addAssetReceipt(owner, WS, CH, { receiptId, kind, source: src, license, licenseUrl, attribution: '', restrictions, fileSha256, verifiedBy, status: 'CLEARED' });
rc('rr-voice-kokoro', 'VOICE', `Kokoro-82M (hexgrad) via kokoro 0.9.4, local offline, voice ${bundle.voice.speaker}`, 'Apache-2.0', 'https://huggingface.co/hexgrad/Kokoro-82M', 'FILE_LICENSE', 'synthetic voice; disclose as synthesized');
rc('rr-music-lumreels', 'MUSIC', 'LumReels procedural music, generated at render', 'MIT', null, 'GENERATED_ORIGINAL');
rc('rr-sfx-lumreels', 'SFX', 'LumReels procedural SFX, generated at render', 'MIT', null, 'GENERATED_ORIGINAL');
rc('rr-font-ofl', 'FONT', 'Space Grotesk, Manrope, JetBrains Mono (LumReels engine/fonts/licenses)', 'OFL-1.1', 'https://openfontlicense.org', 'FILE_LICENSE');
rc('rr-engine-lumreels', 'CODE_ENGINE', 'LumReels 355da733 (MIT) + HyperFrames 0.9.102 (Apache-2.0) + GSAP 3.15.1', 'MIT; Apache-2.0; GSAP Standard no-charge', 'https://gsap.com/standard-license', 'FILE_LICENSE', 'GSAP: no-charge standard license, owner attestation pending');
const cap = JSON.parse(fs.readFileSync(path.join(capDir, 'capture.json'), 'utf8')) as { receipts: { demo: Record<string, unknown>; voices: Array<Record<string, unknown>> } };
// The pilot provenance (WR-authored, given to the agent before the recording) names the DEMO_CAPTURE receipt with a stable
// id; each recording mints its own id. The recorded receipt is registered under the id the bundle cites, with the capture
// hash and the recorded id in its source, and the mapping is kept in pipeline-result.json. Agent text is not edited.
const demoAssets = (bundle.assets as Array<{ kind: string; receiptId: string | null }>).filter((a) => a.kind === 'DEMO_CAPTURE');
if (demoAssets.length > 1) throw new Error('more than one DEMO_CAPTURE asset in the bundle');
const recordedDemoId = String(cap.receipts.demo.receiptId);
const demoId = demoAssets[0]?.receiptId ?? recordedDemoId;
const captureSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(capDir, 'capture.json'))).digest('hex');
const demoReceipt = demoId === recordedDemoId ? cap.receipts.demo : { ...cap.receipts.demo, receiptId: demoId, source: `${String(cap.receipts.demo.source)}; recorded receipt ${recordedDemoId}, capture.json sha256 ${captureSha}` };
const demoMapping = { bundleReceiptId: demoId, recordedReceiptId: recordedDemoId, captureSha256: captureSha };
for (const r of [demoReceipt, ...cap.receipts.voices]) svc.production.addAssetReceipt(owner, WS, CH, r as never);
const scene: Array<{ path: string; content: string; encoding?: 'base64' }> = [];
const walk = (rel: string) => {
  for (const e of fs.readdirSync(path.join(sceneDir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(r);
    else if (r.endsWith('.wav')) scene.push({ path: r, content: fs.readFileSync(path.join(sceneDir, r)).toString('base64'), encoding: 'base64' });
    else scene.push({ path: r, content: fs.readFileSync(path.join(sceneDir, r), 'utf8') });
  }
};
walk('');
svc.production.createRequest(owner, WS, CH, {
  schemaVersion: 'wr.production-request/1', requestId, channelId: CH, mode: 'ISOLATED_PILOT',
  pilotAuth: { grantedBy: 'DEV_TASK_A4', scope: 'production-only, no publish', note: `A6 V2 shots pilot (${source}), isolated workspace` },
  contentKey: `pilot:${requestId}`, claimIds: bundle.claims.map((c: { id: string }) => c.id), language: 'en-US',
  format: { aspect: '9:16', width: 1080, height: 1920, fps: 30, targetSec: [30, 60] }, brandStyle: 'multi-palette: lime, ink, paper, blue, coral',
  receipts: { demo: demoId, rights: ['rr-voice-kokoro', 'rr-music-lumreels', 'rr-sfx-lumreels', 'rr-font-ofl', 'rr-engine-lumreels', ...cap.receipts.voices.map((v) => String(v.receiptId))] },
  budget: { maxModelCalls: 0, maxRenderMin: 20, maxDiskMB: 800 }, enginePin: { name: 'lumreels', head: HEAD, version: '0.1.0' },
  creative: { source, bundle, scene }, quality: (flag('--quality') as 'looks' | 'draft' | undefined) ?? 'looks',
});
svc.production.start(owner, WS, CH, requestId);
const t0 = Date.now();
const log: string[] = [];
for (let i = 0, idle = 0; i < 60 && idle < 4; i++) {
  const c = svc.production.claim('a6-v2', 30 * 60_000);
  if (!c) { idle++; clock.advance(5_000); continue; }
  idle = 0;
  const s0 = Date.now();
  const r = await svc.production.execute(c, 'a6-v2');
  log.push(`${String(c.payload.stage)}#${c.fence} -> ${r} (${((Date.now() - s0) / 1000).toFixed(1)} s)`);
  console.log(log.at(-1));
}
const out = { demoMapping, wallSec: +((Date.now() - t0) / 1000).toFixed(1), log, status: svc.production.status(owner, WS, CH, requestId), artifacts: svc.production.artifacts(owner, WS, CH, requestId), receipts: svc.production.receipts(owner, WS, CH, requestId) };
fs.writeFileSync(path.join(BASE, 'pipeline-result.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.status, null, 1).slice(0, 2500));
