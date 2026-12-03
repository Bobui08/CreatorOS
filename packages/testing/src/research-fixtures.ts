/**
 * WR-01.A2 research FIXTURES. Every value below is synthetic and labelled FIXTURE: fictitious competitor IDs
 * (`fx-*`), fictitious video IDs (`fxv*`), example.com/example.org URLs. They exist to test the engine with known
 * answers and must never be presented as market data.
 */
import type { CandidateBody, ResearchProfileBody } from '@wr/contracts';

export const FX_OBSERVED_AT = '2026-12-01T00:00:00Z';
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

export const FX_PROFILE_A: ResearchProfileBody = {
  targetMarkets: ['US'], locale: 'en-US', language: 'en', ageBands: ['25-44'], ageBandsAre: 'HYPOTHESIS', niche: 'AI tools & automation for creators (FIXTURE profile)',
  subniches: ['local AI', 'automation'], audienceJobs: ['save time on repetitive work'], pillars: ['free-local-ai', 'workflow-automation', 'tool-comparisons', 'real-experiments'],
  monetizationGoals: ['ads', 'affiliate'], excludedTopics: ['get-rich-quick'], formats: ['short', 'long'], formatNotes: 'FIXTURE', constraints: ['no paid tools required'],
  sourcePreferences: ['google-trends', 'youtube', 'official-docs'], windowDays: 90, timezone: 'America/New_York',
};
export const FX_PROFILE_B: ResearchProfileBody = {
  targetMarkets: ['VN'], locale: 'vi-VN', language: 'vi', ageBands: [], ageBandsAre: 'HYPOTHESIS', niche: 'Home cooking (FIXTURE profile)', subniches: [], audienceJobs: ['quick dinners'],
  pillars: ['quick-meals'], monetizationGoals: ['none'], excludedTopics: [], formats: ['short'], formatNotes: null, constraints: [], sourcePreferences: ['manual'], windowDays: 30, timezone: 'Asia/Ho_Chi_Minh',
};

export const FX_CHANNELS_CSV = [
  'competitor_id,handle,title,url,subscribers,subscribers_status,observed_at,relevance,relevance_reason,discovery',
  `fx-alpha,@fxalpha,"FIXTURE Alpha, AI demos",https://example.com/c/fx-alpha?utm_source=x,120000,ROUNDED,${FX_OBSERVED_AT},5,Same topic and format,manual-seed`,
  `fx-beta,@fxbeta,FIXTURE Beta,https://example.com/c/fx-beta,,HIDDEN,${FX_OBSERVED_AT},4,Automation tutorials,manual-seed`,
  `fx-gamma,,FIXTURE Gamma,,3400,EXACT,${FX_OBSERVED_AT},3,"Small, growing channel",manual-seed`,
].join('\r\n');

/**
 * fx-alpha long-form: 11 ordinary peers published 40..50 days before FX_OBSERVED_AT with velocities 1000..2000
 * (step 100) and the target fxvTARGET1 at velocity 6000 -> median 1500 (odd n=11 when the target is excluded),
 * ratio exactly 4. Also: Shorts (with /shorts/ evidence), an unknown-format video, a hidden-views video, and a
 * too-young video (12 h). fx-beta: 4 long videos only (insufficient peers).
 */
