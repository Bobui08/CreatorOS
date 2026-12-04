import {
  A5FacebookMetaSchema,
  A5TikTokMetaSchema,
  A5YouTubeMetaSchema,
  digest,
  MasterRefSchema,
  MetadataManifestSchema,
  PLATFORMS,
  canonicalJson,
  type A5DestinationMeta,
  type Disclosure,
  type MasterRef,
  type MetadataManifest,
  type Platform,
} from '@wr/contracts';
import { CAPABILITY_VERSION, DISCLOSURE_CARRIERS, GUARDS, LIMITS, normalizeInstant } from './capabilities.ts';

/**
 * WR-01.A5 S2: deterministic metadata manifest (no AI). Every guard yields a stable UPPER_SNAKE problem code, usually
 * suffixed with `:<platform>`. Text is never silently truncated: required disclosures are appended as first-class
 * blocks and any overflow is a problem. Same input -> byte-identical manifest.
 */
export interface ChannelPolicy {
  workspaceId: string;
  channelId: string;
  /** 'en-US' for Work Rewired. */
  locale: string;
  /** IANA zone used for owner-facing display. */
  timezone: string;
  youtube?: { categoryId: string; defaultTags: string[] };
  facebook?: { pageId: string };
  tiktok?: { defaultHashtags: string[] };
  allowedUrlHosts: string[];
  affiliateDisclosureText: string;
  syntheticDisclosureText: string;
  paidPromotionDisclosureText: string;
  bannedPhrases?: string[];
}
export interface CreativeInput {
  kind: 'FIXTURE' | 'OWNER_EDIT' | 'CACHED_BUNDLE';
  title: string;
  hook: string;
  beats: string[];
  cta: string;
  claims: { text: string; sourceIds: string[] }[];
  affiliate: { urls: string[] } | null;
  paidPromotion: boolean;
  syntheticMedia: boolean;
  /** A5.R1 CR-A5-16: audience declared for THIS content (YouTube selfDeclaredMadeForKids). Never defaulted. */
  madeForKids: boolean;
}
export type DestinationRequest = Partial<Record<Platform, { scheduleUtc: string | null }>>;

type YT = Extract<A5DestinationMeta, { platform: 'youtube' }>;
type FB = Extract<A5DestinationMeta, { platform: 'facebook' }>;
type TT = Extract<A5DestinationMeta, { platform: 'tiktok' }>;

/** Marker tag the YouTube adapter adds: reserve its room in the tag budget ('wrm-' + 12 hex). */
export const MARKER_TAG_LENGTH = 16;

// ---------- hype / banned phrase rules ----------
const HYPE_RULES: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'GUARANTEED', re: /\bguarantee[sd]?\s+(?:\w+\s+)?(?:results?|reach|views|growth|income|success|followers|subscribers|money|sales)\b|\b(?:results?|reach|views|growth|income|success)\s+(?:are\s+|is\s+)?guaranteed\b/iu },
  { id: 'GO_VIRAL', re: /\b(?:go|goes|going|went|gone)\s+viral\b/iu },
  { id: 'NUMBER_ONE', re: /(?:^|[^\w&])#1(?![\d\w])|\bnumber\s+one\b|\bno\.\s?1\b/iu },
  { id: 'INCOME_PROMISE', re: /\b(?:make|makes|making|earn|earns|earning)\s+(?:up\s+to\s+)?\$\s?\d[\d,.]*\s?[km]?\b|\$\s?\d[\d,.]*\s?[km]?\s*(?:\/|per|a|an)\s*(?:day|week|month|hour|year)\b/iu },
  { id: 'INVENTED_METRIC', re: /\b\d[\d,.]*\s?(?:k|m|b|million|thousand|billion)?\+?\s+(?:views|followers|subscribers|users|downloads|customers)\b/iu },
];
export function hypeFindings(text: string, banned: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const r of HYPE_RULES) if (r.re.test(text)) out.push(`HYPE_PHRASE_${r.id}`);
  const low = text.toLowerCase();
  if (banned.some((b) => b.trim().length > 0 && low.includes(b.trim().toLowerCase()))) out.push('BANNED_PHRASE');
  return out;
}

