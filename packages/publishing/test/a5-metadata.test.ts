// WR-01.A5 S2/S3: deterministic metadata manifest + guards + diff (Track P). No network, no AI.
import { describe, expect, it } from 'vitest';
import { canonicalJson, digest, MetadataManifestSchema, type MasterRef, type MetadataManifest } from '@wr/contracts';
import {
  buildManifest,
  CAPABILITY_RECORDS,
  CAPABILITY_VERSION,
  creativeCacheKey,
  diffManifests,
  LIMITS,
  manifestDigest,
  scheduleProblems,
  validateManifest,
  type ChannelPolicy,
  type CreativeInput,
} from '../src/a5/index.ts';

const MASTER: MasterRef = { contentId: 'c1', revision: 2, sha256: 'a'.repeat(64), bytes: 1_234_567, durationSec: 45, width: 1080, height: 1920, label: 'FIXTURE' };
const POLICY: ChannelPolicy = {
  workspaceId: 'ws1',
  channelId: 'ch1',
  locale: 'en-US',
  timezone: 'America/New_York',
  youtube: { categoryId: '28', defaultTags: ['ai tools', 'automation', 'productivity'] },
  facebook: { pageId: '100000000000001' },
  tiktok: { defaultHashtags: ['#aitools', 'productivity'] },
  allowedUrlHosts: ['example.com'],
  affiliateDisclosureText: 'Disclosure: I may earn a commission from links in this post.',
  syntheticDisclosureText: 'This video contains AI-generated media.',
  paidPromotionDisclosureText: 'Paid partnership.',
  bannedPhrases: ['life hack'],
};
const CREATIVE: CreativeInput = {
  kind: 'FIXTURE',
  title: 'Three automation habits for busy teams',
  hook: 'Your inbox does not need you every minute.',
  beats: ['Batch replies twice a day.', 'Template the answers you repeat.', 'Let a rule file receipts.'],
  cta: 'Try one this week.',
  claims: [{ text: 'Batching reduces context switches', sourceIds: ['src-1'] }],
  affiliate: null,
  paidPromotion: false,
  syntheticMedia: true, madeForKids: false,
};
const AT = '2026-12-10T15:00:00Z';
const ALL = { youtube: { scheduleUtc: AT }, facebook: { scheduleUtc: AT }, tiktok: { scheduleUtc: AT } };
const AFF: CreativeInput = { ...CREATIVE, affiliate: { urls: ['https://go.example.com/tool'] } };

const build = (c: Partial<CreativeInput> = {}, d: Parameters<typeof buildManifest>[3] = ALL, p: ChannelPolicy = POLICY) => buildManifest(MASTER, p, { ...CREATIVE, ...c }, d);
const ok = (c: Partial<CreativeInput> = {}, d: Parameters<typeof buildManifest>[3] = ALL) => {
  const r = build(c, d);
  expect(r.problems).toEqual([]);
  return r.manifest as MetadataManifest;
};
function edit(m: MetadataManifest, platform: string, patch: Record<string, unknown>): MetadataManifest {
  const c = structuredClone(m);
  for (const d of c.destinations) {
    if (d.meta.platform === platform) {
      Object.assign(d.meta, patch);
      d.metaDigest = digest(d.meta);
    }
  }
  return c;
}
const metaOf = (m: MetadataManifest, p: string) => m.destinations.find((d) => d.meta.platform === p)!.meta as Record<string, unknown>;

