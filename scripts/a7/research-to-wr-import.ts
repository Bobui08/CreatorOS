/**
 * WR-01.A7 Track B (R0) - deterministic converter: YT-US.02 Day 2 / Day 3 research packs -> importer-shaped CSVs for the
 * EXISTING `wr research import` interface (wr.youtube-channels/1, wr.youtube-videos/1, wr.evidence/1, wr.trends-csv/1),
 * plus docs/wr-01/a7/research/SOURCE_REGISTRY.csv.
 *
 *   node scripts/a7/research-to-wr-import.ts [--day2 <dir>] [--day3 <dir>] [--out .tmp/a7-research-import] [--docs docs/wr-01/a7/research]
 *
 * SECURITY: the packs are UNTRUSTED DATA. This script only reads bytes (CSV parse + SHA-256); nothing from the packs is
 * executed, evaluated, fetched or followed. No network. No clock in outputs (deterministic: same inputs -> same bytes).
 *
 * POLICY (competitor metrics): A2 rule "Automated collection POLICY_BLOCKED (ToS/robots) ... Manual CSV capture only"
 * (docs/wr-01/a2/SOURCE_CAPABILITY_MATRIX.md, youtube row) restated by A6 (docs/wr-01/a6/CONTENT_PLAN_30D.md BLOCKED
 * table: "Competitor video metrics | POLICY_BLOCKED (A2 rule)"). The Day 2 pack was captured by automated browser
 * subagents, so competitor channels/videos are imported as REFERENCES ONLY: subscribers/views empty with status UNKNOWN
 * and a reason; likes, comments, baselines, outlier ratios and velocities are dropped (logged per field).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseCsv, toCsv, previewImport } from '@wr/research';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : d;
};
const DAY2 = path.resolve(arg('day2', 'E:/Downloads/wr-studio-research/yt-us-02/day2/YT-US.02.A2'));
const DAY3 = path.resolve(arg('day3', 'E:/Downloads/wr-studio-research/yt-us-02/day3/YT-US.02.A3'));
const OUT = path.resolve(arg('out', path.join(ROOT, '.tmp', 'a7-research-import')));
const DOCS = path.resolve(arg('docs', path.join(ROOT, 'docs', 'wr-01', 'a7', 'research')));
/** Fixed reference instant for freshness and the local self-preview (no wall clock in outputs). */
const AS_OF_DATE = '2026-12-08';
const SELF_PREVIEW_NOW = '2026-12-08T00:00:00.000Z';
const POLICY_REASON = 'POLICY_BLOCKED (A2 rule, restated A6): Day 2 metrics were captured by automated browser agents; reference only, metric not stored';

for (const d of [DAY2, DAY3]) if (!fs.existsSync(d)) throw new Error(`pack folder missing: ${d}`);
if (OUT.startsWith(DAY2) || OUT.startsWith(DAY3) || DOCS.startsWith(DAY2) || DOCS.startsWith(DAY3)) throw new Error('refusing to write inside a research pack');

// ---------- helpers ----------
type Rec = Record<string, string>;
const sha256 = (b: Uint8Array | string) => crypto.createHash('sha256').update(b).digest('hex');
function readTable(file: string): Rec[] {
  const t = parseCsv(fs.readFileSync(file));
  return t.rows.map((cells) => Object.fromEntries(t.header.map((h, i) => [h.trim(), (cells[i] ?? '').trim()])));
}
function readSums(packDir: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of fs.readFileSync(path.join(packDir, 'manifest', 'SHA256SUMS.txt'), 'utf8').split(/\r?\n/)) {
    const mm = /^([a-f0-9]{64})\s+\*?(.+)$/.exec(line.trim());
    if (mm) m.set(mm[2]!.trim(), mm[1]!);
  }
  return m;
}
const SUMS = { day2: readSums(DAY2), day3: readSums(DAY3) };
function artifactHash(pack: 'day2' | 'day3', rel: string): { sha256: string; verified: string } {
  const dir = pack === 'day2' ? DAY2 : DAY3;
  if (!rel || rel === 'N/A') return { sha256: '', verified: 'NO_ARTIFACT' };
  if (rel.endsWith('/')) return { sha256: '', verified: 'DIRECTORY_NO_SINGLE_FILE_HASH' };
  const listed = SUMS[pack].get(rel);
  const abs = path.join(dir, rel);
  if (!fs.existsSync(abs)) return { sha256: listed ?? '', verified: listed ? 'LISTED_BUT_FILE_MISSING' : 'NOT_IN_MANIFEST_AND_MISSING' };
  const actual = sha256(fs.readFileSync(abs));
  if (!listed) return { sha256: actual, verified: 'NOT_IN_MANIFEST' };
  return { sha256: listed, verified: listed === actual ? 'MATCH' : `MISMATCH(actual ${actual.slice(0, 12)})` };
}
function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000);
}
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
/**
 * Plain RFC 4180 writer for IMPORT files: values are written exactly (no spreadsheet formula prefix, which would turn
 * "@handle" into "'@handle" inside the database). Control characters are removed. The docs registry uses toCsv.
 */
function plainCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const cell = (v: string) => {
    // eslint-disable-next-line no-control-regex
    const s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
    return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n') + '\r\n';
}
function writeOut(rel: string, content: string | Uint8Array) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
  return f;
}
const log: { dataset: string; rowsIn: number; rowsOut: number; droppedFields: { field: string; reason: string }[]; droppedRows: { id: string; reason: string }[]; notes: string[] }[] = [];

// ---------- Day 2 inputs ----------
const D2 = (f: string) => path.join(DAY2, 'datasets', f);
const competitors = readTable(D2('01_competitors.csv'));
const shorts = readTable(D2('02_shorts_observations.csv'));
const longform = readTable(D2('03_longform_observations.csv'));
const registry = readTable(D2('13_evidence_registry.csv'));
const evById = new Map(registry.map((r) => [r.evidence_id!, r]));
const obsInstant = (evId: string) => {
  const v = evById.get(evId)?.observation_datetime_utc ?? '';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v)) throw new Error(`no observation instant for ${evId}`);
  return v;
};

