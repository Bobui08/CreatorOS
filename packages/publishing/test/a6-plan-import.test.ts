// WR-01.A6 §5: trusted plan-authorization import into the protected publisher DB. The studio export is untrusted input;
// only the owner-typed phrase + the trusted publisher key create authority there. Fixture DBs only, no network.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { digest } from '@wr/contracts';
import { authorizationProblems, FakeClock, OwnerAuthority, revokeAuthorization } from '@wr/core';
import { fixturePlan } from '@wr/planner';
import { migrate, openDb, scope, type Db } from '@wr/storage';
import { FX_EVIDENCE_CSV, FX_PROFILE_A, fxCandidate, tmpDir } from '@wr/testing';
import { anchorPublisherScope, buildPlanImportSubmission, preparePlanImport, readInboxJsonFile, sealPlanImport, type PlanImportPrep } from '../src/index.ts';
import { newService, seedTwoChannels, WS } from '../../../tests/integration/helpers.ts';

const CH = 'work-rewired';
const s = scope(WS, CH);

describe('A6 trusted plan-authorization import (publisher DB)', () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => { while (cleanups.length) cleanups.pop()!(); });

  function world(platforms: Array<'youtube' | 'facebook'> = ['youtube']) {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const body = fixturePlan({ timezone: 'America/New_York', start: '2026-12-10', days: 3, platforms, pillar: 'ai-tools', topicPrefix: 'Import' });
    const p = svc.proposePlan(owner, WS, CH, 'plan-yt', body);
    const studioAuth = svc.approvePlan(owner, WS, CH, 'plan-yt', p.version);
    const sub = buildPlanImportSubmission(svc.db, s, studioAuth.id);
    const pub: Db = openDb(path.join(tmpDir('wr-pub-'), 'publisher.db'));
    migrate(pub);
    const clock = new FakeClock('2026-12-07T12:00:00.000Z');
    anchorPublisherScope(pub, clock.nowIso(), s);
    const trusted = OwnerAuthority.fromTrustedKey(randomBytes(32), 'pk-0123456789abcdef');
    const pubOwner = trusted.mintOwner('owner-console');
    cleanups.push(() => { pub.close(); svc.close(); });
    return { svc, owner, sub, studioAuth, pub, clock, trusted, pubOwner };
  }
  const ready = (p: PlanImportPrep) => { if (p.state !== 'READY') throw new Error('not READY'); return p; };

  it('re-derives the subject, needs the exact typed phrase, seals with the publisher key; the dispatch plan gate passes', () => {
    const w = world();
    const prep = ready(preparePlanImport(w.pub, s, w.sub, { planDigest: w.sub.plan.digest }, w.clock.nowMs(), 'abcd1234'));
    expect(prep.phrase).toBe(`IMPORT-PLAN plan-yt v1 ${w.sub.plan.digest.slice(0, 12)} abcd1234`);
    expect(prep.subject).toMatchObject({ platforms: ['youtube'], youtubeAccountId: 'wr-yt', privateUnscheduledOnly: true, authorizesUpload: false, slots: 3 });
    expect(() => sealPlanImport(w.pub, w.clock, w.trusted, w.pubOwner, s, prep, 'IMPORT-PLAN wrong')).toThrow(/OWNER_CONFIRMATION_MISMATCH/);
    expect(w.pub.get<{ n: number }>('SELECT COUNT(*) AS n FROM authorizations')!.n).toBe(0);
    const auth = sealPlanImport(w.pub, w.clock, w.trusted, w.pubOwner, s, prep, prep.phrase);
    expect(auth.id).toMatch(/^auth-imp-/);
    expect(auth.id).not.toBe(w.studioAuth.id);
    expect(auth.scopeDigest).toBe(w.sub.authorization.scopeDigest);
    expect(Date.parse(auth.expiresAt)).toBeLessThanOrEqual(w.clock.nowMs() + 7 * 86_400_000);
    expect(authorizationProblems(w.pub, w.trusted, w.clock, s, auth)).toEqual([]);
    // the studio key cannot verify it, the publisher key can: authority comes from the publisher only
    expect(authorizationProblems(w.pub, OwnerAuthority.fromTrustedKey(randomBytes(32), 'pk-fedcba9876543210'), w.clock, s, auth)).toContain('SEAL_INVALID');
    const r = w.pub.get<{ body_json: string }>("SELECT body_json FROM receipts WHERE kind = 'PLAN_IMPORT'")!;
    expect(JSON.parse(r.body_json)).toMatchObject({ authorizationId: auth.id, keyId: 'pk-0123456789abcdef', subject: { planDigest: w.sub.plan.digest } });
  });

  it('idempotent re-import; a revoked import is never replayed; a different digest for the same version conflicts', () => {
    const w = world();
    const prep = ready(preparePlanImport(w.pub, s, w.sub, { planDigest: w.sub.plan.digest }, w.clock.nowMs()));
    const auth = sealPlanImport(w.pub, w.clock, w.trusted, w.pubOwner, s, prep, prep.phrase);
    const again = preparePlanImport(w.pub, s, w.sub, { planDigest: w.sub.plan.digest }, w.clock.nowMs());
    expect(again).toMatchObject({ state: 'ALREADY_IMPORTED', authorization: { id: auth.id } });
    revokeAuthorization(w.pub, w.clock, w.pubOwner, s, auth.id);
    expect(() => preparePlanImport(w.pub, s, w.sub, { planDigest: w.sub.plan.digest }, w.clock.nowMs())).toThrow(/REPLAY_OF_REVOKED_AUTHORIZATION/);
    const body2 = { ...(w.sub.plan.body as object), title: 'Changed after import' };
    const forged = { ...w.sub, plan: { ...w.sub.plan, body: body2, digest: digest(body2) } };
    expect(() => preparePlanImport(w.pub, s, forged, { planDigest: digest(body2) }, w.clock.nowMs())).toThrow(/PLAN_VERSION_CONFLICT/);
  });

  it('refuses agent-minted authority and every tampered or out-of-scope field', () => {
    const w = world();
    const go = (x: unknown, planDigest = w.sub.plan.digest) => () => preparePlanImport(w.pub, s, x, { planDigest }, w.clock.nowMs());
    // a seal / key id / extra field in the submission is refused outright (strict)
    expect(go({ ...w.sub, authorization: { ...w.sub.authorization, seal: 'f'.repeat(64) } })).toThrow(/SUBMISSION_INVALID/);
    expect(go({ ...w.sub, keyId: 'pk-0123456789abcdef' })).toThrow(/SUBMISSION_INVALID/);
    // the owner-typed digest selects the plan
    expect(go(w.sub, 'a'.repeat(64))).toThrow(/NOT_THE_OWNER_TYPED_PLAN/);
    // body edited without updating the digest
    expect(go({ ...w.sub, plan: { ...w.sub.plan, body: { ...(w.sub.plan.body as object), title: 'Edited' } } })).toThrow(/PLAN_DIGEST_MISMATCH/);
    // scope edited (digest no longer matches) or for another channel / another plan
    const sc = w.sub.authorization.scope;
    expect(go({ ...w.sub, authorization: { ...w.sub.authorization, scope: { ...sc, pillars: ['other'] } } })).toThrow(/SCOPE_DIGEST_MISMATCH/);
    const other = { ...sc, channelId: 'bep-nha-fixture' };
    expect(go({ ...w.sub, authorization: { ...w.sub.authorization, scope: other, scopeDigest: digest(other) } })).toThrow(/SCOPE_WRONG_CHANNEL/);
    expect(go({ ...w.sub, channelId: 'bep-nha-fixture' })).toThrow(/WRONG_SCOPE/);
    const v2 = { ...sc, planVersion: 2 };
    expect(go({ ...w.sub, authorization: { ...w.sub.authorization, scope: v2, scopeDigest: digest(v2) } })).toThrow(/SCOPE_NOT_FOR_THIS_PLAN/);
    // expiry and scope-not-initialized
    expect(go({ ...w.sub, authorization: { ...w.sub.authorization, expiresAt: '2026-12-01T00:00:00.000Z' } })).toThrow(/STUDIO_AUTHORIZATION_EXPIRED/);
    expect(() => preparePlanImport(w.pub, scope(WS, 'bep-nha-fixture'), { ...w.sub, channelId: 'bep-nha-fixture' }, { planDigest: w.sub.plan.digest }, w.clock.nowMs())).toThrow(/SCOPE_NOT_INITIALIZED/);
    // a snapshot the plan does not pin
    expect(go({ ...w.sub, snapshot: { id: 'snap-x', exportRunId: 'run-x', exportDigest: 'a'.repeat(64), contentSha256: 'b'.repeat(64), contentBase64: 'e30=', asOf: '2026-12-01T00:00:00Z', exportBuiltAt: '2026-12-01T00:00:00Z', cutoffSemantics: 'x', profileRevision: 1, profileDigest: 'c'.repeat(64), dataClass: 'FIXTURE' } })).toThrow(/SNAPSHOT_NOT_PINNED_BY_PLAN/);
    expect(w.pub.get<{ n: number }>('SELECT COUNT(*) AS n FROM plans')!.n).toBe(0);
  });

  it('a plan with a non-YouTube platform is refused (the live path is YouTube private only)', () => {
    const w = world(['youtube', 'facebook']);
    expect(() => preparePlanImport(w.pub, s, w.sub, { planDigest: w.sub.plan.digest }, w.clock.nowMs())).toThrow(/NOT_YOUTUBE_ONLY.*SLOT_NOT_YOUTUBE_ONLY|SLOT_NOT_YOUTUBE_ONLY.*NOT_YOUTUBE_ONLY|NOT_YOUTUBE_ONLY/);
  });

  it('a change between subject and seal refuses (re-checked in the transaction); an untrusted authority cannot seal', () => {
    const w = world();
    const prep = ready(preparePlanImport(w.pub, s, w.sub, { planDigest: w.sub.plan.digest }, w.clock.nowMs()));
    const untrusted = OwnerAuthority.loadOrCreate(tmpDir('wr-untrusted-'));
    expect(() => sealPlanImport(w.pub, w.clock, untrusted, untrusted.mintOwner('x'), s, prep, prep.phrase)).toThrow(/trusted publisher key/);
    w.clock.advance(6 * 86_400_000); // window over (plan ends 2026-12-12 New York time)
    expect(() => sealPlanImport(w.pub, w.clock, w.trusted, w.pubOwner, s, prep, prep.phrase)).toThrow(/STUDIO_AUTHORIZATION_EXPIRED|PLAN_WINDOW_OVER|changed since the subject was shown/);
    expect(w.pub.get<{ n: number }>('SELECT COUNT(*) AS n FROM authorizations')!.n).toBe(0);
  });

  it('studio export: owner only, carries no seal, round-trips through the service', () => {
    const w = world();
    const viaSvc = w.svc.exportPlanAuthorization(w.owner, WS, CH, w.studioAuth.id);
    expect(viaSvc).toEqual(w.sub);
    expect(JSON.stringify(viaSvc)).not.toMatch(/"seal"|keyId/);
    expect(() => w.svc.exportPlanAuthorization({ kind: 'mcp', id: 'agent' } as never, WS, CH, w.studioAuth.id)).toThrow();
  });
});