describe('A5 metadata manifest (S2)', () => {
  it('builds a schema-valid manifest for all destinations with metaDigest = digest(meta)', () => {
    const m = ok();
    expect(MetadataManifestSchema.parse(m)).toEqual(m);
    expect(m.destinations.map((d) => d.meta.platform)).toEqual(['youtube', 'facebook', 'tiktok']);
    for (const d of m.destinations) expect(d.metaDigest).toBe(digest(d.meta));
    expect(validateManifest(m, POLICY)).toEqual([]);
  });

  it('same input -> byte-identical manifest and digest', () => {
    const a = ok();
    const b = ok();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(manifestDigest(a)).toBe(manifestDigest(b));
  });

  it('YouTube is private-only with publishAt; synthetic carried per destination', () => {
    const m = ok();
    const yt = metaOf(m, 'youtube');
    expect(yt).toMatchObject({ privacyStatus: 'private', publishAtUtc: AT, selfDeclaredMadeForKids: false, containsSyntheticMedia: true, defaultLanguage: 'en-US' });
    expect(String(metaOf(m, 'facebook')['description'])).toContain(POLICY.syntheticDisclosureText);
    expect(metaOf(m, 'tiktok')).toMatchObject({ privacyLevel: null, disclosure: { aiGenerated: true, brandedContent: false, yourBrand: false } });
  });

  it('capability table: one record per provider id, LIMITS read from it', () => {
    const keys = CAPABILITY_RECORDS.map((c) => `${c.provider}:${c.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(LIMITS.youtube.titleMaxChars).toBe(100);
    expect(LIMITS.facebook.maxDurationSec).toBe(90);
    expect(CAPABILITY_RECORDS.every((c) => c.accessedAt === '2026-12-04')).toBe(true);
  });

  it('TITLE_TOO_LONG never truncates', () => {
    const r = build({ title: 'x'.repeat(LIMITS.youtube.titleMaxChars + 1) });
    expect(r.manifest).toBeNull();
    expect(r.problems).toContain('TITLE_TOO_LONG:youtube');
  });

  it('CLAIM_UNSOURCED: every claim needs a source id', () => {
    expect(build({ claims: [{ text: 'x', sourceIds: [] }, { text: 'y', sourceIds: [' '] }] }).problems).toEqual(expect.arrayContaining(['CLAIM_UNSOURCED:0', 'CLAIM_UNSOURCED:1']));
  });

  it.each([
    ['Guaranteed results in a week.', 'HYPE_PHRASE_GUARANTEED'],
    ['This will go viral.', 'HYPE_PHRASE_GO_VIRAL'],
    ['The #1 tool for teams.', 'HYPE_PHRASE_NUMBER_ONE'],
    ['Make $500 a day with this.', 'HYPE_PHRASE_INCOME_PROMISE'],
    ['Their channel got 10M views.', 'HYPE_PHRASE_INVENTED_METRIC'],
    ['My favourite life hack.', 'BANNED_PHRASE'],
  ])('blocks hype/banned phrase %s', (hook, code) => {
    const r = build({ hook });
    expect(r.manifest).toBeNull();
    expect(r.problems).toEqual(expect.arrayContaining([`${code}:youtube`, `${code}:facebook`, `${code}:tiktok`]));
  });

  it('URL guards: unlisted URL, disallowed host, URL in title', () => {
    expect(build({ hook: 'See https://example.com/x' }).problems).toContain('URL_NOT_LISTED');
    const bad = build({ affiliate: { urls: ['https://evil.test/a'] } });
    expect(bad.problems).toEqual(expect.arrayContaining(['URL_HOST_NOT_ALLOWED:affiliate', 'URL_HOST_NOT_ALLOWED:youtube']));
    expect(build({ ...AFF, title: 'Tool https://go.example.com/tool' }).problems).toEqual(['URL_IN_TITLE:youtube']);
  });

  it('affiliate: disclosure text appended on every destination; TikTok branded toggle on', () => {
    const m = ok(AFF);
    expect(String(metaOf(m, 'youtube')['description'])).toContain(POLICY.affiliateDisclosureText);
    expect(String(metaOf(m, 'facebook')['description'])).toContain(POLICY.affiliateDisclosureText);
    expect(String(metaOf(m, 'tiktok')['caption'])).toContain(POLICY.affiliateDisclosureText);
    expect(metaOf(m, 'tiktok')['disclosure']).toMatchObject({ brandedContent: true });
    expect(m.disclosure).toEqual({ syntheticMedia: true, affiliate: true, paidPromotion: false });
  });

  it('a hashtag (#ad/#affiliate) never counts as the affiliate disclosure', () => {
    const m = ok(AFF);
    const desc = String(metaOf(m, 'youtube')['description']).replace(POLICY.affiliateDisclosureText, '#ad #affiliate');
    expect(validateManifest(edit(m, 'youtube', { description: desc }), POLICY)).toContain('AFFILIATE_DISCLOSURE_MISSING:youtube');
    expect(build(AFF, ALL, { ...POLICY, affiliateDisclosureText: '#ad #affiliate' }).problems).toContain('POLICY_DISCLOSURE_TEXT_INVALID:affiliate');
  });

  it('paid promotion: unsupported carrier blocks YouTube/Facebook, TikTok uses branded toggle', () => {
    const r = build({ paidPromotion: true });
    expect(r.manifest).toBeNull();
    expect(r.problems).toEqual(expect.arrayContaining(['PAID_PROMOTION_DISCLOSURE_UNSUPPORTED:youtube', 'PAID_PROMOTION_DISCLOSURE_UNSUPPORTED:facebook']));
    expect(r.problems.some((p) => p.endsWith(':tiktok'))).toBe(false);
    const t = ok({ paidPromotion: true }, { tiktok: { scheduleUtc: null } });
    expect(metaOf(t, 'tiktok')['disclosure']).toMatchObject({ brandedContent: true });
    expect(String(metaOf(t, 'tiktok')['caption'])).toContain(POLICY.paidPromotionDisclosureText);
  });

  it('truncation never drops a required disclosure: overflow is a problem', () => {
    const fill = (n: number) => ['a'.repeat(n)];
    // Body alone fits in 5000; body + affiliate disclosure + url does not.
    const r = build({ ...AFF, hook: 'h', cta: 'c', beats: fill(LIMITS.youtube.descriptionMaxChars - 20) }, { youtube: { scheduleUtc: null } });
    expect(r.manifest).toBeNull();
    expect(r.problems).toContain('DESCRIPTION_TOO_LONG:youtube');
    const f = build({ hook: 'h', cta: 'c', beats: fill(LIMITS.facebook.descriptionMaxChars - 10) }, { facebook: { scheduleUtc: null } });
    expect(f.problems).toContain('DESCRIPTION_TOO_LONG:facebook');
    // When it fits, the disclosure is present in full.
    const okM = ok({ ...AFF, beats: fill(3000) }, { youtube: { scheduleUtc: null } });
    expect(String(metaOf(okM, 'youtube')['description'])).toContain(POLICY.affiliateDisclosureText);
  });

  it('keyword stuffing: duplicate tags, title repeats, hashtag floods', () => {
    expect(build({}, ALL, { ...POLICY, youtube: { categoryId: '28', defaultTags: ['AI', 'ai'] } }).problems).toContain('KEYWORD_STUFFING_DUPLICATE_TAGS:youtube');
    expect(build({ title: 'AI tools AI tips AI hacks AI now' }).problems).toContain('KEYWORD_STUFFING_TITLE_REPEAT:youtube');
    expect(build({ hook: 'Go #a #b #c #d #e #f' }).problems).toContain('KEYWORD_STUFFING_HASHTAGS:youtube');
    const tags = Array.from({ length: 11 }, (_, i) => `#t${i}`);
    expect(build({}, ALL, { ...POLICY, tiktok: { defaultHashtags: tags } }).problems).toContain('KEYWORD_STUFFING_HASHTAGS:tiktok');
  });

  it('YouTube rejects angle brackets and invalid schedules', () => {
    expect(build({ title: 'Use <script> tags' }).problems).toContain('ANGLE_BRACKET:youtube');
    expect(build({}, { youtube: { scheduleUtc: 'next tuesday' } }).problems).toContain('SCHEDULE_INVALID:youtube');
    expect(build({}, {}).problems).toContain('NO_DESTINATIONS');
  });

  it('validateManifest re-runs guards on edited manifests', () => {
    const m = ok();
    const tampered = structuredClone(m);
    (tampered.destinations[0]!.meta as { title: string }).title = 'changed without digest';
    expect(validateManifest(tampered, POLICY)).toContain('META_DIGEST_MISMATCH:youtube');
    expect(validateManifest(edit(m, 'youtube', { containsSyntheticMedia: false }), POLICY)).toContain('SYNTHETIC_DISCLOSURE_MISSING:youtube');
    expect(validateManifest(edit(m, 'tiktok', { disclosure: { aiGenerated: false, brandedContent: false, yourBrand: false } }), POLICY)).toContain('SYNTHETIC_DISCLOSURE_MISSING:tiktok');
    expect(validateManifest(edit(m, 'facebook', { description: 'no label here' }), POLICY)).toContain('SYNTHETIC_DISCLOSURE_MISSING:facebook');
    expect(validateManifest(m, { ...POLICY, channelId: 'other' })).toContain('POLICY_SCOPE_MISMATCH');
  });

  it('OWNER_EDIT diff reports only the destinations that changed', () => {
    const a = ok();
    const titleEdit = ok({ kind: 'OWNER_EDIT', title: 'Two automation habits for busy teams' });
    const d1 = diffManifests(a, titleEdit);
    expect(d1.changedDestinations).toEqual(['youtube']);
    expect(d1.fields).toEqual([{ platform: 'youtube', field: 'title', before: CREATIVE.title, after: 'Two automation habits for busy teams' }]);
    expect(d1.masterChanged).toBe(false);
    expect(diffManifests(a, ok({ kind: 'OWNER_EDIT', cta: 'Pick one today.' })).changedDestinations).toEqual(['youtube', 'facebook', 'tiktok']);
    const fbOnly = buildManifest(MASTER, POLICY, CREATIVE, { ...ALL, facebook: { scheduleUtc: '2026-12-11T15:00:00Z' } }).manifest!;
    expect(diffManifests(a, fbOnly).changedDestinations).toEqual(['facebook']);
    const newMaster = buildManifest({ ...MASTER, sha256: 'b'.repeat(64) }, POLICY, CREATIVE, ALL).manifest!;
    const d2 = diffManifests(a, newMaster);
    expect(d2).toMatchObject({ masterChanged: true, changedDestinations: ['youtube', 'facebook', 'tiktok'] });
    expect(diffManifests(a, ok(AFF)).disclosureChanged).toBe(true);
    expect(diffManifests(a, a).changedDestinations).toEqual([]);
  });

  it('creative cache key depends on revision, policy, capability version, locale', () => {
    const k = creativeCacheKey(MASTER, POLICY, CREATIVE, CAPABILITY_VERSION);
    expect(k).toMatch(/^[a-f0-9]{64}$/);
    expect(creativeCacheKey(MASTER, POLICY, CREATIVE, CAPABILITY_VERSION)).toBe(k);
    expect(creativeCacheKey({ ...MASTER, revision: 3 }, POLICY, CREATIVE, CAPABILITY_VERSION)).not.toBe(k);
    expect(creativeCacheKey(MASTER, { ...POLICY, locale: 'en-GB' }, CREATIVE, CAPABILITY_VERSION)).not.toBe(k);
    expect(creativeCacheKey(MASTER, POLICY, CREATIVE, 'other-version')).not.toBe(k);
    expect(ok().creativeSource).toEqual({ kind: 'FIXTURE', key: k });
  });

  it('schedule window helper (Facebook 10 min..29 days; past is refused)', () => {
    const now = Date.parse('2026-12-04T00:00:00Z');
    expect(scheduleProblems('facebook', '2026-12-04T00:05:00Z', now)).toEqual(['SCHEDULE_TOO_SOON:facebook']);
    expect(scheduleProblems('facebook', '2027-01-10T00:00:00Z', now)).toEqual(['SCHEDULE_TOO_FAR:facebook']);
    expect(scheduleProblems('facebook', '2026-12-05T00:00:00Z', now)).toEqual([]);
    expect(scheduleProblems('youtube', '2026-12-03T00:00:00Z', now)).toEqual(['SCHEDULE_IN_PAST:youtube']);
    expect(scheduleProblems('youtube', null, now)).toEqual([]);
  });
});
