/** Regressions for the A2 independent review (R2-xx) and the docs-agent gap list (G-xx). */
import { describe, it, expect } from 'vitest';
import { AppError } from '@wr/contracts';
import { agentPrincipal, FakeClock } from '@wr/core';
import { guardedLookup, isBlockedIp, previewImport, scoreCandidate } from '@wr/research';
import { DEFAULT_SCORE_CONFIG } from '@wr/contracts';
import { AppService } from '@wr/service';
import { FX_CHANNELS_CSV, FX_EVIDENCE_CSV, FX_PROFILE_A, FX_PROFILE_B, fxCandidate, fxVideosCsv } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const A = 'work-rewired';
const code = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (e) {
    return (e as AppError).code ?? (e as Error).name;
  }
  return 'NO_ERROR';
};
async function drain(svc: AppService, clock: FakeClock) {
  for (let i = 0, idle = 0; i < 40 && idle < 3; i++) {
    const c = svc.research.claim('rf', 60_000);
    if (!c) {
      idle++;
      clock.advance(70_000);
      continue;
    }
    idle = 0;
    await svc.research.execute(c, 'rf');
  }
}
async function setup() {
  const clock = new FakeClock('2026-12-02T12:00:00.000Z');
  const { svc } = newService({ clock });
  const owner = svc.ownerPrincipal();
  seedTwoChannels(svc, owner);
  svc.research.setProfile(owner, WS, A, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
  svc.research.setProfile(owner, WS, 'bep-nha-fixture', { body: FX_PROFILE_B, dataClass: 'FIXTURE' });
  return { svc, clock, owner };
}

describe('A2 review fixes', () => {
  it('R2-01 cancelled import commit releases the file: import REJECTED (CANCELLED), the same bytes can be re-imported', async () => {
    const { svc, clock, owner } = await setup();
    const p1 = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.youtube-channels/1', sourceId: 'youtube', content: FX_CHANNELS_CSV });
    const job = svc.research.commitImport(owner, WS, A, p1.receipt.importId).job!;
    svc.research.jobAction(owner, WS, A, job.id, 'cancel');
    const r1 = svc.research.getImport(owner, WS, A, p1.receipt.importId);
    expect(r1.status).toBe('REJECTED');
    expect(r1.reason).toMatch(/CANCELLED/);
    const p2 = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.youtube-channels/1', sourceId: 'youtube', content: FX_CHANNELS_CSV });
    expect(p2.receipt.duplicateOf).toBeNull();
    expect(svc.research.commitImport(owner, WS, A, p2.receipt.importId).job).not.toBeNull();
    await drain(svc, clock);
    expect(svc.research.getImport(owner, WS, A, p2.receipt.importId).status).toBe('COMMITTED');
    svc.close();
  });

  it('R2-02 header/file-level errors reject the batch even with VALID_ROWS_ONLY (duplicate views column)', async () => {
    const { svc, clock, owner } = await setup();
    const csv = fxVideosCsv().replace(/^video_id,(.*)$/m, 'video_id,$1,views');
    const bad = previewImport('wr.youtube-videos/1', new TextEncoder().encode(csv.split('\n').map((l, i) => (i === 0 ? l : `${l},1`)).join('\n')), { now: '2026-12-02T12:00:00Z', meta: {} });
    expect(bad.errors.some((e) => e.row === 0 && e.code === 'DUPLICATE_COLUMN')).toBe(true);
    const ch = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.youtube-channels/1', sourceId: 'youtube', content: FX_CHANNELS_CSV });
    svc.research.commitImport(owner, WS, A, ch.receipt.importId);
    await drain(svc, clock);
    const pv = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.youtube-videos/1', sourceId: 'youtube', content: csv.split('\n').map((l, i) => (i === 0 || !l ? l : `${l},1`)).join('\n'), partialPolicy: 'VALID_ROWS_ONLY' });
    const c = svc.research.commitImport(owner, WS, A, pv.receipt.importId);
    expect(c.job).toBeNull();
    expect(c.receipt.status).toBe('REJECTED');
    expect(c.receipt.reason ?? '').toMatch(/FILE_LEVEL_ERRORS/);
    svc.close();
  });

  it('R2-03 a corrected snapshot (same video + observedAt, different values) is reported, never silently dropped', async () => {
    const { svc, clock, owner } = await setup();
    for (const [schemaId, content] of [['wr.youtube-channels/1', FX_CHANNELS_CSV], ['wr.youtube-videos/1', fxVideosCsv()]] as const) {
      const p = svc.research.previewImport(owner, WS, A, { schemaId, sourceId: 'youtube', content, partialPolicy: 'VALID_ROWS_ONLY' });
      svc.research.commitImport(owner, WS, A, p.receipt.importId);
      await drain(svc, clock);
    }
    const fixed = fxVideosCsv().replace(/^(fxvTARGET1,(?:[^,]*,|"[^"]*",){6})(\d+)/m, (_m, a: string, v: string) => `${a}${Number(v) + 1}`);
    expect(fixed).not.toBe(fxVideosCsv());
    const p = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.youtube-videos/1', sourceId: 'youtube', content: fixed, partialPolicy: 'VALID_ROWS_ONLY' });
    svc.research.commitImport(owner, WS, A, p.receipt.importId);
    await drain(svc, clock);
    const r = svc.research.getImport(owner, WS, A, p.receipt.importId);
    expect(r.status).toBe('COMMITTED');
    expect(r.observationsAdded).toBe(0);
    expect(r.reason ?? '').toMatch(/CONFLICTING_SNAPSHOT.*fxvTARGET1/);
    svc.close();
  });

  it('R2-04 an agent cannot silently supersede an owner-reviewed candidate', async () => {
    const { svc, clock, owner } = await setup();
    const p = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY' });
    svc.research.commitImport(owner, WS, A, p.receipt.importId);
    await drain(svc, clock);
    const ev = svc.research.evidence(owner, WS, A).items[0]!.evidenceId;
    svc.research.proposeCandidate(agentPrincipal('ra'), WS, A, { candidateId: 'c1', body: fxCandidate({ evidenceIds: [ev] }) });
    svc.research.reviewCandidate(owner, WS, A, { candidateId: 'c1', revision: 1, status: 'OWNER_LIKED' });
    expect(await code(() => svc.research.proposeCandidate(agentPrincipal('ra'), WS, A, { candidateId: 'c1', body: { ...fxCandidate({ evidenceIds: [ev] }), title: 'Changed by agent' } }))).toBe('CONFLICT');
    // The owner can still revise their own reviewed candidate.
    expect(svc.research.proposeCandidate(owner, WS, A, { candidateId: 'c1', body: { ...fxCandidate({ evidenceIds: [ev] }), title: 'Owner revision' } }).revision).toBe(2);
    // Re-review N-2: the guard covers every revision, not only the latest, and an owner-written revision.
    svc.research.proposeCandidate(agentPrincipal('ra'), WS, A, { candidateId: 'c3', body: fxCandidate({ evidenceIds: [ev] }) });
    svc.research.proposeCandidate(agentPrincipal('ra'), WS, A, { candidateId: 'c3', body: { ...fxCandidate({ evidenceIds: [ev] }), title: 'Agent rev2' } });
    svc.research.reviewCandidate(owner, WS, A, { candidateId: 'c3', revision: 1, status: 'OWNER_LIKED' });
    expect(await code(() => svc.research.proposeCandidate(agentPrincipal('ra'), WS, A, { candidateId: 'c3', body: { ...fxCandidate({ evidenceIds: [ev] }), title: 'Agent rev3' } }))).toBe('CONFLICT');
    expect(await code(() => svc.research.proposeCandidate(agentPrincipal('ra'), WS, A, { candidateId: 'c1', body: { ...fxCandidate({ evidenceIds: [ev] }), title: 'Agent over owner rev2' } }))).toBe('CONFLICT');
    svc.research.proposeCandidate(owner, WS, A, { candidateId: 'c4', body: fxCandidate({ evidenceIds: [ev] }) });
    expect(await code(() => svc.research.proposeCandidate(agentPrincipal('ra'), WS, A, { candidateId: 'c4', body: { ...fxCandidate({ evidenceIds: [ev] }), title: 'Agent over owner-written' } }))).toBe('CONFLICT');
    // An owner review reset to UNREVIEWED releases the candidate again for agents.
    svc.research.reviewCandidate(owner, WS, A, { candidateId: 'c3', revision: 1, status: 'UNREVIEWED' });
    expect(svc.research.proposeCandidate(agentPrincipal('ra'), WS, A, { candidateId: 'c3', body: { ...fxCandidate({ evidenceIds: [ev] }), title: 'Agent rev3' } }).revision).toBe(3);
    // M71: a pillar outside the research profile is refused (evidence valid, language valid).
    expect(await code(() => svc.research.proposeCandidate(owner, WS, A, { candidateId: 'c2', body: { ...fxCandidate({ evidenceIds: [ev] }), pillar: 'not-a-pillar' } }))).toBe('VALIDATION_FAILED');
    svc.close();
  });

  it('R2-05 scoring at an old cutoff uses the revision that existed then (deterministic replay)', async () => {
    const { svc, clock, owner } = await setup();
    const p = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY' });
    svc.research.commitImport(owner, WS, A, p.receipt.importId);
    await drain(svc, clock);
    const ev = svc.research.evidence(owner, WS, A).items[0]!.evidenceId;
    svc.research.proposeCandidate(owner, WS, A, { candidateId: 'c1', body: fxCandidate({ evidenceIds: [ev] }) });
    clock.advance(3_600_000);
    const cutoff = clock.nowIso();
    svc.research.requestRun(owner, WS, A, { kind: 'SCORE', cutoff });
    await drain(svc, clock);
    const first = svc.research.latestRun(owner, WS, A, 'SCORE')!;
    clock.advance(3_600_000);
    svc.research.proposeCandidate(owner, WS, A, { candidateId: 'c1', body: { ...fxCandidate({ evidenceIds: [ev] }), title: 'Revised later' } });
    const exp = svc.research.requestRun(owner, WS, A, { kind: 'EXPORT', cutoff });
    await drain(svc, clock);
    const ex = svc.research.getExport(owner, WS, A, (svc.research.job(owner, WS, A, exp.job.id).job.result as { runId: string }).runId).json;
    expect(ex.candidates.map((c) => `${c.candidate.candidateId}@${c.candidate.revision}`)).toEqual(['c1@1']);
    expect((first.output as { results: unknown[] }).results.length).toBe(1);
    svc.close();
  });

  it('R2-06/R2-07 SSRF: hex NAT64, 6to4, IPv4-compatible, SIIT, Teredo blocked; DNS hook refuses loopback answers', async () => {
    for (const ip of ['64:ff9b::a00:1', '64:ff9b::7f00:1', '64:ff9b:1::1', '2002:7f00:1::', '::7f00:1', '::127.0.0.1', '::ffff:0:a00:1', '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '::ffff:a00:1', '::', '::1', 'fd00::1', 'fe80::1']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    for (const ip of ['2606:4700:4700::1111', '2a00:1450:4001:80b::200e', '8.8.8.8']) expect(isBlockedIp(ip), ip).toBe(false);
    const err = await new Promise<NodeJS.ErrnoException | null>((res) => guardedLookup('localhost', {}, (e) => res(e)));
    expect(err?.code).toBe('EBLOCKEDADDR');
  });

  it('G-07 incomplete evidence is RESEARCH_MORE, not LOW_PRIORITY (spec §6); G-11 Worldwide Trends export importable as WORLD', () => {
    const body = fxCandidate({ demand: 30, evidenceIds: ['ev-1'] }); // hold-free (re-review N-3): the assertion below always runs
    const comps = { ...body.components, competitorEvidence: { score: null, reason: 'unknown', evidenceIds: [], basis: 'UNKNOWN' as const }, hook: { score: null, reason: 'unknown', evidenceIds: [], basis: 'UNKNOWN' as const } };
    const r = scoreCandidate({ candidateId: 'x', revision: 1, body: { ...body, components: comps, requiredDemo: { needed: false, description: '', available: 'UNKNOWN' }, claims: [] } }, DEFAULT_SCORE_CONFIG, () => ({ exists: true, stale: false, conflicted: false }), []);
    expect(r.coverage).toBeLessThan(0.8);
    expect(r.holdReasons).toEqual([]);
    expect(r.observedScore).toBeLessThan(65); // the old rule (coverage < 0.8 AND observed >= 65) would give LOW_PRIORITY
    expect(r.priority).toBe('RESEARCH_MORE');
    const csv = 'Category: All categories\n\nWeek,local ai: (Worldwide)\n2026-11-01,40\n2026-11-08,<1\n';
    const pv = previewImport('wr.trends-csv/1', new TextEncoder().encode(csv), { now: '2026-12-02T12:00:00Z', meta: { geo: 'WORLD', property: 'youtube', retrievedAt: '2026-12-01T00:00:00Z' } });
    expect(pv.errors).toEqual([]);
  });
});
