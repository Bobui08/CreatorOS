// WR-01.A7 VIDEO_08 proof pages (a7-13: agent loop guardrails). Builds a 1080x1540 local HTML page from REAL inputs only:
//   node proof-page.mjs tests <vitest-verbose.log> <out.html> --cmd "<the command that produced the log>"
//     keeps the passing-test lines and the summary of a real vitest run, byte for byte (only the test name after the last " > ")
//   node proof-page.mjs code <out.html> <file>:<line> [<file>:<line> ...]
//     shows the exact source lines with their file and line number
// No network, no dependencies. The page footer records the sha256 of every input it was built from.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const [mode, ...rest] = process.argv.slice(2);
const css = `html,body{margin:0;width:1080px;height:1540px;background:#0D0F12;color:#E6E4DD;overflow:hidden;font-family:Consolas,'Cascadia Mono',monospace}
#win{position:absolute;left:40px;right:40px;top:40px;bottom:40px;border-radius:28px;background:#14171C;border:2px solid #2A2E36;overflow:hidden}
#bar{height:76px;display:flex;align-items:center;padding:0 30px;background:#1B1F26;border-bottom:2px solid #2A2E36;font:600 28px Consolas,monospace;color:#8E929C}
#bar i{width:20px;height:20px;border-radius:50%;margin-right:12px;display:inline-block}
#body{padding:26px 34px;font:500 31px/1.42 Consolas,monospace;white-space:pre-wrap;word-break:break-word}
.cmd{color:#8E929C}.ok{color:#7EE787}.sum{color:#E6E4DD;font-weight:700}.ln{color:#5C6370;display:inline-block;width:96px;text-align:right;margin-right:22px}
.file{color:#8E929C;margin:22px 0 6px}.code{color:#E6E4DD}.kw{color:#FF7B72}
#foot{position:absolute;left:34px;right:34px;bottom:22px;font:500 22px Consolas,monospace;color:#5C6370}`;
let body = '';
let foot = '';
let title = '';
if (mode === 'tests') {
  const [log, out, flag, cmd] = rest;
  if (!log || !out || flag !== '--cmd' || !cmd) throw new Error('usage: proof-page.mjs tests <log> <out.html> --cmd "<cmd>"');
  const lines = fs.readFileSync(log, 'utf8').split(/\r?\n/);
  const passed = lines.filter((l) => /^ ✓ /.test(l)).map((l) => '✓ ' + l.slice(l.lastIndexOf(' > ') + 3));
  const summary = lines.filter((l) => /^\s+(Test Files|Tests)\s/.test(l)).map((l) => l.trim());
  if (!passed.length || summary.length < 2) throw new Error('log has no passing tests or no summary');
  title = 'terminal - vitest';
  body = `<span class="cmd">$ ${esc(cmd)}</span>\n\n` + passed.map((l) => `<span class="ok">${esc(l)}</span>`).join('\n\n') + '\n\n' + summary.map((l) => `<span class="sum">${esc(l)}</span>`).join('\n');
  foot = `real vitest output on this PC · log sha256 ${sha(log).slice(0, 16)}`;
  write(out);
} else if (mode === 'code') {
  const [out, ...refs] = rest;
  if (!out || !refs.length) throw new Error('usage: proof-page.mjs code <out.html> <file>:<line> ...');
  const files = new Map();
  for (const r of refs) {
    const i = r.lastIndexOf(':');
    const f = r.slice(0, i);
    const n = Number(r.slice(i + 1));
    const text = fs.readFileSync(f, 'utf8').split(/\r?\n/)[n - 1];
    if (text === undefined || !Number.isInteger(n)) throw new Error(`no line ${r}`);
    if (!files.has(f)) files.set(f, []);
    files.get(f).push([n, text.trim()]);
  }
  title = 'source - the real guardrail lines';
  body = [...files].map(([f, ls]) => `<div class="file">${esc(f.replace(/\\/g, '/'))}</div>` + ls.map(([n, t]) => `<span class="ln">${n}</span><span class="code">${esc(t)}</span>`).join('\n')).join('\n');
  foot = 'exact source lines · ' + [...files.keys()].map((f) => `${path.basename(f)} ${sha(f).slice(0, 12)}`).join(' · ');
  write(out);
} else throw new Error('mode must be tests or code');

function write(out) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body><div id="win"><div id="bar"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i>&nbsp;${esc(title)}</div><div id="body">${body}</div><div id="foot">${esc(foot)}</div></div></body></html>\n`;
  fs.writeFileSync(out, html);
  console.log(JSON.stringify({ ok: true, out, footer: foot }));
}
