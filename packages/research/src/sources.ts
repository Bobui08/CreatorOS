import { SourceCapabilitySchema, type SourceCapability } from '@wr/contracts';

/**
 * Source capability matrix (A2 S1). Statuses reflect what this build is allowed and able to do, checked against the
 * sources' published terms/robots on 2026-12-03 (see SOURCE_CAPABILITY_MATRIX.md for URLs and evidence). There is no
 * fallback to scraping: anything not AVAILABLE is a recorded gap, filled only by owner manual import.
 */
const CHECKED = '2026-12-03T00:00:00Z';
const BASE: SourceCapability[] = [
  { sourceId: 'google-trends', method: 'CSV_IMPORT', label: 'Google Trends (owner CSV export)', status: 'AVAILABLE', statusReason: 'Owner exports "Interest over time" CSV and imports it; no API key; values are 0-100 relative within one export.', markets: ['US'], metrics: ['relative_interest_0_100'], cost: 'FREE', requiresCredential: false, automated: false, requestLimit: null, termsRef: 'https://support.google.com/trends/answer/4365533', checkedAt: CHECKED },
  { sourceId: 'youtube', method: 'CSV_IMPORT', label: 'YouTube public metadata (owner manual capture)', status: 'PARTIAL', statusReason: 'Scraping POLICY_BLOCKED (ToS/robots). Read-only Data API v3 adapter is off: needs public read + owner API key (AUTH_REQUIRED, not configured) + explicit owner flag. Manual CSV capture meanwhile.', markets: ['GLOBAL'], metrics: ['views_public', 'subscribers_public', 'published_at', 'duration_s'], cost: 'FREE', requiresCredential: false, automated: false, requestLimit: null, termsRef: 'https://www.youtube.com/t/terms', checkedAt: CHECKED },
  { sourceId: 'official-docs', method: 'MANUAL_URL', label: 'Official product docs / pricing / changelogs', status: 'AVAILABLE', statusReason: 'Read by the owner/research session and recorded as evidence rows (wr.evidence/1) with URL and dates.', markets: ['US', 'GLOBAL'], metrics: ['price', 'availability', 'release_date'], cost: 'FREE', requiresCredential: false, automated: false, requestLimit: null, termsRef: null, checkedAt: CHECKED },
  { sourceId: 'github', method: 'OFFICIAL_API', label: 'GitHub REST API (unauthenticated, public repos)', status: 'NOT_RUN', statusReason: 'Allowlisted read-only adapter; disabled until the owner enables public read. 60 requests/hour unauthenticated.', markets: ['GLOBAL'], metrics: ['stars', 'license', 'pushed_at'], cost: 'FREE_WITH_LIMITS', requiresCredential: false, automated: true, requestLimit: '60 requests/hour per IP (unauthenticated)', termsRef: 'https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api', checkedAt: CHECKED },
  { sourceId: 'hackernews', method: 'OFFICIAL_API', label: 'Hacker News (Algolia HN Search API / official Firebase API)', status: 'NOT_RUN', statusReason: 'Allowlisted read-only adapter; disabled until the owner enables public read.', markets: ['GLOBAL'], metrics: ['points', 'num_comments'], cost: 'FREE', requiresCredential: false, automated: true, requestLimit: 'Algolia HN API: 10 000 requests/hour per IP (documented)', termsRef: 'https://hn.algolia.com/api', checkedAt: CHECKED },
  { sourceId: 'reddit', method: 'MANUAL_URL', label: 'Reddit (manual reading only, decision D-07)', status: 'PARTIAL', statusReason: 'No automated collection by policy; owner may record paraphrased pain points + thread link (no usernames).', markets: ['GLOBAL'], metrics: [], cost: 'FREE', requiresCredential: false, automated: false, requestLimit: null, termsRef: 'https://www.redditinc.com/policies/data-api-terms', checkedAt: CHECKED },
  { sourceId: 'creator-tools', method: 'CSV_IMPORT', label: 'Creator tools exports (vidIQ etc., optional)', status: 'NOT_RUN', statusReason: 'Only owner-provided exports; no subscription purchased, no connected account.', markets: ['GLOBAL'], metrics: [], cost: 'UNKNOWN', requiresCredential: false, automated: false, requestLimit: null, termsRef: null, checkedAt: CHECKED },
  { sourceId: 'audience-research', method: 'MANUAL_URL', label: 'Published audience research (Pew, Census, BLS, industry surveys)', status: 'AVAILABLE', statusReason: 'Recorded as evidence with sample/method/age-bin caveats; survey bins are never re-binned.', markets: ['US'], metrics: ['survey_share'], cost: 'FREE', requiresCredential: false, automated: false, requestLimit: null, termsRef: null, checkedAt: CHECKED },
  { sourceId: 'manual', method: 'MANUAL_URL', label: 'Other manual evidence', status: 'AVAILABLE', statusReason: 'Owner-entered evidence rows with URL/date provenance.', markets: ['GLOBAL'], metrics: [], cost: 'FREE', requiresCredential: false, automated: false, requestLimit: null, termsRef: null, checkedAt: CHECKED },
];

export function sourceMatrix(o: { publicReadEnabled: boolean }): SourceCapability[] {
  return BASE.map((c) => {
    const x = { ...c };
    if ((c.sourceId === 'github' || c.sourceId === 'hackernews') && o.publicReadEnabled) {
      x.status = 'AVAILABLE';
      x.statusReason = 'Owner enabled public read: allowlisted read-only JSON endpoints, SSRF-guarded, no credentials.';
    }
    return SourceCapabilitySchema.parse(x);
  });
}
