// WR-01.A6 S6: render the NATIVE_AGENT Kokoro pilot (one owner-approved Claude call, digest 90fd4101...) through the
// production pipeline (queue -> stages -> native LumReels adapter). Scene = deterministic compile of the unedited bundle
// (scene-compiler r3: Kokoro engine pinned, beats retimed to the measured TTS lengths of the r2 attempt; bundle text
// unchanged, only beat times, see scene-r3/timing-only-diff.json). Isolated data dir + media root outside Git. No owner DB, no model call here, no publish.
import fs from 'node:fs';
import path from 'node:path';
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { createLumReelsEngine } from '@wr/production';
import { WORK_REWIRED } from '@wr/testing';

const BASE = process.argv[2] ?? 'E:/Downloads/wr-studio-a4-media/a6/pilot-kokoro-r3';
if (fs.existsSync(BASE)) throw new Error('pipeline-pilot dir exists; runs are immutable');
const dataDir = path.join(BASE, 'data');
const mediaRoot = path.join(BASE, 'media');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(mediaRoot, { recursive: true });
const LR = 'E:/Downloads/lumreels';
const HEAD = '355da7331bab9d9f02ae70cec415de9a3de0766d';
const SRC = 'docs/wr-01/a6/evidence/pilot';
const engine = createLumReelsEngine({ root: LR, workDir: mediaRoot, python: 'E:\\Downloads\\lumreels\\.venv-tts\\Scripts\\python.exe', expectHead: HEAD });
const clock = new FakeClock(new Date().toISOString());
const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine, creativeAgents: [], productionMediaRoot: mediaRoot });
const owner = svc.ownerPrincipal();
const WS = 'ws-main';
const CH = 'a6-pilot';
svc.createChannel(owner, WS, { ...WORK_REWIRED.channel, id: CH, name: 'A6 pilot (isolated)', handle: null }, WORK_REWIRED.brand, []);
svc.production.setPilotChannel(owner, WS, CH, true);
const rc = (receiptId: string, kind: string, source: string, license: string, licenseUrl: string | null, verifiedBy: string, restrictions = '') =>
  svc.production.addAssetReceipt(owner, WS, CH, { receiptId, kind, source, license, licenseUrl, attribution: '', restrictions, fileSha256: null, verifiedBy, status: 'CLEARED' });
rc('rr-voice-kokoro', 'VOICE', 'Kokoro-82M (hexgrad) via kokoro 0.9.4, local offline, voice am_michael', 'Apache-2.0', 'https://huggingface.co/hexgrad/Kokoro-82M', 'FILE_LICENSE', 'synthetic voice; disclose as synthesized');
rc('rr-music-lumreels', 'MUSIC', 'LumReels procedural music (chill, seed from bundle sha), generated at render', 'MIT', null, 'GENERATED_ORIGINAL');
rc('rr-sfx-lumreels', 'SFX', 'LumReels procedural SFX, generated at render', 'MIT', null, 'GENERATED_ORIGINAL');
rc('rr-font-ofl', 'FONT', 'Space Grotesk, Manrope, JetBrains Mono (LumReels engine/fonts/licenses)', 'OFL-1.1', 'https://openfontlicense.org', 'FILE_LICENSE');
rc('rr-engine-lumreels', 'CODE_ENGINE', 'LumReels 355da733 (MIT) + HyperFrames 0.9.102 (Apache-2.0) + GSAP 3.15.1', 'MIT; Apache-2.0; GSAP Standard no-charge', 'https://gsap.com/standard-license', 'FILE_LICENSE', 'GSAP: no-charge standard license, owner attestation pending');
const bundle = JSON.parse(fs.readFileSync(path.join(SRC, 'scene-r3', 'pilot_bundle.retimed.json'), 'utf8'));
const scene = ['index.html', 'audio.json'].map((p) => ({ path: p, content: fs.readFileSync(path.join(SRC, 'scene-r3', 'scene', p), 'utf8') }));
const requestId = 'pilot-kokoro-local-tts-v1';
svc.production.createRequest(owner, WS, CH, {
  schemaVersion: 'wr.production-request/1', requestId, channelId: CH, mode: 'ISOLATED_PILOT',
  pilotAuth: { grantedBy: 'DEV_TASK_A4', scope: 'production-only, no publish', note: 'A6 S6 NATIVE_AGENT Kokoro Short pilot r3 (timing-only retime to measured TTS), isolated workspace' },
  contentKey: 'pilot:kokoro-local-tts-v1', claimIds: bundle.claims.map((c: { id: string }) => c.id), language: 'en-US',
  format: { aspect: '9:16', width: 1080, height: 1920, fps: 30, targetSec: [30, 60] }, brandStyle: 'carbon black, electric lime, off-white',
  receipts: { rights: ['rr-voice-kokoro', 'rr-music-lumreels', 'rr-sfx-lumreels', 'rr-font-ofl', 'rr-engine-lumreels'] },
  budget: { maxModelCalls: 0, maxRenderMin: 15, maxDiskMB: 500 }, enginePin: { name: 'lumreels', head: HEAD, version: '0.1.0' },
  creative: { source: 'NATIVE_AGENT', bundle, scene }, quality: 'looks',
});
svc.production.start(owner, WS, CH, requestId);
const t0 = Date.now();
const log: string[] = [];
for (let i = 0, idle = 0; i < 60 && idle < 4; i++) {
  const c = svc.production.claim('a6-pipeline', 30 * 60_000);
  if (!c) { idle++; clock.advance(5_000); continue; }
  idle = 0;
  const s0 = Date.now();
  const r = await svc.production.execute(c, 'a6-pipeline');
  log.push(`${String(c.payload.stage)}#${c.fence} -> ${r} (${((Date.now() - s0) / 1000).toFixed(1)} s)`);
  console.log(log.at(-1));
}
const out = { wallSec: +((Date.now() - t0) / 1000).toFixed(1), log, status: svc.production.status(owner, WS, CH, requestId), artifacts: svc.production.artifacts(owner, WS, CH, requestId), receipts: svc.production.receipts(owner, WS, CH, requestId) };
fs.writeFileSync(path.join(BASE, 'pipeline-result.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.status, null, 1).slice(0, 3000));