// ---------- wr.youtube-channels/1 ----------
const REL: Record<string, number> = { CRITICAL: 5, 'VERY HIGH': 5, HIGH: 4, 'MEDIUM-HIGH': 3, MEDIUM: 3, 'LOW-MEDIUM': 2, LOW: 2 };
function relevanceOf(text: string): { score: number; label: string } | null {
  const m = /^(CRITICAL|VERY HIGH|HIGH|MEDIUM-HIGH|MEDIUM|LOW-MEDIUM|LOW)\b/.exec(text.toUpperCase());
  return m ? { score: REL[m[1]!]!, label: m[1]! } : null;
}
const chHeader = ['competitor_id', 'handle', 'title', 'url', 'subscribers', 'subscribers_status', 'observed_at', 'relevance', 'relevance_reason', 'discovery'];
const chRows: string[][] = [];
const chLog = { dataset: 'datasets/01_competitors.csv -> youtube-channels.csv (wr.youtube-channels/1)', rowsIn: competitors.length, rowsOut: 0, droppedFields: [] as { field: string; reason: string }[], droppedRows: [] as { id: string; reason: string }[], notes: [] as string[] };
chLog.droppedFields.push(
  { field: 'subscribers_public', reason: `${POLICY_REASON}; written as empty subscribers + subscribers_status=UNKNOWN (never 0)` },
  { field: 'total_videos', reason: 'channel metric; same policy; no importer column' },
  { field: 'size_tier', reason: 'derived from subscriber counts (policy-blocked metric); no importer column' },
  { field: 'pillars', reason: 'Day 2 pillar codes; no importer column (kept in pack)' },
  { field: 'format_split, recent_upload_frequency, presentation_format', reason: 'descriptive; no importer column' },
  { field: 'observable_monetization', reason: 'no importer column; paraphrase stays in pack (W12 evidence rows carry the references)' },
  { field: 'relevance_to_work_rewired (free text after the rating)', reason: 'contains approximate WPM/outlier claims (W01.B/W01.C); only the rating label is mapped to relevance 1..5' },
  { field: 'date_observed', reason: 'date-only; observed_at taken from the evidence registry instant of the row evidence_id' },
);
chLog.notes.push('relevance mapping (Day 2 editorial label -> 1..5): CRITICAL=5, VERY HIGH=5, HIGH=4, MEDIUM-HIGH=3, MEDIUM=3, LOW-MEDIUM=2, LOW=2');
const knownHandles = new Map<string, string>();
for (const c of competitors) {
  const rel = relevanceOf(c.relevance_to_work_rewired ?? '');
  if (!rel) {
    chLog.droppedRows.push({ id: c.competitor_id!, reason: 'relevance label not mappable' });
    continue;
  }
  knownHandles.set(c.handle!, c.competitor_id!);
  chRows.push([
    c.competitor_id!, c.handle!, c.channel_name!, c.channel_url!, '', 'UNKNOWN', obsInstant(c.evidence_id!), String(rel.score),
    `Day 2 editorial rating ${rel.label}; classification ${c.classification}; observable niche: ${c.observable_niche}`.slice(0, 300),
    `YT-US.02.A2 pack ${c.evidence_id} (automated browser capture); subscribers not stored: POLICY_BLOCKED A2 rule`.slice(0, 300),
  ]);
}
chLog.rowsOut = chRows.length;
log.push(chLog);
const channelsCsv = plainCsv(chHeader, chRows);
writeOut('youtube-channels.csv', channelsCsv);

// ---------- wr.youtube-videos/1 ----------
const vHeader = ['video_id', 'competitor_id', 'title', 'format', 'format_evidence', 'published_at', 'observed_at', 'views', 'views_status', 'views_reason', 'duration_s', 'source_url'];
function durationS(v: string): string {
  if (/^\d{1,6}$/.test(v)) return Number(v) > 0 ? v : '';
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(v);
  if (!m) return '';
  return String((Number(m[1] ?? 0) * 3600) + Number(m[2]) * 60 + Number(m[3]));
}
function videoRows(rows: Rec[], kind: 'short' | 'long', dataset: string, outName: string) {
  const L = { dataset: `${dataset} -> ${outName} (wr.youtube-videos/1)`, rowsIn: rows.length, rowsOut: 0, droppedFields: [] as { field: string; reason: string }[], droppedRows: [] as { id: string; reason: string }[], notes: [] as string[] };
  L.droppedFields.push(
    { field: 'public_views', reason: `${POLICY_REASON}; written as empty views + views_status=UNKNOWN + views_reason` },
    { field: 'visible_likes, visible_comments', reason: 'engagement metrics; same policy; no importer column' },
    { field: 'channel_subscribers', reason: 'channel metric; same policy' },
    { field: 'elapsed_days, baseline_sample_n, baseline_median_views, outlier_ratio, outlier_classification, approx_lifetime_views_per_day, observed_3day_interval_views_per_day', reason: 'derived from policy-blocked metrics; Day 3 W01.B: ratios are directional only, never forecasts' },
    { field: 'topic, content_pillar, presentation_format, sample_and_age_note, evidence_classification', reason: 'no importer column (kept in pack)' },
  );
  if (kind === 'short') L.droppedFields.push({ field: 'watch_inspection_url', reason: 'duplicate of direct_url (/shorts/ URL kept as source_url and format evidence)' });
  else L.droppedFields.push({ field: 'lumreels_compatibility, thumbnail_packaging, opening_structure, demonstration_method, cta_and_monetization', reason: 'creative paraphrase of competitor media; no importer column; competitor media is never copied' });
  L.notes.push('published_at: Day 2 has date-only publication dates; per docs/wr-01/a2/IMPORT_FORMATS.md they are written as <date>T00:00:00Z and format_evidence carries published:date-only (age precision +-1 day)');
  L.notes.push('observed_at: evidence registry instant for the row evidence_id');
  const out: string[][] = [];
  for (const r of rows) {
    const id = kind === 'short' ? r.short_obs_id! : r.longform_obs_id!;
    if (!isDate(r.publication_date ?? '')) {
      L.droppedRows.push({ id, reason: `publication_date not a date (${r.publication_date})` });
      continue;
    }
    const comp = knownHandles.get(r.channel_handle!) ?? null;
    if (!comp) L.notes.push(`${id} (${r.video_id}): channel ${r.channel_handle} is not in 01_competitors.csv; kept with a handle-slug competitor_id so the CLI referential gate (UNKNOWN_COMPETITOR) decides; relevance for that channel is not invented`);
    const compId = comp ?? `h-${r.channel_handle!.replace(/^@/, '').replace(/[^A-Za-z0-9_-]/g, '-')}`.slice(0, 40);
    const url = kind === 'short' ? r.direct_url! : r.video_url!;
    const fmtEv = kind === 'short' ? (url.includes('/shorts/') ? 'url:/shorts/;published:date-only' : '') : `duration:${durationS(r.duration ?? '')}s;published:date-only`;
    out.push([
      r.video_id!, compId, r.exact_title!, kind, fmtEv, `${r.publication_date}T00:00:00Z`, obsInstant(r.evidence_id!), '', 'UNKNOWN',
      `metric not stored: POLICY_BLOCKED (A2 rule); reference only (${r.evidence_id})`, durationS(kind === 'short' ? r.duration_seconds ?? '' : r.duration ?? ''), url,
    ]);
  }
  L.rowsOut = out.length;
  log.push(L);
  const csv = plainCsv(vHeader, out);
  writeOut(outName, csv);
  return csv;
}
const shortsCsv = videoRows(shorts, 'short', 'datasets/02_shorts_observations.csv', 'youtube-videos-shorts.csv');
const longCsv = videoRows(longform, 'long', 'datasets/03_longform_observations.csv', 'youtube-videos-longform.csv');

