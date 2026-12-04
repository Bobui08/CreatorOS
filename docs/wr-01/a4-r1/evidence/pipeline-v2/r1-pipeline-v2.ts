// WR-01.A4.R1 (CR-A4-07): run the V2 pilot through the production pipeline (queue -> stages -> native LumReels adapter).
// Isolated data dir + media root outside Git. No owner DB, no network model, no publish.
import fs from 'node:fs';
import path from 'node:path';
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { createLumReelsEngine } from '@wr/production';
import { WORK_REWIRED } from '@wr/testing';

// run 1: r1/pipeline-v2 (before the review fixes); final-code run: r1/pipeline-v2b (pass the dir as argv[2])
const BASE = process.argv[2] ?? 'E:/Downloads/wr-studio-a4-media/r1/pipeline-v2';
if (fs.existsSync(BASE)) throw new Error('pipeline-pilot dir exists; runs are immutable');
const dataDir = path.join(BASE, 'data');
const mediaRoot = path.join(BASE, 'media');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(mediaRoot, { recursive: true });
const LR = 'E:/Downloads/lumreels';
const HEAD = '355da7331bab9d9f02ae70cec415de9a3de0766d';
const SRC = 'tests/production/pilot/clipboard-history-v2';
const engine = createLumReelsEngine({ root: LR, workDir: mediaRoot, python: 'E:\\Downloads\\lumreels\\.venv-tts\\Scripts\\python.exe', expectHead: HEAD });
const clock = new FakeClock(new Date().toISOString());
const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine, creativeAgents: [], productionMediaRoot: mediaRoot });
const owner = svc.ownerPrincipal();
const WS = 'ws-main';
const CH = 'r1-pilot';
svc.createChannel(owner, WS, { ...WORK_REWIRED.channel, id: CH, name: 'A4.R1 pilot (isolated)', handle: null }, WORK_REWIRED.brand, []);
svc.production.setPilotChannel(owner, WS, CH, true);
const rc = (receiptId: string, kind: string, source: string, license: string, licenseUrl: string | null, verifiedBy: string, restrictions = '') =>
  svc.production.addAssetReceipt(owner, WS, CH, { receiptId, kind, source, license, licenseUrl, attribution: '', restrictions, fileSha256: null, verifiedBy, status: 'CLEARED' });
rc('rr-voice-kokoro', 'VOICE', 'Kokoro-82M (hexgrad) via kokoro 0.9.4, local offline, voice am_michael', 'Apache-2.0', 'https://huggingface.co/hexgrad/Kokoro-82M', 'FILE_LICENSE', 'synthetic voice; disclose as synthesized');
rc('rr-music-lumreels', 'MUSIC', 'LumReels procedural music (upbeat, seed 7303), generated at render', 'MIT', null, 'GENERATED_ORIGINAL');
rc('rr-sfx-lumreels', 'SFX', 'LumReels procedural SFX, generated at render', 'MIT', null, 'GENERATED_ORIGINAL');
rc('rr-font-ofl', 'FONT', 'Space Grotesk, Manrope, JetBrains Mono (LumReels engine/fonts/licenses)', 'OFL-1.1', 'https://openfontlicense.org', 'FILE_LICENSE');
rc('rr-engine-lumreels', 'CODE_ENGINE', 'LumReels 355da733 (MIT) + HyperFrames 0.9.102 (Apache-2.0) + GSAP 3.15.1', 'MIT; Apache-2.0; GSAP Standard no-charge', 'https://gsap.com/standard-license', 'FILE_LICENSE', 'GSAP: no-charge standard license, owner attestation pending');
const bundle = JSON.parse(fs.readFileSync(path.join(SRC, 'creative-bundle.json'), 'utf8'));
const scene = ['index.html', 'audio.json'].map((p) => ({ path: p, content: fs.readFileSync(path.join(SRC, 'scene', p), 'utf8') }));
const requestId = 'pilot-clipboard-history-v2';
svc.production.createRequest(owner, WS, CH, {
  schemaVersion: 'wr.production-request/1', requestId, channelId: CH, mode: 'ISOLATED_PILOT',
  pilotAuth: { grantedBy: 'DEV_TASK_A4', scope: 'production-only, no publish', note: 'A4.R1 V2 Short pilot, isolated workspace' },
  contentKey: 'pilot:clipboard-history-v2', claimIds: bundle.claims.map((c: { id: string }) => c.id), language: 'en-US',
  format: { aspect: '9:16', width: 1080, height: 1920, fps: 30, targetSec: [30, 60] }, brandStyle: 'carbon black, electric lime, off-white',
  receipts: { rights: ['rr-voice-kokoro', 'rr-music-lumreels', 'rr-sfx-lumreels', 'rr-font-ofl', 'rr-engine-lumreels'] },
  budget: { maxModelCalls: 0, maxRenderMin: 15, maxDiskMB: 500 }, enginePin: { name: 'lumreels', head: HEAD, version: '0.1.0' },
  creative: { source: 'DEV_AGENT_AUTHORED', bundle, scene }, quality: 'looks',
});
svc.production.start(owner, WS, CH, requestId);
const t0 = Date.now();
const log: string[] = [];
for (let i = 0, idle = 0; i < 60 && idle < 4; i++) {
  const c = svc.production.claim('r1-pipeline', 30 * 60_000);
  if (!c) { idle++; clock.advance(5_000); continue; }
  idle = 0;
  const s0 = Date.now();
  const r = await svc.production.execute(c, 'r1-pipeline');
  log.push(`${String(c.payload.stage)}#${c.fence} -> ${r} (${((Date.now() - s0) / 1000).toFixed(1)} s)`);
  console.log(log.at(-1));
}
const out = { wallSec: +((Date.now() - t0) / 1000).toFixed(1), log, status: svc.production.status(owner, WS, CH, requestId), artifacts: svc.production.artifacts(owner, WS, CH, requestId), receipts: svc.production.receipts(owner, WS, CH, requestId) };
fs.writeFileSync(path.join(BASE, 'pipeline-result.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.status, null, 1).slice(0, 3000));
