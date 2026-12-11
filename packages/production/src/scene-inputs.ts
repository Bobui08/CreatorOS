/**
 * A7 P1 (amendment A3, visual asset intelligence): the only way a picture or a code listing reaches a compiled scene.
 * A brief artefact names a file by sha256; the file lives in the channel's content-addressed input folder
 * (<media>/<ws>/<ch>/_inputs/<sha256>.<ext>). Before the compiler sees anything, every artefact a shot uses is:
 *   - a brief artefact of a kind that shot can show (code_view: CODE_FILE; screen_capture: a recording; image: IMAGE),
 *   - present on disk as a regular file whose bytes hash to the brief's sha256 (the file name is not trusted),
 *   - a real PNG / JPEG / WebP (magic bytes, not the extension) or UTF-8 text for code, under a size cap,
 *   - covered by a CLEARED rights receipt (effective rights) of a matching kind that names this exact file hash.
 * code_view lines must appear verbatim, in order, in the hashed file, and none may look like a credential.
 * The result carries an asset manifest (source, hash, rights, shot mapping) that is written next to the storyboard.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { artefactTier, redact, type CreativeBundle, type ProductionRequest } from '@wr/contracts';
import type { SceneInputs, SceneMedia } from './scene-shots.ts';

export type BriefArtefact = NonNullable<NonNullable<ProductionRequest['brief']>['artefacts']>[number];
export type BriefFact = NonNullable<ProductionRequest['brief']>['facts'][number];
/** The receipt as the queue sees it now (effective rights: revocations, supersessions and expiries applied). */
export interface InputReceipt { receiptId: string; kind: string; status: string; fileSha256: string | null; license: string; attribution: string; source: string }

export const SCENE_INPUT_LIMITS = Object.freeze({ mediaBytes: 4 * 1024 * 1024, totalMediaBytes: 12 * 1024 * 1024, codeBytes: 256 * 1024, creditChars: 60, excerptLines: 30, excerptChars: 1500 });
/** Recordings a screen_capture may show (a still frame of the real thing). */
export const CAPTURE_ARTEFACT_KINDS: ReadonlySet<string> = new Set(['DEMO_CAPTURE', 'SCREEN_RECORDING', 'RENDERED_ANIMATION', 'BEFORE_AFTER']);
const RECEIPT_KINDS = { code: ['CODE_ENGINE'], capture: ['DEMO_CAPTURE', 'FOOTAGE'], image: ['IMAGE'] } as const;
const CODE_EXT = new Set(['js', 'mjs', 'ts', 'html', 'css', 'py', 'ps1', 'json', 'txt', 'md']);
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp']);
const SHA = /^[0-9a-f]{64}$/;

export interface AssetManifestEntry {
  artefactId: string; artefactKind: string; use: 'code' | 'capture' | 'image'; sha256: string; bytes: number; sceneFile: string | null; source: string;
  receiptId: string; receiptKind: string; rightsStatus: string; license: string; attribution: string; shots: Array<{ beatId: string; shot: number; type: string }>;
}
export interface AssetManifest { schema: 'wr.asset-manifest/1'; artefacts: AssetManifestEntry[] }

