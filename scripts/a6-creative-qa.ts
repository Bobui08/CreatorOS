// A6 V2: CREATIVE_PACING_QA for a compiled pilot (V1 or V2), measured, no network, no agent call.
// Usage: node scripts/a6-creative-qa.ts --bundle <bundle.json> --out <report.json> [--measured <measured-voice.json>]
//        [--capture <demo capture dir>] [--mp4 <master.mp4>] [--scene <scene dir: index.html must match the recompile>]
//        [--demo-cleared]
// Recompiles the scene deterministically to get its lineage (shots, captions, inserts). With --scene the recompiled
// index.html must be byte-identical to the rendered one, so the report is about the video that was actually rendered.
import fs from 'node:fs';
import path from 'node:path';
import { CreativeBundleSchema, sha256Hex } from '@wr/contracts';
import { compileScene, creativePacingQa, measureSceneChanges, visualStorytellingTemplate } from '@wr/production';
import { loadCapture } from './a6-demo-capture.ts';

const args = process.argv.slice(2);
const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const bundleFile = flag('--bundle'), out = flag('--out');
if (!bundleFile || !out) { console.error('usage: node scripts/a6-creative-qa.ts --bundle <bundle.json> --out <report.json> [...]'); process.exit(2); }
const b = CreativeBundleSchema.parse(JSON.parse(fs.readFileSync(bundleFile, 'utf8')));
const mFile = flag('--measured');
const measuredVoiceSec = mFile ? (JSON.parse(fs.readFileSync(mFile, 'utf8')) as { measuredVoiceSec: Record<string, number> }).measuredVoiceSec : undefined;
const capDir = flag('--capture');
const capture = capDir ? loadCapture(capDir) : undefined;
const c = compileScene(b, { ...(measuredVoiceSec ? { measuredVoiceSec } : {}), ...(capture ? { capture } : {}) });
const scene = flag('--scene');
let sceneMatch: string | null = null;
if (scene) {
  const rendered = sha256Hex(fs.readFileSync(path.join(scene, 'index.html'), 'utf8'));
  if (rendered !== c.lineage.filesSha256['index.html']) throw new Error(`recompiled index.html ${c.lineage.filesSha256['index.html']} != rendered ${rendered}`);
  sceneMatch = rendered;
}
const mp4 = flag('--mp4');
const pixelChanges = mp4 ? await measureSceneChanges('ffmpeg', mp4) : null;
const report = creativePacingQa({ bundle: b, lineage: c.lineage, ...(measuredVoiceSec ? { measuredVoiceSec } : {}), demoReceiptCleared: args.includes('--demo-cleared'), pixelChanges });
const full = { ...report, input: { bundleSha256: c.lineage.bundleSha256, compiler: c.lineage.compiler, renderedIndexSha256: sceneMatch, mp4: mp4 ? path.basename(mp4) : null, pixelChanges }, visualStorytelling: visualStorytellingTemplate() };
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(full, null, 2) + '\n');
console.log(`${report.kind} ${report.verdict}: ${report.shots} shots, ${report.visualEvents.length} visual events in ${report.totalSec}s`);
for (const k of report.checks) console.log(`  ${k.status.padEnd(12)} ${k.id.padEnd(22)} ${String(k.value).padEnd(28)} ${k.limit} ${k.detail}`);