// ---------- Day 3 evidence ids (no registry dataset exists in the Day 3 pack; mapping reconstructed from citations) ----------
interface D3 { id: string; file: string; name: string; url: string; cls: 'official-doc' | 'official-policy'; geo: string; kind: string; source: string; excerpt: string; mapping: string; observed: string; retrievedAt: string; supersedes?: string }
const W01E_OBS = '2026-12-07T15:10Z..15:12Z (W01.E)';
const D3_UPPER = '2026-12-07 (time not recorded; captured before closeout 2026-12-07T15:22:00Z)';
const LR = 'https://github.com/lumtekvn/lumreels';
const lum = (n: number, stem: string, name: string, extra = ''): D3 => ({
  id: `A3-EV-${String(n).padStart(4, '0')}`, file: `evidence/lumreels_repo/lumreels_${String(n).padStart(2, '0')}_${stem}.png`, name: `LumReels GitHub repo (v0.3.0 @da4c683 per Day 3): ${name}`, url: LR, cls: 'official-doc', geo: 'GLOBAL', kind: n === 4 ? 'release' : 'claim', source: 'github',
  excerpt: `Day 3 screenshot of the public LumReels repository (${name}). Day 3 states v0.3.0, commit da4c683, MIT. NOT the engine pinned in WR (local LumReels 0.1.0 @355da73, docs/wr-01/a4). ${extra}`.trim(),
  mapping: n === 4 ? 'CITED (launch/VIDEO_01/PROOF_REQUIREMENTS.md names lumreels_04_package_json_v030.png)' : 'ORDER_INFERRED (file number = id number; consistent with Day 3 citations)', observed: D3_UPPER, retrievedAt: '2026-12-07T15:22:00Z',
});
const pol = (n: number, file: string, name: string, url: string, cls: D3['cls'], kind: string, geo: string, excerpt: string, mapping: string, ypp = false): D3 => ({
  id: `A3-EV-${String(n).padStart(4, '0')}`, file: `evidence/policies_and_pricing/${file}`, name, url, cls, geo, kind, source: 'official-docs', excerpt, mapping,
  observed: ypp ? W01E_OBS : D3_UPPER, retrievedAt: ypp ? '2026-12-07T15:12:00Z' : '2026-12-07T15:22:00Z',
});
const D3_ROWS: D3[] = [
  lum(1, 'repo_main_tree', 'main tree'), lum(2, 'readme_rendered', 'README'), lum(3, 'readme_capabilities', 'README capabilities'),
  lum(4, 'package_json_v030', 'package.json v0.3.0 (MIT; hyperframes 0.9.102)'), lum(5, 'mcp_server_16_tools', 'mcp/server.mjs tool list'),
  lum(6, 'cli_mjs_commands', 'cli.mjs commands'), lum(7, 'engine_render_hyperframes', 'engine render (HyperFrames)', 'Day 3 also cites this id for engine/audio/mix.mjs -14 LUFS; the file name says render/HyperFrames: citation-to-file fit UNVERIFIED.'),
  lum(8, 'engine_authoring_rules', 'engine authoring rules'), lum(9, 'guidance_spec', 'guidance spec'),
  pol(10, 'ypp_01_current_overview_72851.png', 'YouTube Help 72851: YPP overview (current thresholds)', 'https://support.google.com/youtube/answer/72851?hl=en', 'official-policy', 'claim', 'GLOBAL', 'Current full YPP entry: 1,000 subscribers plus 4,000 public watch hours in 12 months or 10M Shorts views in 90 days (as captured 2026-12-07).', 'ORDER_INFERRED (consistent with citations A3-EV-0010..0013 for YPP)', true),
  pol(11, 'ypp_02_early_500_tier_13429240.png', 'YouTube Help 13429240: early 500-subscriber tier', 'https://support.google.com/youtube/answer/13429240?hl=en', 'official-policy', 'claim', 'GLOBAL', 'Early fan-funding tier: 500 subscribers, 3 public uploads in 90 days, plus 3,000 watch hours or 3M Shorts views; no ad revenue share at this tier.', 'ORDER_INFERRED', true),
  pol(12, 'ypp_03_feb2027_updates_12843009.png', 'YouTube Help 12843009: YPP updates effective 2027-02-01', 'https://support.google.com/youtube/answer/12843009?hl=en', 'official-policy', 'claim', 'GLOBAL', 'Announced for new entrants from 2027-02-01 only: 1,000 subscribers plus 8,000 watch hours in 365 days or 20M Shorts views in 90 days; ongoing 10M Shorts views/90d floor for Shorts pool share. Not in force before 2027-02-01.', 'ORDER_INFERRED', true),
  pol(13, 'ypp_04_shorts_monetization_12504220.png', 'YouTube Help 12504220: Shorts monetization', 'https://support.google.com/youtube/answer/12504220?hl=en', 'official-policy', 'claim', 'GLOBAL', 'Shorts Creator Pool revenue sharing terms; from 2027-02-01 a 10M qualified Shorts views per 90 days floor applies to pool share (does not remove YPP status).', 'ORDER_INFERRED', true),
  pol(14, 'yt_metrics_05_engaged_views_12220281.png', 'YouTube Help 12220281: Shorts views vs engaged views', 'https://support.google.com/youtube/answer/12220281?hl=en', 'official-policy', 'claim', 'GLOBAL', 'Shorts "views" count each start/replay; "engaged views" exclude loops and govern Shorts earnings.', 'ORDER_INFERRED', true),
  pol(15, 'yt_metrics_06_stayed_to_watch_12942217.png', 'YouTube Help 12942217: stayed to watch (viewed vs swiped away)', 'https://support.google.com/youtube/answer/12942217?hl=en', 'official-policy', 'claim', 'GLOBAL', 'Stayed-to-watch is the share of feed impressions where viewers did not swipe away.', 'ORDER_INFERRED', true),
  pol(16, 'yt_metrics_07_engagement_counting_2991785.png', 'YouTube Help 2991785: how engagement is counted', 'https://support.google.com/youtube/answer/2991785', 'official-policy', 'claim', 'GLOBAL', 'Definitions of how views/engagement are counted (metric definitions only).', 'ORDER_INFERRED', true),
  pol(17, 'pricing_08_elevenlabs_plans_dec2026.png', 'ElevenLabs pricing (Dec 2026)', 'https://elevenlabs.io/pricing', 'official-doc', 'pricing', 'GLOBAL', 'Plan tiers as captured 2026-12-07 (Free, Starter with first-month intro price, Creator). Prices change: re-verify on the day of any claim.', 'CITED (CANONICAL_DAY3_SPEC elevenlabs_pricing_and_tos)'),
  pol(18, 'license_09_elevenlabs_tos_noncommercial_free.png', 'ElevenLabs terms of use, section (i): free use is non-commercial', 'https://elevenlabs.io/terms-of-use', 'official-policy', 'claim', 'GLOBAL', 'Terms of use: services used free of charge may only be used for non-commercial purposes (paraphrase of section (i)). Commercial YouTube use needs a paid plan.', 'CITED (CANONICAL_DAY3_SPEC)'),
  pol(19, 'license_10_kokoro_82m_apache20.png', 'Kokoro-82M model card: Apache-2.0', 'https://huggingface.co/hexgrad/Kokoro-82M', 'official-doc', 'claim', 'GLOBAL', 'Kokoro-82M open-weight TTS, Apache-2.0 license (commercial use permitted under its terms).', 'CITED (A3-EV-0019..0020 = Kokoro)'),
  pol(20, 'license_11_kokoro_82m_us_voices.png', 'Kokoro-82M model card: US English voices', 'https://huggingface.co/hexgrad/Kokoro-82M', 'official-doc', 'claim', 'GLOBAL', 'Kokoro-82M lists American English voices (e.g. af_heart, am_michael).', 'CITED (A3-EV-0019..0020 = Kokoro)'),
  pol(21, 'pricing_12_claude_plans_dec2026.png', 'Claude plans and pricing (Dec 2026)', 'https://claude.com/pricing', 'official-doc', 'pricing', 'GLOBAL', 'Individual plan tiers as captured 2026-12-07 (Free, Pro, Max, higher tier). Plan names, prices and limits change: re-verify the exact wording on recording day.', 'CITED (CANONICAL_DAY3_SPEC claude_pricing_and_limits)'),
  pol(22, 'limits_13_claude_5h_and_weekly_11647753.png', 'Claude Help 11647753: usage limits (5-hour session + weekly)', 'https://support.claude.com/en/articles/11647753', 'official-doc', 'claim', 'GLOBAL', 'Paid plans: usage is shared across claude.ai, Claude Code and Claude Desktop with a rolling 5-hour session limit and a weekly limit; conversation length, attachments, model/effort and tools/connectors increase usage.', 'CITED (A3-EV-0022..0023 = Anthropic usage docs)'),
  pol(23, 'limits_14_claude_usage_best_practices_9797557.png', 'Claude Help 9797557: usage best practices / Projects caching', 'https://support.claude.com/en/articles/9797557', 'official-doc', 'claim', 'GLOBAL', 'Best practices to stretch usage; Project documents are cached so repeated reads count less while the cache is active.', 'CITED (A3-EV-0022..0023)'),
  pol(24, 'pricing_15_adobe_after_effects_us_2299.png', 'Adobe After Effects US plan page', 'https://www.adobe.com/products/aftereffects/plans.html?co=US&lang=en', 'official-doc', 'pricing', 'US', 'After Effects single-app US plan shown at US$22.99/mo (annual, billed monthly) on 2026-12-07; month-to-month price UNKNOWN. Re-verify within 30 days of any claim.', 'CITED (CANONICAL_DAY3_SPEC adobe_after_effects_us)'),
  pol(25, 'affiliate_17_elevenlabs_22pct.png', 'ElevenLabs affiliate program page', 'https://elevenlabs.io/affiliates', 'official-doc', 'affiliate-terms', 'GLOBAL', 'Public affiliate landing page captured 2026-12-07; full terms behind login UNKNOWN. Re-verify and apply before any affiliate use.', 'CITED (datasets/affiliate_program_matrix.csv AFF-01)'),
  pol(26, 'affiliate_18_make_35pct.png', 'Make affiliate program page', 'https://www.make.com/affiliate', 'official-doc', 'affiliate-terms', 'GLOBAL', 'Public affiliate landing page captured 2026-12-07; payout terms behind login UNKNOWN. Re-verify before use.', 'CITED (affiliate_program_matrix.csv AFF-02)'),
  pol(27, 'affiliate_19_n8n_30pct.png', 'n8n affiliate program page (+ FAQ)', 'https://n8n.io/affiliates/', 'official-doc', 'affiliate-terms', 'GLOBAL', 'Public affiliate page captured 2026-12-07; FAQ screenshot notes a paid-ads restriction. Re-verify before use.', 'CITED (affiliate_program_matrix.csv AFF-03)'),
  pol(28, 'affiliate_21_descript_25usd.png', 'Descript affiliate program page (+ terms)', 'https://www.descript.com/affiliate', 'official-doc', 'affiliate-terms', 'GLOBAL', 'Public affiliate page and terms captured 2026-12-07 (disclosure required). Re-verify before use.', 'CITED (affiliate_program_matrix.csv AFF-05)'),
  pol(29, 'affiliate_23_opusclip_25pct.png', 'OpusClip affiliate program page (+ terms)', 'https://www.opus.pro/affiliate', 'official-doc', 'affiliate-terms', 'GLOBAL', 'Public affiliate page and terms captured 2026-12-07 (disclosure required). Re-verify before use.', 'CITED (affiliate_program_matrix.csv AFF-04)'),
  pol(30, 'affiliate_25_vidiq_tiers.png', 'vidIQ affiliate program (tiers + agreement)', 'https://vidiq.com/affiliate/', 'official-doc', 'affiliate-terms', 'GLOBAL', 'vidIQ affiliate tiers and agreement captured 2026-12-07. INTEGRITY: the tiers PNG is byte-identical to the Descript terms PNG (same SHA-256), so the tiers capture is unverified; only the agreement PNG is distinct.', 'CITED (affiliate_program_matrix.csv AFF-06)'),
];
const D3_EXTRA = [
  { file: 'evidence/policies_and_pricing/pricing_16_adobe_cc_plans_us.png', parent: 'A3-EV-0024', name: 'Adobe Creative Cloud US plans page' },
  { file: 'evidence/policies_and_pricing/affiliate_20_n8n_faq_no_paid_ads.png', parent: 'A3-EV-0027', name: 'n8n affiliate FAQ (paid-ads restriction)' },
  { file: 'evidence/policies_and_pricing/affiliate_22_descript_terms_ftc.png', parent: 'A3-EV-0028', name: 'Descript affiliate terms (FTC disclosure)' },
  { file: 'evidence/policies_and_pricing/affiliate_24_opusclip_terms_ftc.png', parent: 'A3-EV-0029', name: 'OpusClip affiliate terms (FTC disclosure)' },
  { file: 'evidence/policies_and_pricing/affiliate_26_vidiq_agreement.png', parent: 'A3-EV-0030', name: 'vidIQ affiliate agreement' },
];