export function fxVideosCsv(): string {
  const obs = Date.parse(FX_OBSERVED_AT);
  const rows = ['video_id,competitor_id,title,format,format_evidence,published_at,observed_at,views,views_status,views_reason,duration_s,source_url'];
  for (let i = 0; i < 11; i++) {
    const age = 40 + i;
    rows.push(`fxvLONG${String(i).padStart(3, '0')},fx-alpha,FIXTURE ordinary long ${i},long,duration:600s,${iso(obs - age * DAY)},${FX_OBSERVED_AT},${(1000 + 100 * i) * age},VISIBLE,,600,https://example.com/v/long${i}`);
  }
  rows.push(`fxvTARGET1,fx-alpha,"FIXTURE target: ""4x"" long",long,duration:720s,${iso(obs - 45 * DAY)},${FX_OBSERVED_AT},${6000 * 45},VISIBLE,,720,https://example.com/v/target`);
  for (let i = 0; i < 6; i++) rows.push(`fxvSHORT${String(i).padStart(2, '0')},fx-alpha,FIXTURE short ${i},short,url:/shorts/,${iso(obs - (10 + i) * DAY)},${FX_OBSERVED_AT},${5000 * (i + 1)},ROUNDED,,45,https://example.com/shorts/s${i}`);
  rows.push(`fxvUNKNOWN1,fx-alpha,FIXTURE unknown format,unknown,,${iso(obs - 45 * DAY)},${FX_OBSERVED_AT},99999,VISIBLE,,,`);
  rows.push(`fxvHIDDEN1,fx-alpha,FIXTURE hidden views,long,duration:500s,${iso(obs - 45 * DAY)},${FX_OBSERVED_AT},,HIDDEN,owner hid the count,500,`);
  rows.push(`fxvYOUNG01,fx-alpha,FIXTURE 12h old,long,duration:500s,${iso(obs - DAY / 2)},${FX_OBSERVED_AT},5000,VISIBLE,,500,`);
  for (let i = 0; i < 4; i++) rows.push(`fxvBETA${String(i).padStart(3, '0')},fx-beta,FIXTURE beta ${i},long,duration:900s,${iso(obs - (35 + i) * DAY)},${FX_OBSERVED_AT},${10000 * (i + 1)},VISIBLE,,900,`);
  return rows.join('\r\n');
}

export const FX_EVIDENCE_CSV = [
  'source_id,evidence_class,url,published_at,published_reason,retrieved_at,observed_at,region,region_meaning,locale,kind,claim_key,claim_value,metric_name,metric_unit,metric_definition,value,value_reason,excerpt,reliability,syndication_of,rights,supersedes',
  'official-docs,DOC_ONLY,https://example.com/pricing,,page shows no date,2026-11-30T10:00:00Z,2026-11-30T10:00:00Z,US,TARGET,en-US,pricing,pricing:fxtool:pro:monthly-usd,10,,,,,,FIXTURE pricing page says Pro is 10 USD/month,PRIMARY,,PARAPHRASE_ONLY,',
  'manual,OWNER_IMPORT,https://example.org/review,2026-11-29T00:00:00Z,,2026-11-30T12:00:00Z,2026-11-30T12:00:00Z,US,TARGET,en-US,pricing,pricing:fxtool:pro:monthly-usd,12,,,,,,FIXTURE third-party review says 12 USD/month,SECONDARY,,PARAPHRASE_ONLY,',
  'official-docs,DOC_ONLY,https://example.com/pricing-old,,page shows no date,2026-06-01T10:00:00Z,2026-06-01T10:00:00Z,US,TARGET,en-US,pricing,pricing:fxother:pro:monthly-usd,8,,,,,,FIXTURE older price,PRIMARY,,PARAPHRASE_ONLY,',
  'official-docs,DOC_ONLY,https://example.com/pricing-new,,page shows no date,2026-11-28T10:00:00Z,2026-11-28T10:00:00Z,US,TARGET,en-US,pricing,pricing:fxother:pro:monthly-usd,9,,,,,,FIXTURE newer price (legit change),PRIMARY,,PARAPHRASE_ONLY,',
  'audience-research,DOC_ONLY,https://example.org/survey,2026-03-01T00:00:00Z,,2026-11-30T09:00:00Z,2026-11-30T09:00:00Z,US,MEASURED,en-US,demographic,,,share_using_ai,percent,"FIXTURE survey share of adults 30-49 using AI tools (bin 30-49, not 25-44)",40,,FIXTURE survey; bins 18-29 and 30-49 only,PRIMARY,,PARAPHRASE_ONLY,',
  'hackernews,PUBLIC_READ_VERIFIED,https://example.com/hn/1,2026-11-20T00:00:00Z,,2026-11-30T09:00:00Z,2026-11-30T09:00:00Z,UNKNOWN,UNKNOWN,,pain-point,,,points,count,FIXTURE HN points,150,,"FIXTURE: creators complain that automation tools get expensive",COMMUNITY,,LINK_AND_SHORT_EXCERPT,',
  'manual,SEARCH_ONLY,https://example.net/copy-of-survey,2026-03-02T00:00:00Z,,2026-11-30T09:00:00Z,2026-11-30T09:00:00Z,US,MEASURED,en-US,demographic,,,,,,,,FIXTURE syndicated copy of the survey,SECONDARY,ev-fixture-syndicated,PARAPHRASE_ONLY,',
].join('\r\n');

