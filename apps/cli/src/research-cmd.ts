import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '@wr/contracts';
import type { Principal } from '@wr/core';
import { scope } from '@wr/storage';
import type { AppService } from '@wr/service';
import { fileYtCache, httpsTransport, runYouTubeApi, type YtChannelInput, type YtFormatOverride } from '@wr/research';

export const RESEARCH_USAGE = `Market research (A2; owner key; manual/import-first; no scraping):
  wr research status <ch> | sources list <ch> | sources public-read on|off
  wr research profile show <ch> | profile set <ch> --file <json {body,dataClass,scoreConfig?,outlierConfig?}>
  wr research import preview <ch> --schema <wr.trends-csv/1|wr.youtube-videos/1|wr.youtube-channels/1|wr.evidence/1> --source <id> --file <csv>
        [--policy REJECT_BATCH|VALID_ROWS_ONLY] [--class OWNER_IMPORT|PUBLIC_READ_VERIFIED|DOC_ONLY|SEARCH_ONLY] [--label T]
        [--geo US --property web|youtube|news|images|shopping --category C --retrieved-at ISO]   (trends only)
  wr research import commit <ch> <importId> [--wait] | import list <ch> | import show <ch> <importId>
  wr research collect <ch> [--github owner/repo,...] [--hn "q1|q2"] [--wait]   (needs public-read on)
  wr research youtube <ch> --file <json {channels:[{channelId,competitorId?,relevance,relevanceReason}],maxVideosPerChannel?,formatOverrides?}>
        --out <dir> --owner-confirm=yes   (YouTube Data API v3 read-only; needs public-read on + WR_YOUTUBE_API_KEY; writes CSVs, stages channels)
  wr research competitors list <ch> | videos list <ch> [--competitor ID] | evidence list <ch> [--as-of ISO]
  wr research outliers run <ch> [--cutoff ISO] [--wait] | trends run <ch> [--cutoff ISO] [--wait]
  wr research topics propose <ch> --file <json {candidateId,body}> | score <ch> [--wait] | list <ch> | show <ch> <candidateId>
  wr research topics review <ch> <candidateId> <revision> <UNREVIEWED|OWNER_LIKED|OWNER_REJECTED|OWNER_HOLD> [--note T]
  wr research export <ch> [--cutoff ISO] [--rebuild] [--wait] [--out <dir>] | jobs <ch> | job cancel|retry <ch> <jobId>`;

type Show = (v: unknown, human?: (v: never) => string) => void;
const TERMINAL = ['SUCCEEDED', 'FAILED_FINAL', 'CANCELLED', 'BLOCKED'];

/** Run research jobs of one channel in-process until `jobId` is terminal (fenced; safe alongside a server worker). */
export async function waitResearch(svc: AppService, owner: Principal, ws: string, ch: string, jobId: string, timeoutMs = 120_000) {
  const only = scope(ws, ch);
  const end = Date.now() + timeoutMs;
  const worker = `cli-rw-${process.pid}`;
  while (Date.now() < end) {
    const j = svc.research.job(owner, ws, ch, jobId).job;
    if (TERMINAL.includes(j.state)) return j;
    const c = svc.research.claim(worker, 60_000, only);
    if (c) await svc.research.execute(c, worker);
    else await new Promise((r) => setTimeout(r, 500));
  }
  throw new AppError('INTERNAL', `research job ${jobId} not finished after ${timeoutMs} ms (still queued or retrying)`);
}

