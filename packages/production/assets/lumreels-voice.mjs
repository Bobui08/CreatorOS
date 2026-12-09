// WR-01.A7 audio-first (owner amendment A1): synthesize the scene's narration with the PINNED LumReels engine's own Kokoro
// path BEFORE the storyboard is laid out, so beats are timed on measured speech. No edge-tts fallback (fallback: false);
// the WR offline guard (sitecustomize on PYTHONPATH) is inherited by the Python child. Writes nothing outside workDir.
// Usage: node lumreels-voice.mjs <engineRoot> <request.json> <workDir>
//   request.json: { "speaker": "am_michael", "lines": [{ "t": 0.15, "text": "...", "say": "..." }] }
// Prints exactly one result line: WRVOICE {"ok":true,"lines":[{"i","t","text","spoken","file","dur"}]} (or ok:false + error).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, reqFile, workDir] = process.argv.slice(2);
const emit = (o) => process.stdout.write('\nWRVOICE ' + JSON.stringify(o) + '\n');
try {
  if (!root || !reqFile || !workDir) throw new Error('usage: lumreels-voice.mjs <engineRoot> <request.json> <workDir>');
  const req = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
  if (!/^[ab][fm]_[a-z]+$/.test(String(req.speaker))) throw new Error('speaker must be one Kokoro voice id');
  const lines = (Array.isArray(req.lines) ? req.lines : []).map((l) => ({ t: Number(l.t), text: String(l.text ?? ''), ...(l.say ? { say: String(l.say) } : {}) }));
  if (!lines.length) throw new Error('no voice lines');
  const voice = await import(pathToFileURL(path.join(root, 'engine', 'audio', 'voice.mjs')).href);
  const out = await voice.synthVoice(lines, path.resolve(workDir), { engine: 'kokoro', voice: req.speaker, fallback: false, log: (m) => process.stderr.write(String(m) + '\n') });
  emit({ ok: true, lines: out.map((x, i) => ({ i, t: x.t, text: x.text, spoken: x.spoken, file: path.basename(x.file), dur: x.dur })) });
} catch (e) {
  emit({ ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) });
  process.exitCode = 1;
}
