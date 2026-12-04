import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalJson, digest, RelPath, sha256Hex, type MasterRef, type MetadataManifest } from '@wr/contracts';
import { capability } from './capabilities.ts';

/**
 * WR-01.A5 S6: TikTok manual package. The owner posts in the TikTok app; the record they make afterwards is
 * OWNER_REPORTED (never remote-verified). The MP4 is referenced by sha256 + spool path, never copied.
 * Output is deterministic for the same inputs. Refuses to overwrite an existing package directory.
 */
export interface TikTokManualOptions {
  outDir: string;
  spoolRelPath: string;
  /** IANA zones to show the suggested time in (in addition to the manifest timezone). */
  displayZones: string[];
  /** Owner-only command shown in the instructions (lead's CLI owns the real name). */
  recordCommand?: string;
}
export interface TikTokManualPackage {
  dir: string;
  files: string[];
  digest: string;
}

function localTime(utc: string, zone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).format(new Date(utc));
  } catch {
    throw new Error(`INVALID_TIMEZONE: ${zone}`);
  }
}
const pretty = (v: unknown) => `${JSON.stringify(JSON.parse(canonicalJson(v)), null, 2)}\n`;

export function buildTikTokManualPackage(manifest: MetadataManifest, masterRef: MasterRef, opts: TikTokManualOptions): TikTokManualPackage {
  const entry = manifest.destinations.find((d) => d.meta.platform === 'tiktok');
  if (!entry || entry.meta.platform !== 'tiktok') throw new Error('NO_TIKTOK_DESTINATION');
  const meta = entry.meta;
  if (entry.metaDigest !== digest(meta)) throw new Error('META_DIGEST_MISMATCH');
  if (digest(masterRef) !== digest(manifest.master)) throw new Error('MASTER_MISMATCH');
  if (!RelPath.safeParse(opts.spoolRelPath).success) throw new Error('SPOOL_PATH_INVALID');
  // Policy guard: required disclosures must be present in the meta before anything is written.
  const missing: string[] = [];
  if (manifest.disclosure.syntheticMedia && !meta.disclosure.aiGenerated) missing.push('aiGenerated');
  if ((manifest.disclosure.paidPromotion || manifest.disclosure.affiliate) && !meta.disclosure.brandedContent) missing.push('brandedContent');
  if (missing.length > 0) throw new Error(`DISCLOSURE_MISSING:${missing.join(',')}`);

  const zones = [...new Set([manifest.timezone, ...opts.displayZones])];
  const suggested = meta.suggestedPublishUtc;
  const display = suggested === null ? [] : zones.map((zone) => ({ zone, local: localTime(suggested, zone) }));
  const name = `tiktok-manual-${masterRef.contentId}-r${masterRef.revision}`;
  const recordCommand =
    opts.recordCommand ?? `wr publish record-manual --platform tiktok --content ${masterRef.contentId} --revision ${masterRef.revision} --post-url <URL-or-post-id>`;

  const disclosures = {
    aiGenerated: { required: meta.disclosure.aiGenerated, action: meta.disclosure.aiGenerated ? 'Turn ON the "AI-generated content" label' : 'Leave the AI-generated content label as appropriate (not required by this manifest)' },
    brandedContent: {
      required: meta.disclosure.brandedContent,
      action: meta.disclosure.brandedContent ? 'Turn ON "Disclose commercial content" and select "Branded content" (branded content cannot be private)' : 'Commercial content disclosure not required by this manifest',
    },
    yourBrand: { required: meta.disclosure.yourBrand, action: meta.disclosure.yourBrand ? 'Turn ON "Your brand" under commercial content' : 'Not required' },
  };
  const metadata = {
    schema: 'wr.tiktok-manual-package/1',
    evidence: 'OWNER_REPORTED',
    contentId: masterRef.contentId,
    revision: masterRef.revision,
    caption: meta.caption,
    hashtags: meta.hashtags,
    coverTimestampMs: meta.coverTimestampMs,
    privacy: 'OWNER_CHOOSES_IN_APP (no default)',
    disclosures,
    suggestedPublish: { utc: suggested, timezone: manifest.timezone, display },
    master: {
      sha256: masterRef.sha256,
      bytes: masterRef.bytes,
      durationSec: masterRef.durationSec,
      width: masterRef.width,
      height: masterRef.height,
      label: masterRef.label,
      spoolRef: opts.spoolRelPath,
      note: 'Reference only: the MP4 is not copied into this package. Verify its sha256 before uploading.',
    },
    metaDigest: entry.metaDigest,
    manifestDigest: digest(manifest),
    musicConsent: capability('tiktok', 'consent-declaration').value,
    recordCommand,
  };
  const steps = [
    `TikTok manual post — ${masterRef.contentId} r${masterRef.revision}`,
    '',
    'No automated TikTok posting exists in this app. You (the owner) post it yourself in the TikTok app.',
    '',
    `1. Locate the video at spool path "${opts.spoolRelPath}" and confirm its SHA-256 is ${masterRef.sha256} (${masterRef.bytes} bytes).`,
    '2. In the TikTok app, upload that video and watch it end to end before posting.',
    '3. Paste the caption from caption.txt.',
    '4. Choose who can view this post yourself. There is no default; nothing here pre-selects it.',
    '5. Set interaction settings (comments, Duet, Stitch) yourself; they start unchecked.',
    `6. AI-generated content label: ${disclosures.aiGenerated.action}.`,
    `7. Commercial content: ${disclosures.brandedContent.action}. ${disclosures.yourBrand.action}.`,
    suggested === null
      ? '8. No suggested time: post when you choose.'
      : `8. Suggested time: ${suggested} (UTC)${display.length ? ` = ${display.map((d) => `${d.local} [${d.zone}]`).join('; ')}` : ''}.`,
    `9. Read TikTok's declaration ("${String(metadata.musicConsent)}") and tap Post only if you agree.`,
    '10. After posting, record the post id or URL with the owner-only command:',
    `    ${recordCommand}`,
    '    That record is OWNER_REPORTED: this app cannot verify it remotely.',
    '',
  ].join('\n');

  const contents: Array<[string, string]> = [
    ['caption.txt', `${meta.caption}\n`],
    ['metadata.json', pretty(metadata)],
    ['INSTRUCTIONS.txt', steps],
  ];
  const sums = `${contents.map(([f, c]) => `${sha256Hex(c)}  ${f}`).join('\n')}\n`;

  mkdirSync(opts.outDir, { recursive: true });
  const dir = join(opts.outDir, name);
  try {
    mkdirSync(dir); // non-recursive: fails if it already exists
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`PACKAGE_EXISTS: ${name}`);
    throw e;
  }
  for (const [f, c] of contents) writeFileSync(join(dir, f), c, { flag: 'wx' });
  writeFileSync(join(dir, 'package.sha256'), sums, { flag: 'wx' });
  return { dir, files: [...contents.map(([f]) => f), 'package.sha256'], digest: sha256Hex(sums) };
}
