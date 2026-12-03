/** One-off (A2): move over-long `discovery` research notes (>300 chars, the frozen wr.youtube-channels/1 limit) into
 * raw/youtube-channels-discovery-notes.md verbatim, and leave a <=300-char lead plus a pointer in the CSV. No data invented. */
import fs from 'node:fs';
import path from 'node:path';
import { parseCsv, toCsv } from '@wr/research';
const RAW = path.resolve(import.meta.dirname, '..', 'docs', 'wr-01', 'a2', 'dossier', 'raw');
const f = path.join(RAW, 'youtube-channels.csv');
const t = parseCsv(fs.readFileSync(f));
const di = t.header.indexOf('discovery');
const notes: string[] = ['# Full discovery notes for youtube-channels.csv', '', 'Verbatim notes moved out of the CSV because `discovery` is limited to 300 characters (IMPORT_FORMATS.md, wr.youtube-channels/1).', ''];
let moved = 0;
for (const r of t.rows) {
  const d = r[di]!;
  if (d.length <= 300) continue;
  notes.push(`## ${r[0]}`, '', d, '');
  const ptr = ` [full note: youtube-channels-discovery-notes.md#${r[0]}]`;
  let lead = d.slice(0, 300 - ptr.length - 1);
  lead = lead.slice(0, Math.max(lead.lastIndexOf(' '), 1)) + '…';
  r[di] = lead + ptr;
  moved++;
}
fs.writeFileSync(path.join(RAW, 'youtube-channels-discovery-notes.md'), notes.join('\n'));
fs.writeFileSync(f, toCsv(t.header, t.rows).replace(/\r\n/g, '\n'));
console.log(`moved ${moved} notes`);