// ---------- Day 2 classification ----------
type Rights = 'LINK_AND_SHORT_EXCERPT' | 'PARAPHRASE_ONLY' | 'NOT_IMPORTED_POLICY';
interface D2Class { cls: string; geo: string; rights: Rights; kind: string; source: string; superseded: string; note: string }
const AFF_SUPERSEDE: Record<string, string> = { 'A2-EV-0151': 'A3-EV-0026', 'A2-EV-0152': 'A3-EV-0027', 'A2-EV-0153': 'A3-EV-0025', 'A2-EV-0154': 'A3-EV-0030', 'A2-EV-0155': 'A3-EV-0028', 'A2-EV-0156': 'A3-EV-0029' };
function classifyD2(r: Rec): D2Class {
  const id = r.evidence_id!;
  const n = Number(id.slice(-4));
  const host = (() => { try { return new URL(r.source_url!).hostname; } catch { return ''; } })();
  if (id === 'A2-EV-0001') return { cls: 'platform-observation', geo: 'VN (signed-in UI location)', rights: 'NOT_IMPORTED_POLICY', kind: 'other', source: 'youtube', superseded: '', note: 'Owner signed-in account state; limitation retained as W01.D (no location spoofing). Not imported.' };
  if (id === 'A2-EV-0002') return { cls: 'platform-observation', geo: 'GLOBAL', rights: 'PARAPHRASE_ONLY', kind: 'other', source: 'youtube', superseded: '', note: 'Own channel page: 0 published videos on 2026-12-07; Day 3 W01 open limitation (launch date passed).' };
  if (id === 'A2-EV-0003' || id === 'A2-EV-0004') return { cls: 'platform-observation', geo: 'GLOBAL', rights: 'NOT_IMPORTED_POLICY', kind: 'other', source: 'youtube', superseded: '', note: 'Playback/transcript/frame capture test on a competitor video (competitor media is not copied). Not imported.' };
  if (id === 'A2-EV-0005') return { cls: 'platform-observation', geo: 'GLOBAL', rights: 'PARAPHRASE_ONLY', kind: 'other', source: 'manual', superseded: '', note: 'Audio boundary: no raw audio access; competitor audio NOT VERIFIED (retained W01.C).' };
  if (host === 'trends.google.com') {
    const sup = id === 'A2-EV-0013' ? 'W01.A-R1;W01.A-R2;W01.A-R3' : id === 'A2-EV-0011' ? 'W01.A-R2' : '';
    const note = id === 'A2-EV-0013' ? 'Series retained (relative index); the derived "7.9% name noise", "92.1% AI share", "noise-adjusted 37.57" and "Claude Code = 25% share" claims are REJECTED (W01.A). Also covers the 90d export multiTimeline_26.'
      : id === 'A2-EV-0011' ? 'Series retained; its 12m mean was used in the REJECTED noise-adjusted figure (W01.A-R2).'
      : 'Relative search interest 0-100 within this one export (W01.A guardrails G1-G4): not volume, not share, not Shorts Feed demand; never chained with other windows.';
    return { cls: 'platform-observation', geo: 'US (geo=US, gprop=youtube)', rights: 'LINK_AND_SHORT_EXCERPT', kind: 'popularity', source: 'google-trends', superseded: sup, note };
  }
  if (host === 'support.google.com') {
    return { cls: 'official-policy', geo: 'GLOBAL', rights: 'LINK_AND_SHORT_EXCERPT', kind: 'claim', source: 'official-docs', superseded: id === 'A2-EV-0158' ? 'A3-EV-0012' : '', note: id === 'A2-EV-0158' ? 'Revalidated by Day 3 W01.E (A3-EV-0010..0013); future thresholds apply only from 2027-02-01.' : 'Revalidated by Day 3 W01.E (inauthentic content policy; no new Day 3 screenshot).' };
  }
  if (n >= 151 && n <= 157) return { cls: 'official-doc', geo: 'GLOBAL', rights: 'LINK_AND_SHORT_EXCERPT', kind: 'affiliate-terms', source: 'official-docs', superseded: AFF_SUPERSEDE[id] ?? '', note: AFF_SUPERSEDE[id] ? `Re-inspected in Day 3 (${AFF_SUPERSEDE[id]}); commission terms must be re-verified before any affiliate use.` : 'No Day 3 re-inspection (Hostinger optional); re-verify before use.' };
  if (id === 'A2-EV-0145') return { cls: 'community', geo: 'GLOBAL', rights: 'NOT_IMPORTED_POLICY', kind: 'pain-point', source: 'youtube', superseded: '', note: 'Third-party public comments (usernames/PII risk); pain points stay paraphrased in the pack. Not imported.' };
  if (n >= 126 && n <= 142) return { cls: 'platform-observation', geo: 'GLOBAL', rights: 'NOT_IMPORTED_POLICY', kind: 'competitor', source: 'youtube', superseded: 'W01.B;W01.C', note: 'Frame/transcript forensics of competitor media (not copied); outlier labels directional only (W01.B); audio NOT VERIFIED, WPM approximate (W01.C). Not imported.' };
  if (n >= 160 && n <= 168) return { cls: 'platform-observation', geo: 'GLOBAL', rights: 'PARAPHRASE_ONLY', kind: 'competitor', source: 'youtube', superseded: '', note: 'Competitor monetization pattern reference; metrics withheld.' };
  if (n >= 51 && n <= 125) return { cls: 'platform-observation', geo: 'GLOBAL (public counters; observed from VN-located session)', rights: 'PARAPHRASE_ONLY', kind: 'competitor', source: 'youtube', superseded: 'W01.B', note: 'Competitor video reference; views/likes/comments/outlier ratio withheld (policy); Day 3 W01.B: ratios directional only, no forecasts.' };
  if (n >= 21 && n <= 50) return { cls: 'platform-observation', geo: 'GLOBAL (public counters; observed from VN-located session)', rights: 'PARAPHRASE_ONLY', kind: 'competitor', source: 'youtube', superseded: '', note: 'Competitor channel reference; subscriber count withheld (policy).' };
  return { cls: 'platform-observation', geo: 'UNKNOWN', rights: 'PARAPHRASE_ONLY', kind: 'other', source: 'manual', superseded: '', note: 'unclassified' };
}
function pubField(p: string): { text: string; reason: string } {
  if (isDate(p)) return { text: p, reason: `date-only publication date ${p} (no time/zone in source; importer needs an instant)` };
  if (/^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(p) || /^\d{4}-\d{2}\.\.\d{4}-\d{2}$/.test(p)) return { text: `N/A (data window ${p})`, reason: `data series window ${p}; no publication date` };
  if (/^\d{4}$/.test(p)) return { text: `UNKNOWN (pack recorded year only: ${p})`, reason: `pack recorded year only (${p}); page date not captured` };
  return { text: 'UNKNOWN (not recorded / page shows no date)', reason: 'publication date not recorded in pack (page shows no date or N/A)' };
}

