// WR-01.A7 video06 demo: a reusable chart template. It reads a CSV file AS IS (inlined byte for byte into the page) and
// draws an animated horizontal bar chart, 1080x1540. No network, no dependencies. The page shows the CSV rows above the chart.
//   node docs/wr-01/a7/video06/csv-chart.mjs <file.csv> <out.html> [--mark <row label>]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [csvPath, outPath, ...rest] = process.argv.slice(2);
if (!csvPath || !outPath) throw new Error('usage: csv-chart.mjs <file.csv> <out.html> [--mark <label>]');
const mark = rest[0] === '--mark' ? String(rest[1] ?? '') : '';
const csv = fs.readFileSync(csvPath, 'utf8');
const sha = crypto.createHash('sha256').update(fs.readFileSync(csvPath)).digest('hex');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const html = `<!doctype html><html><head><meta charset="utf-8"><title>csv chart</title><style>
html,body{margin:0;width:1080px;height:1540px;background:#0B0B0C;color:#E6E4DD;font-family:'Segoe UI',Arial,sans-serif;overflow:hidden}
#file{position:absolute;left:60px;right:60px;top:40px;border-radius:28px;background:#17181B;border:2px solid #2A2C31;padding:22px 34px 26px}
#file .nm{font:600 30px Consolas,monospace;color:#8E8C86;margin-bottom:12px}
#file pre{margin:0;font:600 40px/1.38 Consolas,monospace;color:#E6E4DD}
#file pre b{color:#0B0B0C;background:#C8F04A;border-radius:8px;padding:0 8px}
#chart{position:absolute;left:60px;right:60px;top:700px;height:800px}
.row{display:flex;align-items:center;height:132px}
.lab{width:270px;font:700 40px 'Segoe UI',Arial,sans-serif;text-align:right;padding-right:26px}
.bar{height:92px;border-radius:0 20px 20px 0;background:#C8F04A;width:0;transition:width 900ms cubic-bezier(.2,.8,.2,1)}
.val{font:800 46px 'Segoe UI',Arial,sans-serif;padding-left:20px;white-space:nowrap}
.row.mark .bar{background:#FF7A45}
</style></head><body>
<div id="file"><div class="nm">${esc(path.basename(csvPath))}</div><pre id="csv"></pre></div>
<div id="chart"></div>
<script type="text/csv" id="src">${esc(csv)}</script>
<script>
// the chart is built only from the CSV text above (sha256 ${sha})
var text = document.getElementById('src').textContent, mark = ${JSON.stringify(mark)};
var lines = text.trim().split(/\\r?\\n/), rows = lines.slice(1).map(function (l) { var c = l.split(','); return { k: c[0], v: Number(c[1]) }; });
document.getElementById('csv').innerHTML = lines.map(function (l) { var k = l.split(',')[0]; return k === mark ? '<b>' + l + '</b>' : l; }).join('\\n');
var max = Math.max.apply(null, rows.map(function (r) { return r.v; })), ch = document.getElementById('chart');
rows.forEach(function (r) {
  var d = document.createElement('div'); d.className = 'row' + (r.k === mark ? ' mark' : '');
  d.innerHTML = '<div class="lab">' + r.k + '</div><div class="bar"></div><div class="val">' + r.v + ' h</div>';
  ch.appendChild(d);
  requestAnimationFrame(function () { requestAnimationFrame(function () { d.querySelector('.bar').style.width = Math.round(560 * r.v / max) + 'px'; }); });
});
</script></body></html>
`;
fs.writeFileSync(outPath, html);
console.log(JSON.stringify({ ok: true, out: outPath, csv: csvPath, csvSha256: sha, rows: csv.trim().split(/\r?\n/).length - 1 }));