/** Image type from magic bytes (never from the file name). */
export function sniffImage(b: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Pixel size from the image header (PNG IHDR, JPEG SOFn, WebP VP8/VP8L/VP8X); null when unreadable or outside 16-8192 px. */
export function imageSize(b: Buffer): { width: number; height: number } | null {
  const ok = (w: number, h: number) => (w >= 16 && h >= 16 && w <= 8192 && h <= 8192 ? { width: w, height: h } : null);
  const ext = sniffImage(b);
  if (ext === 'png') return b.length >= 24 && b.toString('latin1', 12, 16) === 'IHDR' ? ok(b.readUInt32BE(16), b.readUInt32BE(20)) : null;
  if (ext === 'jpg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1]!;
      if (m === 0xff) { i += 1; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return ok(b.readUInt16BE(i + 7), b.readUInt16BE(i + 5));
      if (m === 0xd9 || m === 0xda) return null;
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  if (ext === 'webp' && b.length >= 30) {
    const c = b.toString('latin1', 12, 16);
    if (c === 'VP8 ') return ok(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
    if (c === 'VP8L' && b[20] === 0x2f) return ok(1 + (((b[22]! & 0x3f) << 8) | b[21]!), 1 + (((b[24]! & 0x0f) << 10) | (b[23]! << 2) | ((b[22]! & 0xc0) >> 6)));
    if (c === 'VP8X') return ok(1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3));
  }
  return null;
}

/** The one regular file named <sha256>.<ext> inside `dir` (no links, no second candidate), or a reason it is not usable. */
export function inputFileFor(dir: string, sha: string): { file: string; ext: string } | { problem: string } {
  if (!SHA.test(sha)) return { problem: 'not a sha256' };
  if (!fs.existsSync(dir)) return { problem: 'input folder missing' };
  const names = fs.readdirSync(dir).filter((n) => n.toLowerCase().startsWith(`${sha}.`) && /^[0-9a-f]{64}\.[a-z0-9]{1,5}$/i.test(n));
  if (names.length !== 1) return { problem: names.length ? 'several files share the hash' : 'file missing' };
  const file = path.join(dir, names[0]!);
  const st = fs.lstatSync(file);
  if (st.isSymbolicLink() || !st.isFile()) return { problem: 'not a regular file' };
  const real = fs.realpathSync(file), root = fs.realpathSync(dir);
  if (path.dirname(real) !== root) return { problem: 'outside the input folder' };
  return { file, ext: path.extname(names[0]!).slice(1).toLowerCase() };
}

/** Lines of a text file as a code_view would show them (tabs as two spaces, no trailing spaces). */
export const codeFileLines = (text: string): string[] => text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\t/g, '  ').trimEnd());
/** First problem with code lines claimed from a file: each must appear verbatim, in order, and look like no credential. */
export function codeLinesProblem(fileText: string, lines: readonly string[]): string | null {
  const file = codeFileLines(fileText);
  let at = 0;
  for (const [k, raw] of lines.entries()) {
    const l = raw.trimEnd();
    if (redact(l) !== l) return `line ${k + 1} looks like a credential or a private path`;
    if (!l.trim()) continue;
    let j = at;
    while (j < file.length && file[j] !== l) j++;
    if (j >= file.length) return `line ${k + 1} is not in the file (in order, verbatim)`;
    at = j + 1;
  }
  return null;
}

/** "github.com, 2026-12-08": where a fact on screen comes from (host of a URL source, else the source text). */
export function factSourceLabels(facts: readonly BriefFact[]): Record<string, string> {
  const host = (s: string) => {
    try {
      return new URL(s).hostname.replace(/^www\./, '');
    } catch {
      // not a URL: a local source, cut at a word boundary (never mid-word)
      const t = s.trim().replace(/\s+/g, ' ');
      if (t.length <= 40) return t;
      const head = t.slice(0, 41), cut = head.replace(/\s+\S*$/, '');
      return `${cut !== head && cut.length >= 12 ? cut : t.slice(0, 40)}\u2026`;
    }
  };
  return Object.fromEntries(facts.map((f) => [f.id, `${host(f.source)}, ${f.retrievedAt.slice(0, 10)}`]));
}

const useOf = (shotType: string): 'code' | 'capture' | 'image' | null => (shotType === 'code_view' ? 'code' : shotType === 'screen_capture' ? 'capture' : shotType === 'image' ? 'image' : null);
const kindFits = (use: 'code' | 'capture' | 'image', kind: string) => (use === 'code' ? kind === 'CODE_FILE' : use === 'capture' ? CAPTURE_ARTEFACT_KINDS.has(kind) : kind === 'IMAGE');

/** The artefact ids the bundle's shots put on screen, with where (beat, shot) and how (code / capture / image). */
export function artefactUses(b: CreativeBundle): Map<string, Array<{ beatId: string; shot: number; type: string; use: 'code' | 'capture' | 'image' }>> {
  const out = new Map<string, Array<{ beatId: string; shot: number; type: string; use: 'code' | 'capture' | 'image' }>>();
  for (const x of b.beats) for (const [j, sh] of (x.shots ?? []).entries()) {
    const id = sh.code?.artefactId ?? sh.media?.artefactId;
    const use = useOf(sh.type);
    if (!id || !use) continue;
    out.set(id, [...(out.get(id) ?? []), { beatId: x.id, shot: j + 1, type: sh.type, use }]);
  }
  return out;
}

/** Resolve, check and load every artefact the bundle shows. Any problem means the storyboard is blocked (nothing is guessed). */
export function resolveSceneInputs(i: { bundle: CreativeBundle; brief: ProductionRequest['brief'] | undefined; inputsDir: string; receipts: ReadonlyMap<string, InputReceipt>; /** A7 quality-first: required proof the native page must show even if no shot names it */ require?: ReadonlyArray<{ id: string; use: 'capture' | 'image' }> }): { inputs: SceneInputs; manifest: AssetManifest; problems: string[] } {
  const problems: string[] = [];
  const inputs: SceneInputs = { media: {}, code: {}, factSources: factSourceLabels(i.brief?.facts ?? []) };
  const manifest: AssetManifest = { schema: 'wr.asset-manifest/1', artefacts: [] };
  const byId = new Map((i.brief?.artefacts ?? []).map((a) => [a.id, a]));
  let mediaTotal = 0;
  const allUses = artefactUses(i.bundle);
  for (const r of i.require ?? []) if (!allUses.has(r.id)) allUses.set(r.id, [{ use: r.use, type: 'required proof' } as never]);
  for (const [id, uses] of allUses) {
    const a = byId.get(id);
    const bad = (p: string) => problems.push(`${id}: ${p}`);
    if (!a) { bad('not a brief artefact'); continue; }
    // A7 CR-03: internal verification evidence stays in receipts and manifests; it is never put on screen
    if (artefactTier(a) === 'INTERNAL') { bad('tier INTERNAL: verification evidence is kept in receipts, never shown in the video'); continue; }
    const kinds = [...new Set(uses.map((u) => u.use))];
    if (kinds.length !== 1) { bad(`shown as ${kinds.join(' and ')}`); continue; }
    const use = kinds[0]!;
    if (!kindFits(use, a.kind)) { bad(`a ${a.kind} artefact cannot be shown by ${uses[0]!.type}`); continue; }
    if (!a.sha256) { bad('the brief gives no sha256'); continue; }
    if (!a.receiptId) { bad('the brief names no rights receipt'); continue; }
    const r = i.receipts.get(a.receiptId);
    if (!r) { bad(`receipt ${a.receiptId} not found`); continue; }
    if (r.status !== 'CLEARED') { bad(`receipt ${a.receiptId} is ${r.status}, not CLEARED`); continue; }
    if (!(RECEIPT_KINDS[use] as readonly string[]).includes(r.kind)) { bad(`receipt ${a.receiptId} is ${r.kind}; ${use} needs ${RECEIPT_KINDS[use].join(' or ')}`); continue; }
    if (r.fileSha256 !== a.sha256) { bad(`receipt ${a.receiptId} does not name this file's sha256`); continue; }
    const f = inputFileFor(i.inputsDir, a.sha256);
    if ('problem' in f) { bad(`input file: ${f.problem}`); continue; }
    const size = fs.statSync(f.file).size;
    if (size > (use === 'code' ? SCENE_INPUT_LIMITS.codeBytes : SCENE_INPUT_LIMITS.mediaBytes)) { bad(`file is ${size} bytes (over the cap)`); continue; }
    const bytes = fs.readFileSync(f.file);
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== a.sha256) { bad('file bytes do not match the sha256'); continue; }
    let sceneFile: string | null = null;
    if (use === 'code') {
      if (!CODE_EXT.has(f.ext)) { bad(`.${f.ext} is not a code file type`); continue; }
      const text = bytes.toString('utf8');
      if (bytes.includes(0) || !Buffer.from(text, 'utf8').equals(bytes)) { bad('code file is not UTF-8 text'); continue; }
      let codeBad: string | null = null;
      for (const x of i.bundle.beats) for (const sh of x.shots ?? []) if (sh.code?.artefactId === id) codeBad ??= codeLinesProblem(text, sh.code.lines);
      if (codeBad) { bad(codeBad); continue; }
      inputs.code![id] = { sha256: a.sha256, name: path.basename(a.source.replace(/\\/g, '/')).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40) || `${a.sha256.slice(0, 12)}.${f.ext}` };
    } else {
      const ext = sniffImage(bytes);
      if (!ext || !IMAGE_EXT.has(f.ext)) { bad('not a PNG, JPEG or WebP image'); continue; }
      const size = imageSize(bytes);
      if (!size) { bad('image size unreadable or outside 16-8192 px'); continue; }
      mediaTotal += bytes.length;
      if (mediaTotal > SCENE_INPUT_LIMITS.totalMediaBytes) { bad('pictures exceed the total size cap'); continue; }
      // a local capture says how it was made (a WR render is not a recording); anything else credits its attribution or licence
      const local = r.kind === 'DEMO_CAPTURE' ? (a.kind === 'RENDERED_ANIMATION' ? 'Rendered on this PC' : 'Recorded on this PC') : '';
      const credit = [local, r.attribution.trim() || (local ? '' : r.license)].filter(Boolean).join(' \u00b7 ').slice(0, SCENE_INPUT_LIMITS.creditChars);
      inputs.media![id] = { bytes, ext, sha256: a.sha256, kind: use, credit, ...size } satisfies SceneMedia;
      sceneFile = `assets/media-${a.sha256.slice(0, 16)}.${ext}`;
    }
    manifest.artefacts.push({ artefactId: id, artefactKind: a.kind, use, sha256: a.sha256, bytes: bytes.length, sceneFile, source: a.source, receiptId: r.receiptId, receiptKind: r.kind, rightsStatus: r.status, license: r.license, attribution: r.attribution, shots: uses.map(({ beatId, shot, type }) => ({ beatId, shot, type })) });
  }
  return { inputs, manifest, problems };
}