// ---------- SOURCE_REGISTRY.csv ----------
const regHeader = ['evidence_id', 'pack', 'source_name', 'source_url', 'source_class', 'geography', 'observation_window', 'publication_date', 'observed_at_utc', 'policy_rights_status', 'freshness_days', 'superseded_by', 'artifact_path', 'sha256', 'sha256_check', 'id_mapping', 'notes'];
const regRows: string[][] = [];
const d2Class = new Map<string, D2Class>();
for (const r of registry) {
  const c = classifyD2(r);
  d2Class.set(r.evidence_id!, c);
  const pub = pubField(r.publication_date ?? '');
  const win = /\.\./.test(r.publication_date ?? '') ? r.publication_date! : 'snapshot';
  const h = artifactHash('day2', r.supporting_artifact_path ?? '');
  regRows.push([
    r.evidence_id!, 'day2', r.source_name!, r.source_url!, c.cls, c.geo, win, pub.text, r.observation_datetime_utc!, c.rights,
    String(daysBetween(r.observation_datetime_utc!.slice(0, 10), AS_OF_DATE)), c.superseded, r.supporting_artifact_path!, h.sha256, h.verified, 'DAY2_REGISTRY (13_evidence_registry.csv)', c.note,
  ]);
}
for (const d of D3_ROWS) {
  const h = artifactHash('day3', d.file);
  regRows.push([
    d.id, 'day3', d.name, d.url, d.cls, d.geo, 'snapshot', 'UNKNOWN (page date not captured)', d.observed, 'LINK_AND_SHORT_EXCERPT',
    String(daysBetween('2026-12-07', AS_OF_DATE)), '', d.file, h.sha256, h.verified, d.mapping, d.excerpt.slice(0, 300),
  ]);
}
for (const x of D3_EXTRA) {
  const stem = path.basename(x.file, '.png');
  const h = artifactHash('day3', x.file);
  regRows.push([
    `A3-ART-${stem}`, 'day3', x.name, '', 'official-doc', 'GLOBAL', 'snapshot', 'UNKNOWN (page date not captured)', D3_UPPER, 'LINK_AND_SHORT_EXCERPT',
    String(daysBetween('2026-12-07', AS_OF_DATE)), '', x.file, h.sha256, h.verified,
    `UNRESOLVED: Day 3 declares A3-EV-0001..0035 but never cites 0031..0035 individually; attached to parent ${x.parent} by topic`, `secondary capture for ${x.parent}`,
  ]);
}
fs.mkdirSync(DOCS, { recursive: true });
fs.writeFileSync(path.join(DOCS, 'SOURCE_REGISTRY.csv'), toCsv(regHeader, regRows));