// ---------- url helpers ----------
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/giu;
export function extractUrls(text: string): string[] {
  return [...text.matchAll(URL_RE)].map((m) => m[0].replace(/[.,;:!?]+$/u, ''));
}
function hostOf(u: string): string | null {
  try {
    return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}
function hostAllowed(host: string, allowed: readonly string[]): boolean {
  return allowed.some((a) => {
    const h = a.trim().toLowerCase();
    return h.length > 0 && (host === h || host.endsWith(`.${h}`));
  });
}
const HASHTAG_RE = /(?:^|\s)#[\p{L}\p{N}_]+/gu;
const countHashtags = (t: string) => [...t.matchAll(HASHTAG_RE)].length;
/** A disclosure text that is only hashtags (e.g. "#ad #affiliate") never counts as a disclosure. */
function disclosureTextValid(t: string): boolean {
  return t.replace(HASHTAG_RE, ' ').replace(/[\s\p{P}]+/gu, '').length > 0;
}
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const utf16 = (s: string) => s.length;

/** YouTube tags length as documented: tags with spaces count +2 (quotes), separators count. */
export function youtubeTagsLength(tags: readonly string[]): number {
  if (tags.length === 0) return 0;
  return tags.reduce((n, t) => n + t.length + (/\s/u.test(t) ? 2 : 0), 0) + (tags.length - 1);
}

// ---------- text assembly ----------
function body(c: CreativeInput): string {
  return [c.hook.trim(), c.beats.map((b) => b.trim()).filter(Boolean).join('\n'), c.cta.trim()].filter(Boolean).join('\n\n');
}
function blocks(...parts: Array<string | null | false | undefined>): string {
  return parts.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).join('\n\n');
}
const normalizeHashtag = (h: string) => (h.startsWith('#') ? h : `#${h}`);

function timezoneValid(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz.length > 0;
  } catch {
    return false;
  }
}

