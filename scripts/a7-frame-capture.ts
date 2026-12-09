// A7 P1 (owner amendment A3, asset priorities 1-2): turn a REAL local demo into a hashed scene input. $0, no network.
//   node scripts/a7-frame-capture.ts --video <file.mp4> --at <sec> --out <dir> --id <artefactId> [--kind RENDERED_ANIMATION|SCREEN_RECORDING] [--crop W:H:X:Y] [--own-render]
//   node scripts/a7-frame-capture.ts --url <http://localhost:PORT/...|file:///...> --out <dir> --id <artefactId> [--wait-ms 800] [--width 1080] [--height 1920]
// Writes <dir>/<sha256>.png and <dir>/<id>.capture.json: the method, source, sha256, size, plus the brief artefact and the
// rights receipt input the owner can add. A video frame comes from ffmpeg (argument array, no shell). A page is loaded in
// Playwright's bundled Chromium; every request that is not file:, localhost, 127.0.0.1 or [::1] is aborted and counted, and
// any blocked request fails the capture (nothing remote may appear in proof). The receipt is CLEARED only with --own-render
// (a frame of a WR render of WR code); anything else is UNKNOWN until the owner clears it.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FRAME_CAPTURE_VERSION = 'wr.frame-capture/1';
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** A crop rectangle "W:H:X:Y" in pixels (W and H 16-8192, X and Y 0-8191), or null when the text is not one. */
export function parseCrop(s: string): { w: number; h: number; x: number; y: number } | null {
  const m = /^(\d{2,4}):(\d{2,4}):(\d{1,4}):(\d{1,4})$/.exec(s);
  if (!m) return null;
  const [w, h, x, y] = m.slice(1).map(Number) as [number, number, number, number];
  return w >= 16 && h >= 16 && w <= 8192 && h <= 8192 && x <= 8191 && y <= 8191 ? { w, h, x, y } : null;
}

