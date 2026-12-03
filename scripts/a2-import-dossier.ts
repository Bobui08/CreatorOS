/**
 * WR-01.A2 — import the REAL Work Rewired dossier (docs/wr-01/a2/dossier/raw/*.csv + TOPIC_CANDIDATES_DRAFT.json)
 * into an app data dir through the normal owner workflow (preview -> owner commit -> IMPORT_COMMIT job), propose the
 * candidates, score them and build the A3 export. Re-runnable: identical files are recognized as duplicates.
 *
 *   node scripts/a2-import-dossier.ts [--data .wr-data] [--out docs/wr-01/a2/dossier]
 *
 * No network. Nothing here posts, schedules, approves or touches plans.
 */
import fs from 'node:fs';
import path from 'node:path';
import { canonicalUrl, toCsv } from '@wr/research';
import { AppService } from '@wr/service';
import { scope } from '@wr/storage';
import { WORK_REWIRED } from '@wr/testing';
import type { CandidateBody, ResearchProfileBody, ScoreComponent } from '@wr/contracts';

const ROOT = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : d;
};
const dataDir = path.resolve(arg('data', path.join(ROOT, '.wr-data')));
const outDir = path.resolve(arg('out', path.join(ROOT, 'docs', 'wr-01', 'a2', 'dossier')));
const RAW = path.join(ROOT, 'docs', 'wr-01', 'a2', 'dossier', 'raw');
const CH = 'work-rewired';

export const REAL_PROFILE: ResearchProfileBody = {
  targetMarkets: ['US'], locale: 'en-US', language: 'en', ageBands: ['25-44'], ageBandsAre: 'HYPOTHESIS',
  niche: 'AI tools & automation for creators, freelancers and solopreneurs (productivity)',
  subniches: ['free/local AI', 'AI automation workflows', 'tool comparisons', 'hands-on AI experiments'],
  audienceJobs: ['cut tool costs without losing capability', 'automate repetitive client/admin work', 'choose the right AI tool quickly', 'keep client data private'],
  pillars: ['ai-experiments', 'save-money-free-local-ai', 'ai-automation', 'tool-comparisons'],
  monetizationGoals: ['ads', 'affiliate', 'digital-product'], excludedTopics: ['get-rich-quick', 'guaranteed income', 'channel-warming myths'],
  formats: ['short', 'long'], formatNotes: 'Shorts 35-75 s exploratory; long form 5-10 min exploratory; faceless cinematic explainer + real screen demo',
  constraints: ['owner-produced demos only', 'no paid tool purchases required for A2', 'American English audience copy'],
  sourcePreferences: ['google-trends', 'youtube', 'official-docs', 'github', 'hackernews', 'audience-research'], windowDays: 90, timezone: 'America/New_York',
};

interface Draft {
  key: string; title: string; angle: string; painPoint: string; benefit: string; pillar: string; format: 'short' | 'long'; classification: 'EVERGREEN' | 'TRENDING' | 'SEASONAL';
  hookConcept: string; distinctness: string; claims: { text: string; status: 'EVIDENCED' | 'INFERENCE' | 'HYPOTHESIS'; evidenceUrls: string[]; essential: boolean }[];
  counterevidence: string[]; unknowns: string[]; requiredDemo: { needed: boolean; description: string; available: 'YES' | 'NO' | 'UNKNOWN' };
  monetizationRoute: 'ads' | 'affiliate' | 'digital-product' | 'none'; monetizationNotes: string;
  componentDrafts: Record<ScoreComponent, { score: number | null; reason: string; basis: 'MEASURED' | 'EDITORIAL_JUDGMENT' | 'DERIVED' | 'UNKNOWN'; evidenceUrls: string[] }>;
}

async function drain(svc: AppService, max = 50) {
  const s = scope(svc.workspaceId, CH);
  for (let i = 0; i < max; i++) {
    const c = svc.research.claim('a2-import', 120_000, s);
    if (!c) return;
    await svc.research.execute(c, 'a2-import');
  }
}