/** `wr research …` — thin adapter over svc.research (same validation/authorization as HTTP and MCP). */
export async function researchCmd(
  svc: AppService, owner: Principal, ws: string, rest: string[], flags: Record<string, string | true>, show: Show, readJson: (f: string | true | undefined) => unknown,
): Promise<number> {
  const R = svc.research;
  const need = (v: string | undefined, n: string): string => {
    if (!v) throw new AppError('VALIDATION_FAILED', `missing <${n}>\n\n${RESEARCH_USAGE}`);
    return v;
  };
  const str = (k: string) => (typeof flags[k] === 'string' ? (flags[k] as string) : undefined);
  const [sub, verb, ...args] = rest;
  const done = async (r: { job: { id: string } }, ch: string) => {
    if (!flags.wait) return show(r), 0;
    const j = await waitResearch(svc, owner, ws, ch, r.job.id);
    show(j);
    return j.state === 'SUCCEEDED' ? 0 : j.state === 'BLOCKED' ? 4 : 1;
  };
  switch (sub) {
    case 'status':
      return show(R.status(owner, ws, need(verb, 'ch'))), 0;
    case 'jobs':
      return show(R.jobs(owner, ws, need(verb, 'ch'))), 0;
    case 'job':
      if (verb === 'cancel' || verb === 'retry') return show(R.jobAction(owner, ws, need(args[0], 'ch'), need(args[1], 'jobId'), verb)), 0;
      break;
    case 'sources':
      if (verb === 'list') return show(R.sources(owner, ws, need(args[0], 'ch'))), 0;
      if (verb === 'public-read' && (args[0] === 'on' || args[0] === 'off')) return show(R.setPublicRead(owner, ws, args[0] === 'on')), 0;
      break;
    case 'profile':
      if (verb === 'show') return show(R.getProfile(owner, ws, need(args[0], 'ch'))), 0;
      if (verb === 'set') return show(R.setProfile(owner, ws, need(args[0], 'ch'), readJson(flags.file))), 0;
      break;
    case 'import': {
      const ch = need(args[0], 'ch');
      if (verb === 'preview') {
        const file = need(str('file'), 'file');
        const meta: Record<string, string> = {};
        for (const [k, m] of [['geo', 'geo'], ['property', 'property'], ['category', 'category'], ['retrieved-at', 'retrievedAt']] as const) {
          const v = str(k);
          if (v) meta[m] = v;
        }
        return show(R.previewImport(owner, ws, ch, {
          schemaId: need(str('schema'), 'schema'), sourceId: need(str('source'), 'source'), content: fs.readFileSync(path.resolve(file)).toString('base64'), encoding: 'base64',
          partialPolicy: str('policy') ?? 'REJECT_BATCH', evidenceClass: str('class') ?? 'OWNER_IMPORT', meta, label: str('label') ?? path.basename(file),
        })), 0;
      }
      if (verb === 'commit') {
        const r = R.commitImport(owner, ws, ch, need(args[1], 'importId'));
        if (!r.job) return show(r), r.receipt.status === 'REJECTED' ? 1 : 0;
        return done({ job: r.job }, ch);
      }
      if (verb === 'list') return show(R.listImports(owner, ws, ch)), 0;
      if (verb === 'show') return show(R.getImport(owner, ws, ch, need(args[1], 'importId'))), 0;
      break;
    }
    case 'collect': {
      const ch = need(verb, 'ch');
      const gh = str('github');
      const hn = str('hn');
      return done(R.requestCollect(owner, ws, ch, { github: gh ? gh.split(',').map((x) => x.trim()).filter(Boolean) : [], hnQueries: hn ? hn.split('|').map((x) => x.trim()).filter(Boolean) : [] }), ch);
    }
    case 'youtube': {
      const ch = need(verb, 'ch');
      const spec = readJson(need(str('file'), 'file')) as { channels?: YtChannelInput[]; maxVideosPerChannel?: number; formatOverrides?: Record<string, YtFormatOverride> };
      const out = path.resolve(need(str('out'), 'out'));
      const r = await runYouTubeApi({
        publicReadEnabled: R.publicReadEnabled(ws), ownerConfirmed: flags['owner-confirm'] === true || flags['owner-confirm'] === 'yes', env: process.env,
        channels: spec.channels ?? [], maxVideosPerChannel: spec.maxVideosPerChannel, formatOverrides: spec.formatOverrides,
        transport: httpsTransport, cache: fileYtCache(path.join(svc.dataDir, 'research-cache', 'youtube')), now: () => new Date().toISOString(),
      });
      if (r.status === 'BLOCKED') return show(r), 4;
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, 'youtube-channels.csv'), r.channelsCsv);
      fs.writeFileSync(path.join(out, 'youtube-videos.csv'), r.videosCsv);
      fs.writeFileSync(path.join(out, 'youtube-receipt.json'), `${JSON.stringify(r.receipt, null, 2)}\n`);
      const staged = R.previewImport(owner, ws, ch, {
        schemaId: 'wr.youtube-channels/1', sourceId: 'youtube', content: r.channelsCsv, evidenceClass: 'PUBLIC_READ_VERIFIED', label: `youtube-data-api ${r.receipt.startedAt}`,
      });
      return show({ receipt: r.receipt, stagedChannels: staged.receipt, next: [
        `wr research import commit ${ch} ${staged.receipt.importId} --wait`,
        `wr research import preview ${ch} --schema wr.youtube-videos/1 --source youtube --class PUBLIC_READ_VERIFIED --file ${path.join(out, 'youtube-videos.csv')}`,
      ] }), 0;
    }
    case 'competitors':
      if (verb === 'list') return show(R.competitors(owner, ws, need(args[0], 'ch'))), 0;
      break;
    case 'videos':
      if (verb === 'list') return show(R.videos(owner, ws, need(args[0], 'ch'), str('competitor'))), 0;
      break;
    case 'evidence':
      if (verb === 'list') return show(R.evidence(owner, ws, need(args[0], 'ch'), { asOf: str('as-of') })), 0;
      break;
    case 'outliers':
    case 'trends':
      if (verb === 'run') {
        const ch = need(args[0], 'ch');
        return done(R.requestRun(owner, ws, ch, { kind: sub === 'outliers' ? 'OUTLIERS' : 'TRENDS', cutoff: str('cutoff') }), ch);
      }
      break;
    case 'topics': {
      const ch = need(args[0], 'ch');
      if (verb === 'propose') return show(R.proposeCandidate(owner, ws, ch, readJson(flags.file))), 0;
      if (verb === 'score') return done(R.requestRun(owner, ws, ch, { kind: 'SCORE', cutoff: str('cutoff') }), ch);
      if (verb === 'list') {
        const l = R.listCandidates(owner, ws, ch);
        show(l, (x: typeof l) =>
          x.items.map((i, n) => [n + 1, i.score?.priority ?? 'UNSCORED', i.score?.conservativeScore ?? '-', i.score ? `cov=${Math.round(i.score.coverage * 100)}%` : 'cov=-', i.candidate.candidateId, i.candidate.body.title].join('\t')).join('\n') || '(no candidates)');
        return 0;
      }
      if (verb === 'show') {
        const id = need(args[1], 'candidateId');
        return show({ candidate: R.getCandidate(owner, ws, ch, id), revisions: R.candidateRevisions(owner, ws, ch, id) }), 0;
      }
      if (verb === 'review') return show(R.reviewCandidate(owner, ws, ch, { candidateId: need(args[1], 'candidateId'), revision: Number(need(args[2], 'revision')), status: need(args[3], 'status'), note: str('note') })), 0;
      break;
    }
    case 'export': {
      const ch = need(verb, 'ch');
      const r = R.requestRun(owner, ws, ch, { kind: 'EXPORT', cutoff: str('cutoff'), ...(flags.rebuild ? { rebuild: true } : {}) });
      if (!flags.wait) return show(r), 0;
      const j = await waitResearch(svc, owner, ws, ch, r.job.id);
      if (j.state !== 'SUCCEEDED') return show(j), j.state === 'BLOCKED' ? 4 : 1;
      const runId = (j.result as { runId: string }).runId;
      const ex = R.getExport(owner, ws, ch, runId);
      const out = str('out');
      if (out) {
        const dir = path.resolve(out);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'A3_RESEARCH_EXPORT.json'), JSON.stringify(ex.json, null, 2));
        fs.writeFileSync(path.join(dir, 'A3_RESEARCH_EXPORT.csv'), ex.csv);
        fs.writeFileSync(path.join(dir, 'A3_RESEARCH_EXPORT.md'), ex.markdown);
      }
      return show({ runId, digest: ex.json.digest, candidates: ex.json.candidates.length, dataClass: ex.json.dataClass, out: out ? path.resolve(out) : null }), 0;
    }
  }
  throw new AppError('VALIDATION_FAILED', `unknown research command: ${rest.join(' ')}\n\n${RESEARCH_USAGE}`);
}