/** Only local pages: file:, or http(s) on localhost / 127.0.0.1 / [::1] (any port). */
export function isLocalUrl(u: string): boolean {
  let x: URL;
  try {
    x = new URL(u);
  } catch {
    return false;
  }
  if (x.protocol === 'file:') return true;
  if (x.protocol === 'data:' || x.protocol === 'blob:') return true;
  return (x.protocol === 'http:' || x.protocol === 'https:') && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname) && !x.username && !x.password;
}
/** Width and height from a PNG IHDR (throws on anything that is not a PNG). */
export function pngSize(b: Buffer): { width: number; height: number } {
  if (b.length < 24 || !b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || b.toString('latin1', 12, 16) !== 'IHDR') throw new Error('not a PNG');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function framePng(video: string, at: number, crop: { w: number; h: number; x: number; y: number } | null): Buffer {
  if (!fs.statSync(video).isFile()) throw new Error('video is not a file');
  const vf = crop ? ['-vf', `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`] : [];
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', at.toFixed(3), '-i', video, ...vf, '-frames:v', '1', '-f', 'image2', '-vcodec', 'png', 'pipe:1'], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000, shell: false });
  if (r.status !== 0 || !r.stdout?.length) throw new Error(`ffmpeg frame failed: ${String(r.stderr ?? '').slice(0, 300)}`);
  return r.stdout;
}

async function pagePng(url: string, o: { waitMs: number; width: number; height: number }): Promise<{ png: Buffer; blocked: string[] }> {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ headless: true });
  const blocked: string[] = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: o.width, height: o.height }, acceptDownloads: false, serviceWorkers: 'block' });
    await ctx.route('**/*', (route) => {
      const u = route.request().url();
      if (isLocalUrl(u)) return route.continue();
      blocked.push(u.slice(0, 120));
      return route.abort('blockedbyclient');
    });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
    await page.waitForTimeout(o.waitMs);
    const png = await page.screenshot({ type: 'png', fullPage: false });
    return { png, blocked };
  } finally {
    await browser.close();
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const flag = (k: string, d = '') => (argv.includes(k) ? (argv[argv.indexOf(k) + 1] ?? d) : d);
  const out = flag('--out'), id = flag('--id'), video = flag('--video'), url = flag('--url');
  if (!out || !ID.test(id) || (!video === !url)) throw new Error('usage: --out <dir> --id <artefactId> and exactly one of --video <mp4> --at <sec> | --url <local url>');
  let png: Buffer, method: Record<string, unknown>, kind: string;
  if (video) {
    const at = Number(flag('--at', 'NaN'));
    if (!Number.isFinite(at) || at < 0) throw new Error('--at <seconds> is required with --video');
    kind = flag('--kind', 'RENDERED_ANIMATION');
    if (!['RENDERED_ANIMATION', 'SCREEN_RECORDING'].includes(kind)) throw new Error('--kind must be RENDERED_ANIMATION or SCREEN_RECORDING');
    const cropArg = flag('--crop');
    const crop = cropArg ? parseCrop(cropArg) : null;
    if (cropArg && !crop) throw new Error('--crop must be W:H:X:Y in pixels (W and H 16-8192)');
    png = framePng(video, at, crop);
    if (crop) { const got = pngSize(png); if (got.width !== crop.w || got.height !== crop.h) throw new Error(`the crop does not fit the frame (got ${got.width}x${got.height})`); }
    const vsha = crypto.createHash('sha256').update(fs.readFileSync(video)).digest('hex');
    method = { tool: 'ffmpeg', video: path.basename(video), videoSha256: vsha, atSec: at, crop };
  } else {
    if (!isLocalUrl(url) || url.startsWith('data:') || url.startsWith('blob:')) throw new Error('--url must be a local page (file:, localhost, 127.0.0.1, [::1])');
    kind = 'DEMO_CAPTURE';
    const r = await pagePng(url, { waitMs: Number(flag('--wait-ms', '800')), width: Number(flag('--width', '1080')), height: Number(flag('--height', '1920')) });
    if (r.blocked.length) throw new Error(`the page asked for ${r.blocked.length} remote resource(s) (blocked, capture refused): ${r.blocked.slice(0, 3).join(', ')}`);
    png = r.png;
    method = { tool: 'playwright-chromium', url, networkBlocked: 0 };
  }
  const size = pngSize(png);
  const sha256 = crypto.createHash('sha256').update(png).digest('hex');
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, `${sha256}.png`);
  fs.writeFileSync(file, png);
  const own = argv.includes('--own-render') && !!video;
  const receiptId = `rc-${id}`.slice(0, 64);
  const record = {
    version: FRAME_CAPTURE_VERSION, kind, sha256, bytes: png.length, ...size, method,
    artefact: { id, kind, description: video ? `Frame at ${method.atSec} s of ${path.basename(video)}${method.crop ? ` (crop ${(method.crop as { w: number }).w}x${(method.crop as { h: number }).h})` : ''}` : `Local page ${url}`, source: video ? `${path.basename(video)} sha256 ${String(method.videoSha256).slice(0, 16)} @ ${method.atSec}s` : url.slice(0, 300), sha256, receiptId },
    receipt: {
      receiptId, kind: 'DEMO_CAPTURE', source: `Captured locally by scripts/a7-frame-capture.ts (${String(method.tool)})`, license: own ? 'WR original (rendered from WR code)' : 'UNVERIFIED: owner must confirm the page content rights',
      licenseUrl: null, attribution: '', restrictions: 'Still frame of a local run; shown as recorded', fileSha256: sha256, verifiedBy: own ? 'GENERATED_ORIGINAL' : 'OWNER_ATTESTATION', status: own ? 'CLEARED' : 'UNKNOWN',
    },
  };
  fs.writeFileSync(path.join(out, `${id}.capture.json`), JSON.stringify(record, null, 2) + '\n');
  process.stdout.write(`${JSON.stringify({ ok: true, file, sha256, ...size, status: record.receipt.status })}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    process.stderr.write(`frame capture failed: ${(e as Error).message}\n`);
    process.exit(1);
  });
}