// ---------- per-destination guards (run on built AND stored/edited metas) ----------
function guardDestination(meta: Record<string, unknown>, d: Disclosure, policy: ChannelPolicy, problems: string[]): void {
  const p = str(meta['platform']) as Platform;
  const banned = policy.bannedPhrases ?? [];
  const texts: string[] = [];
  const checkUrls = (text: string) => {
    for (const u of extractUrls(text)) {
      const h = hostOf(u);
      if (!h || !hostAllowed(h, policy.allowedUrlHosts)) problems.push(`URL_HOST_NOT_ALLOWED:${p}`);
    }
  };
  if (p === 'youtube') {
    const title = str(meta['title']);
    const description = str(meta['description']);
    const tags = Array.isArray(meta['tags']) ? (meta['tags'] as unknown[]).map(str) : [];
    texts.push(title, description, ...tags);
    if (title.trim().length === 0) problems.push('TITLE_EMPTY:youtube');
    if (utf16(title) > LIMITS.youtube.titleMaxChars) problems.push('TITLE_TOO_LONG:youtube');
    if (utf16(description) > LIMITS.youtube.descriptionMaxChars) problems.push('DESCRIPTION_TOO_LONG:youtube');
    if (/[<>]/u.test(title) || /[<>]/u.test(description) || tags.some((t) => /[<>]/u.test(t))) problems.push('ANGLE_BRACKET:youtube');
    if (extractUrls(title).length > 0) problems.push('URL_IN_TITLE:youtube');
    checkUrls(description);
    if (youtubeTagsLength(tags) + (tags.length > 0 ? 1 : 0) + MARKER_TAG_LENGTH > LIMITS.youtube.tagsTotalMaxChars) problems.push('TAGS_TOO_LONG:youtube');
    if (tags.length + 1 > LIMITS.youtube.tagsMaxCount) problems.push('TAGS_TOO_MANY:youtube');
    const lowTags = tags.map((t) => t.trim().toLowerCase());
    if (new Set(lowTags).size !== lowTags.length) problems.push('KEYWORD_STUFFING_DUPLICATE_TAGS:youtube');
    const counts = new Map<string, number>();
    for (const w of title.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
    if ([...counts.values()].some((n) => n > GUARDS.titleWordRepeatMax)) problems.push('KEYWORD_STUFFING_TITLE_REPEAT:youtube');
    if (countHashtags(description) > GUARDS.youtubeDescriptionHashtagsMax) problems.push('KEYWORD_STUFFING_HASHTAGS:youtube');
    if (d.affiliate && !(policy.affiliateDisclosureText.length > 0 && description.includes(policy.affiliateDisclosureText))) problems.push('AFFILIATE_DISCLOSURE_MISSING:youtube');
    if (d.syntheticMedia && meta['containsSyntheticMedia'] !== true) problems.push('SYNTHETIC_DISCLOSURE_MISSING:youtube');
    if (meta['privacyStatus'] !== 'private') problems.push('PRIVACY_NOT_PRIVATE:youtube');
    if (typeof meta['selfDeclaredMadeForKids'] !== 'boolean') problems.push('MADE_FOR_KIDS_NOT_DECLARED:youtube');
    if (policy.youtube && meta['categoryId'] !== policy.youtube.categoryId) problems.push('CATEGORY_MISMATCH:youtube');
  } else if (p === 'facebook') {
    const description = str(meta['description']);
    texts.push(description);
    if (description.trim().length === 0) problems.push('DESCRIPTION_EMPTY:facebook');
    if (utf16(description) > LIMITS.facebook.descriptionMaxChars) problems.push('DESCRIPTION_TOO_LONG:facebook');
    checkUrls(description);
    if (d.affiliate && !(policy.affiliateDisclosureText.length > 0 && description.includes(policy.affiliateDisclosureText))) problems.push('AFFILIATE_DISCLOSURE_MISSING:facebook');
    if (d.syntheticMedia && !(policy.syntheticDisclosureText.length > 0 && description.includes(policy.syntheticDisclosureText))) problems.push('SYNTHETIC_DISCLOSURE_MISSING:facebook');
    if (!policy.facebook) problems.push('POLICY_MISSING:facebook');
    else if (meta['pageId'] !== policy.facebook.pageId) problems.push('PAGE_ID_MISMATCH:facebook');
  } else if (p === 'tiktok') {
    const caption = str(meta['caption']);
    const hashtags = Array.isArray(meta['hashtags']) ? (meta['hashtags'] as unknown[]).map(str) : [];
    const disc = (meta['disclosure'] ?? {}) as Record<string, unknown>;
    texts.push(caption, ...hashtags);
    if (caption.trim().length === 0) problems.push('CAPTION_EMPTY:tiktok');
    if (utf16(caption) > LIMITS.tiktok.captionMaxChars) problems.push('CAPTION_TOO_LONG:tiktok');
    checkUrls(caption);
    if (hashtags.length > GUARDS.tiktokHashtagsMax || countHashtags(caption) > GUARDS.tiktokHashtagsMax) problems.push('KEYWORD_STUFFING_HASHTAGS:tiktok');
    const lowH = hashtags.map((h) => h.toLowerCase());
    if (new Set(lowH).size !== lowH.length) problems.push('KEYWORD_STUFFING_DUPLICATE_HASHTAGS:tiktok');
    if (d.affiliate && !(policy.affiliateDisclosureText.length > 0 && caption.includes(policy.affiliateDisclosureText))) problems.push('AFFILIATE_DISCLOSURE_MISSING:tiktok');
    if (d.syntheticMedia && disc['aiGenerated'] !== true) problems.push('SYNTHETIC_DISCLOSURE_MISSING:tiktok');
    if (d.paidPromotion && disc['brandedContent'] !== true) problems.push('PAID_PROMOTION_DISCLOSURE_MISSING:tiktok');
    if (meta['privacyLevel'] !== null) problems.push('PRIVACY_DEFAULT_SET:tiktok');
  } else {
    problems.push('UNKNOWN_PLATFORM');
    return;
  }
  // Required disclosures a destination cannot carry block that destination (never silently dropped).
  const carriers = DISCLOSURE_CARRIERS[p];
  for (const k of ['syntheticMedia', 'affiliate', 'paidPromotion'] as const) {
    if (d[k] && carriers[k] === 'UNSUPPORTED') {
      problems.push(`${k === 'paidPromotion' ? 'PAID_PROMOTION' : k === 'affiliate' ? 'AFFILIATE' : 'SYNTHETIC'}_DISCLOSURE_UNSUPPORTED:${p}`);
    }
  }
  for (const t of texts) for (const f of hypeFindings(t, banned)) problems.push(`${f}:${p}`);
}

const SCHEMAS = { youtube: A5YouTubeMetaSchema, facebook: A5FacebookMetaSchema, tiktok: A5TikTokMetaSchema } as const;

function policyProblems(policy: ChannelPolicy, d: Disclosure): string[] {
  const out: string[] = [];
  if (!timezoneValid(policy.timezone)) out.push('TIMEZONE_INVALID');
  if (d.affiliate && !disclosureTextValid(policy.affiliateDisclosureText)) out.push('POLICY_DISCLOSURE_TEXT_INVALID:affiliate');
  if (d.syntheticMedia && !disclosureTextValid(policy.syntheticDisclosureText)) out.push('POLICY_DISCLOSURE_TEXT_INVALID:syntheticMedia');
  if (d.paidPromotion && !disclosureTextValid(policy.paidPromotionDisclosureText)) out.push('POLICY_DISCLOSURE_TEXT_INVALID:paidPromotion');
  return out;
}
const finish = (p: string[]) => [...new Set(p)].sort();

/** Re-runs every guard on a stored or owner-edited manifest. Empty = valid. */
export function validateManifest(m: MetadataManifest, policy: ChannelPolicy): string[] {
  const problems: string[] = [];
  const raw = m as unknown as Record<string, unknown>;
  const d = (raw['disclosure'] ?? { syntheticMedia: true, affiliate: true, paidPromotion: true }) as Disclosure;
  problems.push(...policyProblems(policy, d));
  if (raw['workspaceId'] !== policy.workspaceId || raw['channelId'] !== policy.channelId) problems.push('POLICY_SCOPE_MISMATCH');
  if (raw['locale'] !== policy.locale) problems.push('LOCALE_MISMATCH');
  if (raw['timezone'] !== policy.timezone) problems.push('TIMEZONE_MISMATCH');
  const dests = Array.isArray(raw['destinations']) ? (raw['destinations'] as Array<Record<string, unknown>>) : [];
  const seen = new Set<string>();
  for (const entry of dests) {
    const meta = (entry?.['meta'] ?? {}) as Record<string, unknown>;
    const p = str(meta['platform']);
    if (seen.has(p)) problems.push(`DUPLICATE_DESTINATION:${p}`);
    seen.add(p);
    const before = problems.length;
    guardDestination(meta, d, policy, problems);
    const schema = SCHEMAS[p as Platform];
    if (schema && !schema.safeParse(meta).success && problems.length === before) problems.push(`SCHEMA_INVALID:${p}`);
    if (schema && entry['metaDigest'] !== digest(meta)) problems.push(`META_DIGEST_MISMATCH:${p}`);
  }
  if (!MetadataManifestSchema.safeParse(m).success && problems.length === 0) problems.push('MANIFEST_SCHEMA_INVALID');
  return finish(problems);
}

/** Bundle cache key: revision + master + policy + capability version + locale + creative kind (content excluded so it is a lookup key). */
export function creativeCacheKey(master: MasterRef, policy: ChannelPolicy, creative: Pick<CreativeInput, 'kind'>, capabilityVersion: string): string {
  return digest({
    v: 'wr.creative-cache-key/1',
    contentId: master.contentId,
    revision: master.revision,
    masterSha256: master.sha256,
    policy: digest(policy),
    locale: policy.locale,
    capabilityVersion,
    kind: creative.kind,
  });
}

export function manifestDigest(m: MetadataManifest): string {
  return digest(m);
}

/** Builds the manifest. `manifest` is null whenever any problem exists. */
export function buildManifest(
  master: MasterRef,
  policy: ChannelPolicy,
  creative: CreativeInput,
  dest: DestinationRequest,
  opts: { capabilityVersion?: string } = {},
): { manifest: MetadataManifest | null; problems: string[] } {
  const problems: string[] = [];
  if (!MasterRefSchema.safeParse(master).success) problems.push('MASTER_INVALID');
  if (typeof (creative as { madeForKids?: unknown }).madeForKids !== 'boolean') problems.push('MADE_FOR_KIDS_NOT_DECLARED');
  const disclosure: Disclosure = { syntheticMedia: creative.syntheticMedia, affiliate: creative.affiliate !== null, paidPromotion: creative.paidPromotion };
  creative.claims.forEach((c, i) => {
    if (c.sourceIds.filter((s) => s.trim().length > 0).length === 0) problems.push(`CLAIM_UNSOURCED:${i}`);
  });
  const listed = new Set((creative.affiliate?.urls ?? []).map((u) => u.trim()));
  for (const t of [creative.title, creative.hook, creative.cta, ...creative.beats]) {
    for (const u of extractUrls(t)) if (!listed.has(u)) problems.push('URL_NOT_LISTED');
  }
  for (const u of listed) {
    const h = hostOf(u);
    if (!h || !hostAllowed(h, policy.allowedUrlHosts)) problems.push('URL_HOST_NOT_ALLOWED:affiliate');
  }
  if (creative.affiliate && creative.affiliate.urls.length === 0) problems.push('AFFILIATE_WITHOUT_URLS');
  const platforms = PLATFORMS.filter((p) => dest[p] !== undefined);
  if (platforms.length === 0) problems.push('NO_DESTINATIONS');

  const text = body(creative);
  const urlsBlock = creative.affiliate ? creative.affiliate.urls.join('\n') : null;
  const aff = disclosure.affiliate ? policy.affiliateDisclosureText : null;
  const metas: A5DestinationMeta[] = [];
  for (const p of platforms) {
    const rawSchedule = dest[p]?.scheduleUtc ?? null;
    const schedule = rawSchedule === null ? null : normalizeInstant(rawSchedule);
    if (rawSchedule !== null && schedule === null) problems.push(`SCHEDULE_INVALID:${p}`);
    if (p === 'youtube') {
      if (!policy.youtube) {
        problems.push('POLICY_MISSING:youtube');
        continue;
      }
      const m: YT = {
        platform: 'youtube',
        title: creative.title.trim(),
        description: blocks(text, aff, urlsBlock),
        tags: [...policy.youtube.defaultTags],
        categoryId: policy.youtube.categoryId,
        defaultLanguage: policy.locale,
        containsSyntheticMedia: disclosure.syntheticMedia,
        selfDeclaredMadeForKids: creative.madeForKids,
        privacyStatus: 'private',
        publishAtUtc: schedule,
      };
      metas.push(m);
    } else if (p === 'facebook') {
      if (!policy.facebook) {
        problems.push('POLICY_MISSING:facebook');
        continue;
      }
      const m: FB = {
        platform: 'facebook',
        description: blocks(text, aff, disclosure.syntheticMedia ? policy.syntheticDisclosureText : null, urlsBlock),
        pageId: policy.facebook.pageId,
        scheduledPublishTimeUtc: schedule,
      };
      metas.push(m);
    } else {
      if (!policy.tiktok) {
        problems.push('POLICY_MISSING:tiktok');
        continue;
      }
      const hashtags = policy.tiktok.defaultHashtags.map(normalizeHashtag);
      const m: TT = {
        platform: 'tiktok',
        caption: blocks(
          [creative.hook.trim(), creative.cta.trim()].filter(Boolean).join(' '),
          aff,
          disclosure.paidPromotion ? policy.paidPromotionDisclosureText : null,
          urlsBlock,
          hashtags.join(' '),
        ),
        hashtags,
        coverTimestampMs: Math.min(1000, Math.floor((master.durationSec * 1000) / 2)),
        privacyLevel: null,
        disclosure: { aiGenerated: disclosure.syntheticMedia, brandedContent: disclosure.paidPromotion || disclosure.affiliate, yourBrand: false },
        suggestedPublishUtc: schedule,
      };
      metas.push(m);
    }
  }
  const candidate = {
    schemaVersion: 'wr.metadata-manifest/1' as const,
    workspaceId: policy.workspaceId,
    channelId: policy.channelId,
    locale: policy.locale,
    timezone: policy.timezone,
    master: { ...master },
    disclosure,
    destinations: metas.map((meta) => ({ meta, metaDigest: digest(meta) })),
    creativeSource: { kind: creative.kind, key: creativeCacheKey(master, policy, creative, opts.capabilityVersion ?? CAPABILITY_VERSION) },
  };
  problems.push(...validateManifest(candidate as MetadataManifest, policy));
  const all = finish(problems);
  if (all.length > 0) return { manifest: null, problems: all };
  const parsed = MetadataManifestSchema.parse(candidate);
  return { manifest: parsed, problems: [] };
}

export interface ManifestDiff {
  changedDestinations: Platform[];
  fields: { platform: Platform; field: string; before: unknown; after: unknown }[];
  masterChanged: boolean;
  disclosureChanged: boolean;
}
/**
 * Which destinations' approvals a change invalidates. A change to master, disclosure, scope, locale or timezone
 * invalidates every destination; otherwise only destinations whose meta digest changed (or that were added/removed).
 */
export function diffManifests(a: MetadataManifest, b: MetadataManifest): ManifestDiff {
  const metaOf = (m: MetadataManifest, p: Platform) => m.destinations.find((x) => x.meta.platform === p);
  const masterChanged = digest(a.master) !== digest(b.master);
  const disclosureChanged = digest(a.disclosure) !== digest(b.disclosure);
  const globalChanged = masterChanged || disclosureChanged || a.workspaceId !== b.workspaceId || a.channelId !== b.channelId || a.locale !== b.locale || a.timezone !== b.timezone;
  const changed = new Set<Platform>();
  const fields: ManifestDiff['fields'] = [];
  for (const p of PLATFORMS) {
    const x = metaOf(a, p);
    const y = metaOf(b, p);
    if (!x && !y) continue;
    if (globalChanged) changed.add(p);
    if (!x || !y) {
      changed.add(p);
      fields.push({ platform: p, field: '*', before: x ? x.meta : null, after: y ? y.meta : null });
      continue;
    }
    if (x.metaDigest === y.metaDigest && canonicalJson(x.meta) === canonicalJson(y.meta)) continue;
    changed.add(p);
    const xm = x.meta as Record<string, unknown>;
    const ym = y.meta as Record<string, unknown>;
    for (const k of [...new Set([...Object.keys(xm), ...Object.keys(ym)])].sort()) {
      if (canonicalJson(xm[k] ?? null) !== canonicalJson(ym[k] ?? null)) fields.push({ platform: p, field: k, before: xm[k] ?? null, after: ym[k] ?? null });
    }
  }
  return { changedDestinations: PLATFORMS.filter((p) => changed.has(p)), fields, masterChanged, disclosureChanged };
}

/** Schedule window check at approval/dispatch time (needs a clock, so it is not part of the pure build). */
export function scheduleProblems(platform: Platform, scheduleUtc: string | null, nowMs: number): string[] {
  if (scheduleUtc === null) return [];
  const t = Date.parse(scheduleUtc);
  if (!Number.isFinite(t)) return [`SCHEDULE_INVALID:${platform}`];
  const leadSec = (t - nowMs) / 1000;
  if (platform === 'facebook') {
    if (leadSec <= LIMITS.facebook.scheduleMinLeadSec) return ['SCHEDULE_TOO_SOON:facebook'];
    if (leadSec > LIMITS.facebook.scheduleMaxLeadSec) return ['SCHEDULE_TOO_FAR:facebook'];
    return [];
  }
  if (leadSec <= 0) return [`SCHEDULE_IN_PAST:${platform}`];
  return [];
}