/**
 * What an agent may copy from: the first lines of each hashed CODE_FILE artefact (verified, redacted lines dropped,
 * tabs as two spaces, each line <= 44 chars kept whole). Missing or mismatched files give no excerpt (never a guess).
 */
export function artefactExcerpts(artefacts: readonly BriefArtefact[], inputsDir: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const a of artefacts) {
    // A7 review: INTERNAL evidence is never offered to the script agent as text it may put on screen
    if (a.kind !== 'CODE_FILE' || !a.sha256 || artefactTier(a) === 'INTERNAL') continue;
    const f = inputFileFor(inputsDir, a.sha256);
    if ('problem' in f || !CODE_EXT.has(f.ext) || fs.statSync(f.file).size > SCENE_INPUT_LIMITS.codeBytes) continue;
    const bytes = fs.readFileSync(f.file);
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== a.sha256 || bytes.includes(0)) continue;
    const lines: string[] = [];
    let chars = 0;
    for (const l of codeFileLines(bytes.toString('utf8'))) {
      if (lines.length >= SCENE_INPUT_LIMITS.excerptLines || chars + l.length > SCENE_INPUT_LIMITS.excerptChars) break;
      if (redact(l) !== l || l.length > 44 || !/^[\x20-\x7E]*$/.test(l)) continue;
      lines.push(l);
      chars += l.length;
    }
    if (lines.length) out[a.id] = lines;
  }
  return out;
}

