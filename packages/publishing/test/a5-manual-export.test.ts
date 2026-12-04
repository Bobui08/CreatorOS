// WR-01.A5 S6: TikTok manual package (Track P). Local files only; the MP4 is referenced, never copied.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { digest, sha256Hex, type MasterRef, type MetadataManifest } from '@wr/contracts';
import { buildManifest, buildTikTokManualPackage, type ChannelPolicy, type CreativeInput } from '../src/a5/index.ts';

const MASTER: MasterRef = { contentId: 'c1', revision: 2, sha256: 'a'.repeat(64), bytes: 1_234_567, durationSec: 45, width: 1080, height: 1920, label: 'FIXTURE' };
const POLICY: ChannelPolicy = {
  workspaceId: 'ws1',
  channelId: 'ch1',
  locale: 'en-US',
  timezone: 'America/New_York',
  tiktok: { defaultHashtags: ['#aitools'] },
  youtube: { categoryId: '28', defaultTags: ['ai tools'] },
  allowedUrlHosts: ['example.com'],
  affiliateDisclosureText: 'Disclosure: I may earn a commission from links in this post.',
  syntheticDisclosureText: 'This video contains AI-generated media.',
  paidPromotionDisclosureText: 'Paid partnership.',
};
const CREATIVE: CreativeInput = {
  kind: 'FIXTURE',
  title: 'Three automation habits',
  hook: 'Your inbox does not need you every minute.',
  beats: ['Batch replies twice a day.'],
  cta: 'Try one this week.',
  claims: [],
  affiliate: { urls: ['https://go.example.com/tool'] },
  paidPromotion: false,
  syntheticMedia: true, madeForKids: false,
};
const manifest = buildManifest(MASTER, POLICY, CREATIVE, { tiktok: { scheduleUtc: '2026-12-10T15:00:00Z' } }).manifest!;
const OPTS = { spoolRelPath: 'spool/c1-r2.mp4', displayZones: ['Asia/Ho_Chi_Minh'] };

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'wr-a5-tt-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('A5 TikTok manual package (S6)', () => {
  it('writes caption, metadata, instructions and checksums; references (not copies) the master', () => {
    const out = tmp();
    const pkg = buildTikTokManualPackage(manifest, MASTER, { ...OPTS, outDir: out });
    expect(pkg.dir).toBe(join(out, 'tiktok-manual-c1-r2'));
    expect(readdirSync(pkg.dir).sort()).toEqual(['INSTRUCTIONS.txt', 'caption.txt', 'metadata.json', 'package.sha256']);
    expect(pkg.files).toEqual(['caption.txt', 'metadata.json', 'INSTRUCTIONS.txt', 'package.sha256']);
    const tt = manifest.destinations[0]!.meta as { caption: string };
    expect(readFileSync(join(pkg.dir, 'caption.txt'), 'utf8')).toBe(`${tt.caption}\n`);
    expect(tt.caption).toContain(POLICY.affiliateDisclosureText);
    const meta = JSON.parse(readFileSync(join(pkg.dir, 'metadata.json'), 'utf8'));
    expect(meta).toMatchObject({
      evidence: 'OWNER_REPORTED',
      privacy: 'OWNER_CHOOSES_IN_APP (no default)',
      master: { sha256: MASTER.sha256, bytes: MASTER.bytes, spoolRef: 'spool/c1-r2.mp4' },
      suggestedPublish: { utc: '2026-12-10T15:00:00Z', timezone: 'America/New_York' },
      metaDigest: manifest.destinations[0]!.metaDigest,
    });
    expect(meta.disclosures.aiGenerated).toEqual({ required: true, action: 'Turn ON the "AI-generated content" label' });
    expect(meta.disclosures.brandedContent.required).toBe(true);
    expect(meta.suggestedPublish.display.map((d: { zone: string }) => d.zone)).toEqual(['America/New_York', 'Asia/Ho_Chi_Minh']);
    const steps = readFileSync(join(pkg.dir, 'INSTRUCTIONS.txt'), 'utf8');
    expect(steps).toContain('There is no default');
    expect(steps).toContain('OWNER_REPORTED');
    expect(steps).toContain('wr publish record-manual --platform tiktok --content c1 --revision 2');
    expect(steps).toContain('AI-generated content');
    expect(readdirSync(pkg.dir).some((f) => f.endsWith('.mp4'))).toBe(false);
  });

  it('checksums match the files and the digest is stable across runs/locations', () => {
    const a = buildTikTokManualPackage(manifest, MASTER, { ...OPTS, outDir: tmp() });
    const b = buildTikTokManualPackage(manifest, MASTER, { ...OPTS, outDir: tmp() });
    expect(a.digest).toBe(b.digest);
    const sums = readFileSync(join(a.dir, 'package.sha256'), 'utf8');
    expect(sha256Hex(sums)).toBe(a.digest);
    for (const line of sums.trim().split('\n')) {
      const [sum, file] = line.split('  ') as [string, string];
      expect(sha256Hex(readFileSync(join(a.dir, file), 'utf8'))).toBe(sum);
      expect(readFileSync(join(a.dir, file), 'utf8')).toBe(readFileSync(join(b.dir, file), 'utf8'));
    }
  });

  it('refuses to overwrite an existing package', () => {
    const out = tmp();
    buildTikTokManualPackage(manifest, MASTER, { ...OPTS, outDir: out });
    expect(() => buildTikTokManualPackage(manifest, MASTER, { ...OPTS, outDir: out })).toThrow('PACKAGE_EXISTS');
  });

  it('refuses when a required disclosure is missing from the meta (nothing written)', () => {
    const bad = structuredClone(manifest) as MetadataManifest;
    const m = bad.destinations[0]!.meta as { disclosure: { aiGenerated: boolean } };
    m.disclosure.aiGenerated = false;
    bad.destinations[0]!.metaDigest = digest(bad.destinations[0]!.meta);
    const out = tmp();
    expect(() => buildTikTokManualPackage(bad, MASTER, { ...OPTS, outDir: out })).toThrow('DISCLOSURE_MISSING:aiGenerated');
    expect(existsSync(join(out, 'tiktok-manual-c1-r2'))).toBe(false);
  });

  it('refuses a different master, a missing TikTok destination, or an unsafe spool path', () => {
    const out = tmp();
    expect(() => buildTikTokManualPackage(manifest, { ...MASTER, sha256: 'b'.repeat(64) }, { ...OPTS, outDir: out })).toThrow('MASTER_MISMATCH');
    const ytOnly = buildManifest(MASTER, POLICY, CREATIVE, { youtube: { scheduleUtc: null } }).manifest!;
    expect(() => buildTikTokManualPackage(ytOnly, MASTER, { ...OPTS, outDir: out })).toThrow('NO_TIKTOK_DESTINATION');
    expect(() => buildTikTokManualPackage(manifest, MASTER, { ...OPTS, outDir: out, spoolRelPath: '../x.mp4' })).toThrow('SPOOL_PATH_INVALID');
  });
});