// ---------- wr.evidence/1 (Day 2 + Day 3) ----------
const evHeader = ['source_id', 'evidence_class', 'url', 'published_at', 'published_reason', 'retrieved_at', 'observed_at', 'region', 'region_meaning', 'locale', 'kind', 'claim_key', 'claim_value', 'metric_name', 'metric_unit', 'metric_definition', 'value', 'value_reason', 'excerpt', 'reliability', 'syndication_of', 'rights', 'supersedes'];
const ev2: string[][] = [];
const ev2Log = { dataset: 'datasets/13_evidence_registry.csv -> evidence-day2.csv (wr.evidence/1)', rowsIn: registry.length, rowsOut: 0, droppedFields: [] as { field: string; reason: string }[], droppedRows: [] as { id: string; reason: string }[], notes: [] as string[] };
ev2Log.droppedFields.push(
  { field: 'observed_facts', reason: 'not copied: carries competitor metrics (policy), derived Trends statistics incl. REJECTED W01.A percentages, and unverified affiliate figures; excerpt is a WR-written paraphrase instead' },
  { field: 'collection_method, evidence_classification, confidence_level, workstream_id, video_id, observed_timestamp, evidence_modality', reason: 'no importer column; kept in SOURCE_REGISTRY.csv / pack' },
  { field: 'publication_date', reason: 'date-only or N/A/ranges: published_at left empty and published_reason states why (retrieval date is never a publication date)' },
  { field: 'supporting_artifact_path', reason: 'no importer column; artifact path + SHA-256 kept in SOURCE_REGISTRY.csv' },
);
ev2Log.notes.push('claim_key carries the pack id as pack:<lower-case id> for traceability; supersedes column left empty (it expects WR evidence ids; Day 3 supersession is recorded in SOURCE_REGISTRY.csv / CORRECTION_LEDGER.md)');
ev2Log.notes.push('evidence_class OWNER_IMPORT: third-party research pack supplied by the owner; WR did not read these pages itself');
for (const r of registry) {
  const c = d2Class.get(r.evidence_id!)!;
  if (c.rights === 'NOT_IMPORTED_POLICY') {
    ev2Log.droppedRows.push({ id: r.evidence_id!, reason: c.note });
    continue;
  }
  const pub = pubField(r.publication_date ?? '');
  const isTrends = c.source === 'google-trends';
  const isOfficial = c.cls === 'official-doc' || c.cls === 'official-policy';
  let excerpt: string;
  if (isTrends) excerpt = `Google Trends export (geo=US, YouTube Search) for this one comparison group and window; values are a relative index 0-100 within this export only (not volume, not share, not Shorts Feed demand). ${c.superseded ? `Derived Day 2 percentages for this group are REJECTED (${c.superseded}).` : ''}`;
  else if (c.kind === 'affiliate-terms') excerpt = `Day 2 observed the public affiliate page "${r.source_name}". Commission and payout figures are not stored here: re-verify on the official page before any claim or link (terms behind login UNKNOWN).`;
  else if (isOfficial) excerpt = `Official YouTube Help page "${r.source_name}" observed by the Day 2 pack; revalidated in Day 3 W01.E. ${r.evidence_id === 'A2-EV-0158' ? 'Announced thresholds apply to new entrants only from 2027-02-01.' : ''}`;
  else if (c.kind === 'competitor') excerpt = `Competitor reference: ${r.source_name}. Metrics withheld (POLICY_BLOCKED A2 rule); Day 3 W01.B: outlier ratios are directional only, never forecasts.`;
  else excerpt = `${r.source_name}: ${c.note}`;
  ev2.push([
    c.source, 'OWNER_IMPORT', r.source_url!, '', pub.reason, r.observation_datetime_utc!, r.observation_datetime_utc!,
    isTrends ? 'US' : 'GLOBAL', isTrends ? 'MEASURED' : 'UNKNOWN', 'en-US', c.kind, `pack:${r.evidence_id!.toLowerCase()}`, '', '', '', '', '', '',
    excerpt.trim().slice(0, 600), isOfficial || isTrends ? 'PRIMARY' : 'SECONDARY', '', c.rights, '',
  ]);
}
ev2Log.rowsOut = ev2.length;
log.push(ev2Log);
const ev2Csv = plainCsv(evHeader, ev2);
writeOut('evidence-day2.csv', ev2Csv);