/** Copy a local file into the content-addressed input folder (image or code, size-capped). Returns its sha256 name. */
export function importSceneInput(inputsDir: string, src: string): { sha256: string; ext: string; bytes: number; file: string } {
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink() || !st.isFile()) throw new Error('input must be a regular file');
  if (st.size > SCENE_INPUT_LIMITS.mediaBytes) throw new Error(`input is ${st.size} bytes (cap ${SCENE_INPUT_LIMITS.mediaBytes})`);
  const bytes = fs.readFileSync(src);
  const img = sniffImage(bytes);
  const given = path.extname(src).slice(1).toLowerCase();
  let ext: string;
  if (img) ext = img;
  else {
    if (!CODE_EXT.has(given)) throw new Error('input is neither a PNG/JPEG/WebP image nor a known code/text file');
    if (bytes.length > SCENE_INPUT_LIMITS.codeBytes || bytes.includes(0) || !Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes)) throw new Error('code input must be UTF-8 text under the cap');
    ext = given;
  }
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  fs.mkdirSync(inputsDir, { recursive: true });
  // one file per hash: the same bytes imported again (under any name) reuse the stored file
  const have = inputFileFor(inputsDir, sha256);
  if (!('problem' in have)) return { sha256, ext: have.ext, bytes: bytes.length, file: have.file };
  const file = path.join(inputsDir, `${sha256}.${ext}`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes, { flag: 'wx' });
  return { sha256, ext, bytes: bytes.length, file };
}
