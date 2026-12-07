// A6 S10: one platform metadata bundle for the Kokoro pilot (YouTube / TikTok / Facebook), built only from the pilot
// bundle's own claims, disclosures and sources (no new claims), validated by the A5 adapters' own validators.
// No network. Usage: node scripts/a6-platform-metadata.ts <pilot_bundle.retimed.json> <master.mp4> <out.json>
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { digest, A5DestinationMetaSchema, CreativeBundleSchema, type A5DestinationMeta, type MasterRef } from '@wr/contracts';
import { FacebookAdapter, TikTokAdapter, YouTubeAdapter } from '@wr/publishing';

const [bundleFile, masterFile, outFile] = process.argv.slice(2);
if (!bundleFile || !masterFile || !outFile) throw new Error('usage: <pilot_bundle.retimed.json> <master.mp4> <out.json>');
const b = CreativeBundleSchema.parse(JSON.parse(fs.readFileSync(bundleFile, 'utf8')));
const bytes = fs.readFileSync(masterFile);
const total = b.beats[b.beats.length - 1]!.endSec;
const master: MasterRef = { contentId: 'pilot-kokoro-local-tts-v1', revision: 1, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, durationSec: total, width: 1080, height: 1920, label: 'REAL_RENDER' };

const SOURCES = ['Kokoro-82M model card: https://huggingface.co/hexgrad/Kokoro-82M', 'kokoro on GitHub: https://github.com/hexgrad/kokoro', 'kokoro on PyPI: https://pypi.org/project/kokoro/'];
const claimLines = b.claims.map((c) => `- ${c.text}`);
const youtube: A5DestinationMeta = {
  platform: 'youtube',
  title: b.title,
  description: [b.hook.text, '', ...claimLines, '', b.cta, '', 'Sources:', ...SOURCES, '', 'Disclosures:', ...b.disclosures.map((d) => `- ${d}`)].join('\n'),
  tags: ['kokoro tts', 'text to speech', 'local ai', 'free ai tools', 'ai voiceover'],
  categoryId: '28',
  defaultLanguage: 'en',
  // Conservative: the narration is a synthetic (AI) voice. Owner may revisit; it never upgrades visibility.
  containsSyntheticMedia: true,
  selfDeclaredMadeForKids: false,
  privacyStatus: 'private',
  publishAtUtc: null,
};
const shortCaption = `${b.title}. Open-weight TTS, Apache-2.0, runs locally. Voice in this video: AI-generated with Kokoro. Panels are illustrations. Speed and quality claims are the authors' own, not tested here.`;
const tiktok: A5DestinationMeta = { platform: 'tiktok', caption: `${shortCaption} ${b.cta}`, hashtags: ['#kokoro', '#texttospeech', '#localai', '#aitools'], coverTimestampMs: 1000, privacyLevel: null, disclosure: { aiGenerated: true, brandedContent: false, yourBrand: false }, suggestedPublishUtc: null };
// No Facebook Page is connected (FACEBOOK_LIVE=BLOCKED): the caption is validated with a placeholder Page id that is
// never used for a request; the real Page id must come from a connected, owner-verified Page.
const FB_PLACEHOLDER_PAGE = '00000';
const facebook: A5DestinationMeta = { platform: 'facebook', description: `${shortCaption}\n\n${b.cta}\nSource: ${SOURCES[0]}`, pageId: FB_PLACEHOLDER_PAGE, scheduledPublishTimeUtc: null };

const adapters = { youtube: new YouTubeAdapter(), tiktok: new TikTokAdapter(), facebook: new FacebookAdapter() };
const out = [youtube, tiktok, facebook].map((m) => {
  const parsed = A5DestinationMetaSchema.safeParse(m);
  const problems = parsed.success ? adapters[m.platform].validate(parsed.data, master) : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  return { meta: m, metaDigest: digest(m), problems };
});
const doc = {
  schema: 'wr.a6-platform-metadata/1',
  master: { ...master, file: 'local only (not committed)' },
  bundleSha256: createHash('sha256').update(fs.readFileSync(bundleFile)).digest('hex'),
  status: { youtube: 'READY_FOR_PRIVATE_REVIEW (privacy private, no publishAt)', tiktok: 'MANUAL_REQUIRED (owner posts in TikTok; no API posting)', facebook: 'BLOCKED (no connected Page; placeholder Page id 00000 is not a real target)' },
  destinations: out,
};
fs.writeFileSync(outFile, JSON.stringify(doc, null, 2) + '\n');
console.log(JSON.stringify(out.map((x) => ({ platform: x.meta.platform, metaDigest: x.metaDigest.slice(0, 12), problems: x.problems })), null, 1));