const ev3: string[][] = [];
const ev3Log = { dataset: 'Day 3 evidence ids (reconstructed; no Day 3 registry dataset) -> evidence-day3.csv (wr.evidence/1)', rowsIn: D3_ROWS.length + D3_EXTRA.length, rowsOut: 0, droppedFields: [] as { field: string; reason: string }[], droppedRows: [] as { id: string; reason: string }[], notes: [] as string[] };
ev3Log.notes.push('retrieved_at: YPP/metrics pages use the end of the W01.E window (2026-12-07T15:12:00Z); other captures have no recorded time, so the closeout instant 2026-12-07T15:22:00Z is used as an upper bound (stated in SOURCE_REGISTRY.csv)');
for (const x of D3_EXTRA) ev3Log.droppedRows.push({ id: `A3-ART-${path.basename(x.file, '.png')}`, reason: `secondary capture of ${x.parent}; id UNRESOLVED (A3-EV-0031..0035 never cited); represented by the parent row` });
for (const d of D3_ROWS) {
  ev3.push([
    d.source, 'OWNER_IMPORT', d.url, '', 'page date not captured in Day 3 pack', d.retrievedAt, d.retrievedAt, d.geo === 'US' ? 'US' : 'GLOBAL', d.geo === 'US' ? 'MEASURED' : 'UNKNOWN', 'en-US',
    d.kind, `pack:${d.id.toLowerCase()}`, '', '', '', '', '', '', d.excerpt.slice(0, 600), 'PRIMARY', '', 'LINK_AND_SHORT_EXCERPT', '',
  ]);
}
ev3Log.rowsOut = ev3.length;
log.push(ev3Log);
const ev3Csv = plainCsv(evHeader, ev3);
writeOut('evidence-day3.csv', ev3Csv);

