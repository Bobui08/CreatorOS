// WR-01.A6 §5: trusted plan-authorization import into the protected publisher DB. The studio export is untrusted input;
// only the owner-typed phrase + the trusted publisher key create authority there. Fixture DBs only, no network.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { digest } from '@wr/contracts';
import { authorizationProblems, FakeClock, OwnerAuthority, revokeAuthorization } from '@wr/core';
import { fixturePlan } from '@wr/planner';
import { migrate, openDb, scope, type Db } from '@wr/storage';
import { tmpDir } from '@wr/testing';
import { anchorPublisherScope, buildPlanImportSubmission, preparePlanImport, sealPlanImport, type PlanImportPrep } from '../src/index.ts';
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