async function main() {
  const svc = new AppService({ dataDir, withOwnerAuthority: true });
  const owner = svc.ownerPrincipal('a2-dossier-import');
  const ws = svc.workspaceId;
  const log: string[] = [];
  try {
    if (!svc.listChannels(owner, ws).some((c) => c.id === CH)) {
      svc.createChannel(owner, ws, WORK_REWIRED.channel, WORK_REWIRED.brand, [{ id: 'wr-yt', platform: 'youtube', displayName: '@WorkRewiredMedia (UNVERIFIED)' }]);
      log.push(`created channel ${CH}`);
    }
    const prof = svc.research.setProfile(owner, ws, CH, { body: REAL_PROFILE, dataClass: 'REAL' });
    log.push(`profile revision ${prof.revision} (${prof.dataClass}) digest ${prof.digest.slice(0, 12)}`);

    const imports: Array<[string, string, string]> = [
      ['wr.youtube-channels/1', 'youtube', 'youtube-channels.csv'],
      ['wr.evidence/1', 'manual', 'evidence.csv'],
    ];
    for (const [schemaId, sourceId, file] of imports) {
      const content = fs.readFileSync(path.join(RAW, file)).toString('base64');
      // evidence_class is per row in the file (PUBLIC_READ_VERIFIED / SEARCH_ONLY); the default class only fills blanks.
      const pv = svc.research.previewImport(owner, ws, CH, { schemaId, sourceId, content, encoding: 'base64', evidenceClass: schemaId === 'wr.evidence/1' ? 'UNKNOWN' : 'SEARCH_ONLY', partialPolicy: 'REJECT_BATCH', label: `REAL dossier ${file}` });
      const r = pv.receipt;
      log.push(`preview ${file}: rows ${r.rowsTotal}, valid ${r.rowsValid}, errors ${r.errors.length}${r.duplicateOf ? `, duplicate of ${r.duplicateOf}` : ''}`);
      for (const e of r.errors.slice(0, 30)) log.push(`   row ${e.row} ${e.column ?? ''} ${e.code}: ${e.message}`);
      const c = svc.research.commitImport(owner, ws, CH, r.importId);
      log.push(`commit ${file}: ${c.note}`);
      await drain(svc);
      const after = svc.research.getImport(owner, ws, CH, r.importId);
      log.push(`   -> ${after.status}${after.observationsAdded !== null ? ` (+${after.observationsAdded})` : ''}${after.reason ? ` ${after.reason}` : ''}`);
    }

    const items = svc.research.evidence(owner, ws, CH).items;
    const byUrl = new Map<string, string[]>();
    for (const e of items) if (e.url) (byUrl.get(e.url) ?? byUrl.set(e.url, []).get(e.url)!).push(e.evidenceId);
    const ids = (urls: string[], where: string) => {
      const out: string[] = [];
      for (const u of urls) {
        let cu: string;
        try {
          cu = canonicalUrl(u);
        } catch {
          throw new Error(`${where}: invalid URL ${u}`);
        }
        const found = byUrl.get(cu);
        if (!found) throw new Error(`${where}: URL not in imported evidence: ${u}`);
        out.push(...found);
      }
      return [...new Set(out)].slice(0, 20);
    };
    const drafts = JSON.parse(fs.readFileSync(path.join(outDir, 'TOPIC_CANDIDATES_DRAFT.json'), 'utf8')) as Draft[];
    // Deterministic: re-check dates are anchored on the newest imported evidence observation, not the wall clock.
    const evAsOf = Date.parse(svc.research.evidence(owner, ws, CH).items.map((e) => e.observedAt).sort().at(-1) ?? '2026-12-01T00:00:00Z');
    const recheck = (cls: string) => new Date(evAsOf + (cls === 'EVERGREEN' ? 30 : 7) * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    let proposed = 0;
    for (const d of drafts) {
      const candidateId = d.key.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 60);
      const components = Object.fromEntries(
        (Object.keys(d.componentDrafts) as ScoreComponent[]).map((k) => {
          const c = d.componentDrafts[k];
          return [k, { score: c.score, reason: c.reason.slice(0, 400) || 'no reason given', evidenceIds: ids(c.evidenceUrls ?? [], `${d.key}.${k}`), basis: c.score === null ? 'UNKNOWN' : c.basis }];
        }),
      ) as CandidateBody['components'];
      const body: CandidateBody = {
        title: d.title, angle: d.angle, language: 'en-US', painPoint: d.painPoint, benefit: d.benefit, pillar: d.pillar, format: d.format, classification: d.classification, classificationIsHypothesis: true,
        hookConcept: d.hookConcept, distinctness: d.distinctness,
        claims: d.claims.map((c, i) => ({ text: c.text, status: c.status, evidenceIds: ids(c.evidenceUrls, `${d.key}.claims[${i}]`), essential: c.essential })),
        counterevidence: d.counterevidence, unknowns: d.unknowns, requiredDemo: d.requiredDemo,
        rightsNotes: 'Owner-made screen recordings and own footage only; no competitor clips, thumbnails, scripts or titles reused.',
        disclosures: d.monetizationRoute === 'affiliate' ? ['AI_ASSISTANCE', 'AFFILIATE'] : ['AI_ASSISTANCE'],
        lumreelsFeasibility: { estimate: 'UNCERTAIN', basis: 'Not render-tested in A2; faceless explainer + screen-demo structure', verifiedRender: false },
        resourceEstimate: { minutes: null, basis: 'unknown: no production benchmark for this format yet (A0 draft benchmark is not a verified rate)' },
        monetization: { route: d.monetizationRoute, status: d.monetizationRoute === 'none' ? 'NOT_APPLICABLE' : 'POTENTIAL_UNVERIFIED', notes: d.monetizationNotes.slice(0, 300) },
        components, blockers: [], recheckAt: recheck(d.classification),
      };
      try {
        svc.research.proposeCandidate(owner, ws, CH, { candidateId, body });
        proposed++;
      } catch (e) {
        log.push(`candidate ${d.key} REJECTED: ${(e as Error).message.slice(0, 400)}`);
      }
    }
    log.push(`candidates proposed: ${proposed}/${drafts.length}`);

    svc.research.requestRun(owner, ws, CH, { kind: 'SCORE' });
    svc.research.requestRun(owner, ws, CH, { kind: 'OUTLIERS' });
    svc.research.requestRun(owner, ws, CH, { kind: 'TRENDS' });
    svc.research.requestRun(owner, ws, CH, { kind: 'EXPORT' });
    await drain(svc);
    const exp = svc.research.latestRun(owner, ws, CH, 'EXPORT');
    if (!exp) throw new Error('export run missing');
    const ex = svc.research.getExport(owner, ws, CH, exp.id);
    fs.writeFileSync(path.join(outDir, 'A3_RESEARCH_EXPORT.json'), JSON.stringify(ex.json, null, 2));
    const list = svc.research.listCandidates(owner, ws, CH);
    fs.writeFileSync(path.join(outDir, 'TOPIC_CANDIDATES.json'), JSON.stringify({ dataClass: 'REAL', scoreRunId: list.scoreRunId, cutoff: list.cutoff, items: list.items }, null, 2));
    fs.writeFileSync(path.join(outDir, 'TOPIC_CANDIDATES.csv'), toCsv(
      ['rank', 'candidate_id', 'title', 'pillar', 'format', 'classification', 'priority', 'conservative_score', 'observed_score', 'coverage', 'confidence', 'hold_reasons', 'demo_required'],
      list.items.map((i, n) => [n + 1, i.candidate.candidateId, i.candidate.body.title, i.candidate.body.pillar, i.candidate.body.format, i.candidate.body.classification, i.score?.priority ?? 'UNSCORED', i.score?.conservativeScore ?? '', i.score?.observedScore ?? '', i.score?.coverage ?? '', i.score?.confidence ?? '', (i.score?.holdReasons ?? []).join(' | '), i.candidate.body.requiredDemo.needed ? i.candidate.body.requiredDemo.description : 'no']),
    ));
    const md = [
      '# Work Rewired — topic candidates (REAL data, A2)', '',
      `Score run ${list.scoreRunId} at ${list.cutoff}; config ${svc.research.getProfile(owner, ws, CH)!.scoreConfig.version}. Export digest \`${ex.json.digest}\`.`, '',
      'Scores rank research priority under incomplete evidence (no Trends export and no competitor video metrics yet); they are **not** probabilities of views. HOLD = do not treat as ready until the listed reasons are resolved.', '',
      '| # | Title | Pillar | Format | Priority | Conservative | Observed | Coverage | Holds |', '|---|---|---|---|---|---|---|---|---|',
      ...list.items.map((i, n) => `| ${n + 1} | ${i.candidate.body.title.replace(/\|/g, '/')} | ${i.candidate.body.pillar} | ${i.candidate.body.format} | ${i.score?.priority ?? '-'} | ${i.score?.conservativeScore ?? '-'} | ${i.score?.observedScore ?? '-'} | ${i.score ? Math.round(i.score.coverage * 100) + '%' : '-'} | ${(i.score?.holdReasons ?? []).map((h) => h.split(':')[0]).filter((v, k, a) => a.indexOf(v) === k).join(', ') || '-'} |`),
      '',
    ].join('\n');
    fs.writeFileSync(path.join(outDir, 'TOPIC_CANDIDATES.md'), md);
    const st = svc.research.status(owner, ws, CH);
    log.push(`status: ${JSON.stringify(st.counts)}`);
    log.push(`export ${exp.id} digest ${ex.json.digest} candidates ${ex.json.candidates.length}`);
  } finally {
    svc.close();
    fs.writeFileSync(path.join(outDir, 'IMPORT_LOG.txt'), log.join('\n') + '\n');
    console.log(log.join('\n'));
  }
}
await main();