describe('A6 plan import: independent-review findings stay fixed', () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => { while (cleanups.length) cleanups.pop()!(); });
  function world2() {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const body = fixturePlan({ timezone: 'America/New_York', start: '2026-12-10', days: 3, platforms: ['youtube'], pillar: 'ai-tools', topicPrefix: 'Review' });
    const p = svc.proposePlan(owner, WS, CH, 'plan-rv', body);
    const studioAuth = svc.approvePlan(owner, WS, CH, 'plan-rv', p.version);
    const sub = buildPlanImportSubmission(svc.db, s, studioAuth.id);
    const pub: Db = openDb(path.join(tmpDir('wr-pub-'), 'publisher.db'));
    migrate(pub);
    const clock = new FakeClock('2026-12-07T12:00:00.000Z');
    anchorPublisherScope(pub, clock.nowIso(), s);
    const trusted = OwnerAuthority.fromTrustedKey(randomBytes(32), 'pk-0123456789abcdef');
    const pubOwner = trusted.mintOwner('owner-console');
    cleanups.push(() => { pub.close(); svc.close(); });
    const withScope = (over: Record<string, unknown>, plan: Record<string, unknown> = {}) => {
      const sc = { ...sub.authorization.scope, ...over };
      return { ...sub, plan: { ...sub.plan, ...plan }, authorization: { ...sub.authorization, scope: sc, scopeDigest: digest(sc) } };
    };
    const importIt = (x: typeof sub) => {
      const prep = preparePlanImport(pub, s, x, { planDigest: x.plan.digest }, clock.nowMs());
      if (prep.state !== 'READY') throw new Error('not READY');
      return sealPlanImport(pub, clock, trusted, pubOwner, s, prep, prep.phrase);
    };
    return { sub, pub, clock, pubOwner, withScope, importIt };
  }

  it('finding 1: a revoked body never comes back under another planId or version', () => {
    const w = world2();
    const a = w.importIt(w.sub);
    revokeAuthorization(w.pub, w.clock, w.pubOwner, s, a.id);
    const renamed = w.withScope({ planId: 'plan-other' }, { planId: 'plan-other' });
    expect(() => preparePlanImport(w.pub, s, renamed, { planDigest: w.sub.plan.digest }, w.clock.nowMs())).toThrow(/REPLAY_OF_REVOKED_AUTHORIZATION/);
    const bumped = w.withScope({ planVersion: 2 }, { version: 2 });
    expect(() => preparePlanImport(w.pub, s, bumped, { planDigest: w.sub.plan.digest }, w.clock.nowMs())).toThrow(/REPLAY_OF_REVOKED_AUTHORIZATION/);
  });

  it('finding 2: window, maxPerDay and slot sets are re-derived from the body (a self-consistent forged scope is refused); the subject lists the slots', () => {
    const w = world2();
    const go = (x: unknown) => () => preparePlanImport(w.pub, s, x, { planDigest: w.sub.plan.digest }, w.clock.nowMs());
    expect(go(w.withScope({ windowEndUtc: '2026-12-20T05:00:00.000Z' }))).toThrow(/SCOPE_WINDOW_NOT_FROM_PLAN/);
    expect(go(w.withScope({ maxPerDay: 3 }))).toThrow(/SCOPE_MAX_PER_DAY_NOT_FROM_PLAN/);
    expect(go(w.withScope({ pillars: ['ai-tools', 'other'] }))).toThrow(/SCOPE_PILLARS_NOT_FROM_PLAN/);
    const prep = preparePlanImport(w.pub, s, w.sub, { planDigest: w.sub.plan.digest }, w.clock.nowMs());
    expect(prep.state === 'READY' && prep.subject.slotList.map((x) => x.localDate)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12']);
  });

  it('finding 3: the snapshot descriptive fields of an A3 plan are bound to the pin', async () => {
    const clock = new FakeClock('2026-12-02T12:00:00.000Z');
    const { svc } = newService({ clock });
    const pub: Db = openDb(path.join(tmpDir('wr-pub-'), 'publisher.db'));
    cleanups.push(() => { pub.close(); svc.close(); });
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    svc.research.setProfile(owner, WS, CH, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
    const im = svc.research.previewImport(owner, WS, CH, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY' });
    svc.research.commitImport(owner, WS, CH, im.receipt.importId);
    const drain = async () => {
      for (let i = 0, idle = 0; i < 60 && idle < 3; i++) {
        const c = svc.research.claim('pl', 60_000);
        if (!c) { idle++; clock.advance(70_000); continue; }
        idle = 0;
        await svc.research.execute(c, 'pl');
      }
    };
    await drain();
    const ev = svc.research.evidence(owner, WS, CH).items.filter((e) => e.freshness.status === 'FRESH' && e.kind === 'pain-point').map((e) => e.evidenceId);
    for (const [k, t] of ['Run a local model on an old laptop', 'Automate invoices with free tools', 'Five free AI tools compared'].entries())
      svc.research.proposeCandidate(owner, WS, CH, { candidateId: `c${k + 1}`, body: { ...fxCandidate({ evidenceIds: ev.slice(0, 2) }), format: 'short', title: `FIXTURE: ${t}` } });
    const run = svc.research.requestRun(owner, WS, CH, { kind: 'EXPORT' });
    await drain();
    const runId = (svc.research.job(owner, WS, CH, run.job.id).job.result as { runId: string }).runId;
    const snap = svc.planner.createSnapshot(owner, WS, CH, runId);
    const cap = { ownerMinutesPerWeek: 600, minutesPerItem: { short: { value: 90, basis: 'ESTIMATED' as const }, long: { value: 300, basis: 'ESTIMATED' as const } }, maxPostsPerWeek: 3, maxPerDay: 1, maxConcurrentRender: 1, renderMinutesPerDay: 120, safetyMargin: 0.2, bufferDays: 3, demoAvailable: {}, rightsCleared: true };
    const plan = await svc.planner.proposeMonthlyPlan(owner, WS, CH, { planId: 'a3-pin', snapshotId: snap.snapshotId, startDate: '2026-12-07', days: 14, publishTime: '18:00', platforms: ['youtube'], formats: ['short'], capacity: cap });
    expect(plan.plan.body.a3!.readiness).toBe('READY');
    const studioAuth = svc.approvePlan(owner, WS, CH, 'a3-pin', plan.plan.version);
    const sub = buildPlanImportSubmission(svc.db, s, studioAuth.id);
    migrate(pub);
    anchorPublisherScope(pub, clock.nowIso(), s);
    const go = (x: unknown) => () => preparePlanImport(pub, s, x, { planDigest: sub.plan.digest }, clock.nowMs());
    expect(preparePlanImport(pub, s, sub, { planDigest: sub.plan.digest }, clock.nowMs()).state).toBe('READY'); // the untouched export is fine
    const sn = sub.snapshot!;
    expect(go({ ...sub, snapshot: { ...sn, asOf: '2020-01-01T00:00:00.000Z' } })).toThrow(/SNAPSHOT_METADATA_NOT_PINNED/);
    expect(go({ ...sub, snapshot: { ...sn, cutoffSemantics: 'forged' } })).toThrow(/SNAPSHOT_METADATA_NOT_PINNED/);
    expect(go({ ...sub, snapshot: { ...sn, dataClass: sn.dataClass === 'FIXTURE' ? 'REAL' : 'FIXTURE' } })).toThrow(/SNAPSHOT_CLASS_OR_PROFILE_NOT_PINNED/);
    expect(go({ ...sub, snapshot: { ...sn, profileRevision: sn.profileRevision + 7 } })).toThrow(/SNAPSHOT_CLASS_OR_PROFILE_NOT_PINNED/);
  });

  it('finding 7: importing an older version never supersedes a newer one', () => {
    const w = world2();
    w.importIt(w.withScope({ planVersion: 2 }, { version: 2 }));
    expect(() => preparePlanImport(w.pub, s, w.sub, { planDigest: w.sub.plan.digest }, w.clock.nowMs())).toThrow(/NEWER_PLAN_VERSION_EXISTS/);
  });

  it('finding 4: the inbox file reader refuses hard links, bad JSON and deep documents without echoing content', () => {
    const dir = tmpDir('wr-inbox-');
    fs.writeFileSync(path.join(dir, 'ok.json'), '{"a":1}');
    expect(readInboxJsonFile(dir, 'ok.json', 1000)).toEqual({ ok: true, value: { a: 1 } });
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'TOP-SECRET-CONTENT');
    fs.linkSync(path.join(dir, 'secret.txt'), path.join(dir, 'linked.json'));
    expect(readInboxJsonFile(dir, 'linked.json', 1000)).toEqual({ ok: false, reason: 'LINK_REFUSED' });
    fs.writeFileSync(path.join(dir, 'bad.json'), 'TOP-SECRET-CONTENT');
    expect(readInboxJsonFile(dir, 'bad.json', 1000)).toEqual({ ok: false, reason: 'JSON_INVALID' });
    fs.writeFileSync(path.join(dir, 'deep.json'), '['.repeat(50) + ']'.repeat(50));
    expect(readInboxJsonFile(dir, 'deep.json', 1000)).toEqual({ ok: false, reason: 'TOO_DEEP' });
    expect(readInboxJsonFile(dir, 'big.json', 1000).ok).toBe(false);
    fs.writeFileSync(path.join(dir, 'big.json'), JSON.stringify({ x: 'y'.repeat(2000) }));
    expect(readInboxJsonFile(dir, 'big.json', 1000)).toEqual({ ok: false, reason: 'TOO_LARGE' });
    expect(readInboxJsonFile(dir, '..\\x.json', 1000)).toEqual({ ok: false, reason: 'NAME_INVALID' });
  });
});