/** Native Google Trends "Interest over time" layout with BOM, Category line, `<1` and an empty cell. */
export function fxTrendsCsv(): string {
  const lines = ['﻿Category: All categories', '', 'Week,ai agents: (United States),local llm: (United States)'];
  const start = Date.parse('2026-09-06T00:00:00Z');
  const a = [10, 12, 11, 13, 14, 15, 20, 22, 25, 24];
  const b = [5, 5, 4, 0, 6, 5, 5, 4, 5, 6];
  for (let i = 0; i < a.length; i++) {
    const d = new Date(start + i * 7 * DAY).toISOString().slice(0, 10);
    lines.push(`${d},${i === 2 ? '<1' : a[i]},${i === 7 ? '' : b[i]}`);
  }
  return lines.join('\n');
}

export function fxCandidate(over: Partial<CandidateBody> & { demand?: number | null; evidenceIds?: string[] } = {}): CandidateBody {
  const ids = over.evidenceIds ?? [];
  const comp = (score: number | null, basis: 'MEASURED' | 'EDITORIAL_JUDGMENT' | 'DERIVED' | 'UNKNOWN', evidenceIds: string[] = []) => ({ score, reason: score === null ? 'no evidence yet' : 'FIXTURE rubric', evidenceIds, basis: score === null ? ('UNKNOWN' as const) : basis });
  const { demand, evidenceIds: _e, ...rest } = over;
  return {
    title: 'FIXTURE: Run a local AI model on an old laptop', angle: 'FIXTURE angle: free and private', language: 'en-US', painPoint: 'AI subscriptions add up', benefit: 'Try local AI for free',
    pillar: 'free-local-ai', format: 'long', classification: 'EVERGREEN', classificationIsHypothesis: true, hookConcept: 'Laptop fan spins up as the model answers',
    distinctness: 'Real hardware demo instead of a slideshow', claims: [{ text: 'FIXTURE claim backed by evidence', status: 'EVIDENCED', evidenceIds: ids.slice(0, 1), essential: true }],
    counterevidence: [], unknowns: [], requiredDemo: { needed: false, description: 'none', available: 'UNKNOWN' }, rightsNotes: 'own screen capture', disclosures: ['AI_ASSISTANCE'],
    lumreelsFeasibility: { estimate: 'LIKELY', basis: 'FIXTURE', verifiedRender: false }, resourceEstimate: { minutes: null, basis: 'unknown' },
    monetization: { route: 'ads', status: 'POTENTIAL_UNVERIFIED', notes: 'eligibility not reached' },
    components: {
      demand: comp(demand === undefined ? 90 : demand, 'MEASURED', ids.slice(0, 1)), competitorEvidence: comp(90, 'MEASURED', ids.slice(0, 1)), hook: comp(90, 'EDITORIAL_JUDGMENT'),
      monetization: comp(80, 'EDITORIAL_JUDGMENT'), visualFeasibility: comp(90, 'EDITORIAL_JUDGMENT'), originality: comp(80, 'EDITORIAL_JUDGMENT'), freshness: comp(70, 'DERIVED'),
    },
    blockers: [], recheckAt: '2027-01-01T00:00:00Z',
    ...rest,
  };
}
