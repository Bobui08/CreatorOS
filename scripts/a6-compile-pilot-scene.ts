// A6 S6: recompiles a saved creative bundle into a LumReels scene without calling any agent (no network, no cost).
// Usage: node scripts/a6-compile-pilot-scene.ts <pilot_bundle.json> <outDir> [--tts-dir <render attempt out/audio dir>]
// Writes <outDir>/scene/index.html, <outDir>/scene/audio.json, <outDir>/scene_lineage.json and, with --tts-dir,
// <outDir>/measured-voice.json (the measured Kokoro line lengths used to retime the beats; bundle text unchanged).
import fs from 'node:fs';
import path from 'node:path';
import { CreativeBundleSchema } from '@wr/contracts';
import { compileScene, retimeBundle } from '@wr/production';

const args = process.argv.slice(2);
const ti = args.indexOf('--tts-dir');
const ttsDir = ti >= 0 ? args[ti + 1] : undefined;
const [bundleFile, outDir] = args.filter((_, i) => ti < 0 || (i !== ti && i !== ti + 1));
if (!bundleFile || !outDir || (ti >= 0 && !ttsDir)) {
  console.error('usage: node scripts/a6-compile-pilot-scene.ts <pilot_bundle.json> <outDir> [--tts-dir <dir>]');
  process.exit(2);
}
const parsed = CreativeBundleSchema.safeParse(JSON.parse(fs.readFileSync(bundleFile, 'utf8')));
if (!parsed.success) {
  console.error('bundle invalid:', parsed.error.issues.slice(0, 5));
  process.exit(1);
}
const b = parsed.data;
let measuredVoiceSec: Record<string, number> | undefined;
if (ttsDir) {
  // LumReels writes one TTS job per voice line, in audio.json order (= bundle voice line order); voice-meta.json holds
  // the measured length of each output file.
  const jobs = JSON.parse(fs.readFileSync(path.join(ttsDir, 'tts-jobs.json'), 'utf8')) as Array<{ out: string }>;
  const meta = JSON.parse(fs.readFileSync(path.join(ttsDir, 'voice-meta.json'), 'utf8')) as Record<string, { dur: number }>;
  if (jobs.length !== b.voice.lines.length) throw new Error(`tts jobs (${jobs.length}) != voice lines (${b.voice.lines.length})`);
  measuredVoiceSec = {};
  jobs.forEach((j, i) => {
    const file = path.basename(j.out).replace(/\.raw\.wav$/, '.wav');
    const dur = meta[file]?.dur;
    if (typeof dur !== 'number') throw new Error(`no measured length for ${file}`);
    measuredVoiceSec![b.voice.lines[i]!.beatId] = Math.round(dur * 1000) / 1000;
  });
}
const c = compileScene(b, measuredVoiceSec ? { measuredVoiceSec } : {});
fs.mkdirSync(path.join(outDir, 'scene'), { recursive: true });
for (const f of c.files) fs.writeFileSync(path.join(outDir, 'scene', f.path), f.content);
fs.writeFileSync(path.join(outDir, 'scene_lineage.json'), JSON.stringify(c.lineage, null, 2) + '\n');
if (measuredVoiceSec) {
  const r = retimeBundle(b, c.lineage);
  const chk = CreativeBundleSchema.safeParse(r.bundle);
  if (!chk.success) throw new Error(`retimed bundle invalid: ${chk.error.issues.map((i) => i.message).join('; ')}`);
  fs.writeFileSync(path.join(outDir, 'pilot_bundle.retimed.json'), JSON.stringify(chk.data, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'timing-only-diff.json'), JSON.stringify({ note: 'only beat times changed (measured TTS); all text unchanged', diff: r.timingOnlyDiff }, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'measured-voice.json'), JSON.stringify({ source: 'LumReels voice-meta.json of the r2 render attempt (Kokoro am_michael, local)', measuredVoiceSec }, null, 2) + '\n');
}
console.log(`scene compiled: ${c.lineage.beats.length} beats, ${c.lineage.totalSec}s, timing ${c.lineage.timing.source}, retimed ${c.lineage.timing.retimed.map((r) => `${r.beatId} ${r.plannedSec}->${r.sec}`).join(' ') || 'none'}, fitIssues ${c.lineage.fitIssues.length}`);