// ---------- wr.trends-csv/1 ----------
const TREND_EV: Record<string, string> = { '16': 'A2-EV-0006', '17': 'A2-EV-0007', '18': 'A2-EV-0008', '19': 'A2-EV-0009', '20': 'A2-EV-0010', '21': 'A2-EV-0011', '22': 'A2-EV-0012', '23': 'A2-EV-0013', '24': 'A2-EV-0014', '25': 'A2-EV-0015', '26': 'A2-EV-0013' };
const GT = path.join(DAY2, 'evidence', 'google_trends');
const trendFiles = fs.readdirSync(GT).filter((f) => f.endsWith('.csv')).sort();
const trends: { file: string; compatible: boolean; reason: string; evidenceId: string | null; sha256: string; manifest: string; geo?: string; property?: string; retrievedAt?: string; granularity?: string; window?: string; registryWindow?: string; terms?: string[]; rows?: number; cli?: string[]; flags: string[] }[] = [];
for (const f of trendFiles) {
  const rel = `evidence/google_trends/${f}`;
  const bytes = fs.readFileSync(path.join(GT, f));
  const h = artifactHash('day2', rel);
  const t = parseCsv(bytes);
  const flags: string[] = [];
  const isMulti = /^multiTimeline_(\d+)_/.exec(f);
  if (!isMulti) {
    const second = (t.rows[0] ?? []).join(',');
    trends.push({ file: f, compatible: false, reason: `UNSUPPORTED_LAYOUT: Related queries export (TOP/RISING lists, header "${second.slice(0, 80)}"); wr.trends-csv/1 accepts only Interest-over-time exports`, evidenceId: null, sha256: h.sha256, manifest: h.verified, flags });
    continue;
  }
  const evId = TREND_EV[isMulti[1]!] ?? null;
  const ev = evId ? evById.get(evId) : undefined;
  if (!evId || !ev) {
    trends.push({ file: f, compatible: false, reason: 'no evidence-registry row: retrievedAt would have to be guessed (never guessed)', evidenceId: null, sha256: h.sha256, manifest: h.verified, flags });
    continue;
  }
  const u = new URL(ev.source_url!);
  const geo = u.searchParams.get('geo');
  const gprop = u.searchParams.get('gprop');
  const header = (t.rows[0] ?? []).map((x) => x.trim());
  const catOk = t.header.length === 1 && /^Category:/.test(t.header[0]!);
  const gran = header[0];
  const geos = new Set(header.slice(1).map((x) => /^(.+?): \((.+)\)$/.exec(x)?.[2] ?? '?'));
  const periods = t.rows.slice(1).map((r) => (r[0] ?? '').trim()).filter(Boolean);
  const window = `${periods[0]}..${periods[periods.length - 1]}`;
  const problems: string[] = [];
  if (!catOk) problems.push('no Category line');
  if (gran !== 'Day' && gran !== 'Week') problems.push(`granularity column "${gran}"`);
  if (geo !== 'US' || geos.size !== 1 || !geos.has('United States')) problems.push(`geo mismatch (url geo=${geo}, header geos ${[...geos].join('|')})`);
  if (gprop !== 'youtube') problems.push(`property mismatch (gprop=${gprop})`);
  if (ev.publication_date !== window) flags.push(`registry window ${ev.publication_date} differs from file window ${window}${isMulti[1] === '26' ? ' (A2-EV-0013 is named "12m & 90d" and covers this 90d export; its retrievedAt is shared with the 12m sibling, exact download minute not recorded)' : ''}`);
  if (gran === 'Day' && periods[periods.length - 1] === ev.observation_datetime_utc!.slice(0, 10)) flags.push('last day equals the retrieval day: that period is likely partial (Google Trends marks it only in the UI)');
  const compatible = problems.length === 0;
  let outRel: string | undefined;
  if (compatible) {
    outRel = `trends/${f}`;
    writeOut(outRel, bytes); // byte-identical copy of the native export; one file = one comparison group = one series (never merged)
  }
  trends.push({
    file: f, compatible, reason: compatible ? 'Interest-over-time export; geo US and property youtube verified against header and registry URL' : problems.join('; '), evidenceId: evId, sha256: h.sha256, manifest: h.verified,
    geo: 'US', property: 'youtube', retrievedAt: ev.observation_datetime_utc!, granularity: gran === 'Day' ? 'day' : 'week', window, registryWindow: ev.publication_date!, terms: header.slice(1), rows: periods.length,
    cli: compatible ? ['--schema', 'wr.trends-csv/1', '--source', 'google-trends', '--geo', 'US', '--property', 'youtube', '--retrieved-at', ev.observation_datetime_utc!, '--file', path.join(OUT, outRel!), '--label', `YT-US.02.A2 ${evId} ${f}`] : undefined,
    flags,
  });
}
log.push({ dataset: 'evidence/google_trends/*.csv -> trends/*.csv (wr.trends-csv/1)', rowsIn: trendFiles.length, rowsOut: trends.filter((t) => t.compatible).length, droppedFields: [], droppedRows: trends.filter((t) => !t.compatible).map((t) => ({ id: t.file, reason: t.reason })), notes: ['compatible files are copied byte-for-byte; meta geo/property/retrievedAt come from the evidence registry row; windows are never merged'] });
writeOut('trends-manifest.json', `${JSON.stringify(trends, null, 2)}\n`);

// ---------- local self-preview with the real importer (pure, no DB) ----------
const self: Record<string, { rowsTotal: number; rowsValid: number; errors: { row: number; column: string | null; code: string }[] }> = {};
const pv = (name: string, schema: 'wr.youtube-channels/1' | 'wr.youtube-videos/1' | 'wr.evidence/1' | 'wr.trends-csv/1', content: string | Uint8Array, meta?: Record<string, string>) => {
  const p = previewImport(schema, typeof content === 'string' ? Buffer.from(content, 'utf8') : content, { now: SELF_PREVIEW_NOW, meta, defaultEvidenceClass: 'OWNER_IMPORT' });
  self[name] = { rowsTotal: p.rowsTotal, rowsValid: p.rowsValid, errors: p.errors.map((e) => ({ row: e.row, column: e.column, code: e.code })) };
};
pv('youtube-channels.csv', 'wr.youtube-channels/1', channelsCsv);
pv('youtube-videos-shorts.csv', 'wr.youtube-videos/1', shortsCsv);
pv('youtube-videos-longform.csv', 'wr.youtube-videos/1', longCsv);
pv('evidence-day2.csv', 'wr.evidence/1', ev2Csv);
pv('evidence-day3.csv', 'wr.evidence/1', ev3Csv);
for (const t of trends.filter((x) => x.compatible)) pv(`trends/${t.file}`, 'wr.trends-csv/1', fs.readFileSync(path.join(GT, t.file)), { geo: 'US', property: 'youtube', retrievedAt: t.retrievedAt! });

// ---------- input digests + log ----------
const inputs = ['datasets/01_competitors.csv', 'datasets/02_shorts_observations.csv', 'datasets/03_longform_observations.csv', 'datasets/13_evidence_registry.csv'].map((rel) => ({ pack: 'day2', rel, ...artifactHash('day2', rel) }));
const outputs = fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => f.endsWith('.csv')).sort().map((f) => ({ file: f.replace(/\\/g, '/'), sha256: sha256(fs.readFileSync(path.join(OUT, f))) }));
const conversion = {
  tool: 'scripts/a7/research-to-wr-import.ts', asOfDate: AS_OF_DATE, selfPreviewNow: SELF_PREVIEW_NOW,
  packDigests: { day1Md: '80a890ef9427beefa1a6722ab3ae2458b60e423e9d07601b58d8752234c82163 (reference only; file not in extracted folder)', day2Zip: '4a87dca0b76804f0658ac5b8ee807800a8d1b89edd0a8162384f3aa36c645243', day3Zip: '47391dc5ab44e1ac8596876cf58e2110fd6efe9dacc4f60999bb0a861537a42f', a41Prompt: '35e852a0d703d758cc641d45b8eb4477ffc471b25fd96162fe73a4cb0be937f2 (reference only, never executed)' },
  competitorMetricsPolicy: POLICY_REASON, inputs, outputs, datasets: log, selfPreview: self,
  registry: { rows: regRows.length, day2: registry.length, day3Ids: D3_ROWS.length, day3UnresolvedArtifacts: D3_EXTRA.length, sha256Checks: regRows.reduce<Record<string, number>>((a, r) => ((a[r[14]!.replace(/\(.*$/, '')] = (a[r[14]!.replace(/\(.*$/, '')] ?? 0) + 1), a), {}) },
};
writeOut('conversion-log.json', `${JSON.stringify(conversion, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ out: OUT, registryRows: regRows.length, outputs, selfPreview: Object.fromEntries(Object.entries(self).map(([k, v]) => [k, { total: v.rowsTotal, valid: v.rowsValid, errors: v.errors.length }])), trendsCompatible: trends.filter((t) => t.compatible).length, trendsIncompatible: trends.filter((t) => !t.compatible).length }, null, 1)}\n`);
