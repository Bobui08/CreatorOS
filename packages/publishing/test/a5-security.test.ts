import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect, afterEach } from 'vitest';
import { AppError } from '@wr/contracts';
import { agentPrincipal, mcpPrincipal, OwnerAuthority, workerPrincipal, type Principal } from '@wr/core';
import { tmpDir, rmDir } from '@wr/testing';
import type { PublishTransport } from '@wr/contracts';
import { a5DispatchProblems, approveRelease, FixtureTransport, isA5Intent, reconcileA5, consumeReleaseApproval, dispatchA5, getIntent, getReleaseApproval, liveGateProblems, LiveTransportDisabled, LIVE_PUBLISHING_ENABLED, listReleaseApprovals, projectA5, PublisherSpool, recordHumanPlayback, releaseApprovalProblems, revokeReleaseApproval } from '../src/index.ts';
import { a5Harness, fixtureManifest, CH, SECRET, YT_CHANNEL, type A5H } from './a5-harness.ts';

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});
function h(): A5H {
  const x = a5Harness();
  cleanups.push(() => {
    for (const f of fs.readdirSync(x.spool.root)) fs.chmodSync(path.join(x.spool.root, f), 0o666);
    x.cleanup();
  });
  return x;
}
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.code : `non-AppError: ${(e as Error).message}`;
  }
  return 'NO_THROW';
};

describe('A5-T04 only the owner can approve (API/CLI/MCP principals cannot mint approval)', () => {
  it('agent, MCP, worker and a forged {kind:owner} object are refused; nothing is stored', () => {
    const x = h();
    const forged = { kind: 'owner', id: 'owner' } as Principal;
    for (const p of [agentPrincipal(), mcpPrincipal(), workerPrincipal('w1'), forged]) {
      expect(code(() => approveRelease(x.db, x.clock, x.authority, p, x.s, x.scopeFor()))).toBe('FORBIDDEN');
      expect(code(() => recordHumanPlayback(x.db, x.clock, x.authority, p, x.s, x.master.sha256, 'x'))).toBe('FORBIDDEN');
    }
    expect(listReleaseApprovals(x.db, x.s)).toHaveLength(0);
  });
  it('a row inserted straight into SQLite (no owner key) fails the seal check', () => {
    const x = h();
    const a = x.approve();
    const other = OwnerAuthority.forTest('attacker');
    const forged = { ...a, id: 'ra-forged', seal: other.seal({ any: 1 }) };
    expect(releaseApprovalProblems(x.db, x.authority, x.clock, x.s, forged, x.intentId)).toContain('RELEASE_APPROVAL_SEAL_INVALID');
    const widened = { ...a, scope: { ...a.scope, destinationExternalId: 'UCattacker' } };
    expect(releaseApprovalProblems(x.db, x.authority, x.clock, x.s, widened, x.intentId)).toContain('RELEASE_APPROVAL_SCOPE_DIGEST_MISMATCH');
  });
  it('LIVE approvals are refused in A5; approval without human playback of THIS master is refused', () => {
    const x = h();
    expect(code(() => x.approve(undefined, { mode: 'LIVE' }))).toBe('LIVE_DISABLED');
    expect(code(() => x.approve(undefined, { masterSha256: 'e'.repeat(64) }))).toBe('APPROVAL_REQUIRED');
  });
});

describe('A5-T05 replay, expiry, revoke and edits invalidate the approval', () => {
  it('passes the full gate when everything matches', () => {
    const x = h();
    const a = x.approve();
    expect(a5DispatchProblems(x.deps(), x.s, x.input(a))).toEqual([]);
  });
  it('expiry and revocation block dispatch', () => {
    const x = h();
    const a = x.approve();
    revokeReleaseApproval(x.db, x.clock, x.owner, x.s, a.id, 'owner changed mind');
    expect(a5DispatchProblems(x.deps(), x.s, x.input(a))).toContain('RELEASE_APPROVAL_REVOKED');
    const b = x.approve();
    x.clock.advance(49 * 3600_000);
    expect(a5DispatchProblems(x.deps(), x.s, x.input(b))).toEqual(expect.arrayContaining(['RELEASE_APPROVAL_EXPIRED', 'MISSED_SLOT_REVALIDATE']));
    expect(code(() => revokeReleaseApproval(x.db, x.clock, agentPrincipal(), x.s, b.id, 'x'))).toBe('FORBIDDEN');
  });
  it('an approval bound to one intent cannot be replayed onto another', () => {
    const x = h();
    const a = x.approve();
    consumeReleaseApproval(x.db, x.clock, x.s, a, x.intentId);
    expect(releaseApprovalProblems(x.db, x.authority, x.clock, x.s, a, 'pi-other')).toContain('RELEASE_APPROVAL_ALREADY_USED');
    expect(code(() => consumeReleaseApproval(x.db, x.clock, x.s, a, 'pi-other'))).toBe('CONFLICT');
    expect(releaseApprovalProblems(x.db, x.authority, x.clock, x.s, a, x.intentId)).toEqual([]);
  });
  it('metadata edit, schedule edit, master change, rights revoke and wrong channel all block', () => {
    const x = h();
    const a = x.approve();
    const edited = fixtureManifest(x.master, { title: 'Edited title after approval' });
    expect(a5DispatchProblems(x.deps(), x.s, x.input(a, edited))).toEqual(expect.arrayContaining(['MANIFEST_CHANGED_SINCE_APPROVAL', 'METADATA_CHANGED_SINCE_APPROVAL']));
    const moved = fixtureManifest(x.master, { sched: '2026-12-09T23:00:00Z' });
    expect(a5DispatchProblems(x.deps(), x.s, x.input(a, moved))).toContain('SCHEDULE_CHANGED_SINCE_APPROVAL');
    const otherMaster = fixtureManifest({ sha256: 'f'.repeat(64), bytes: x.master.bytes });
    expect(a5DispatchProblems(x.deps(), x.s, x.input(a, otherMaster))).toContain('MASTER_CHANGED_SINCE_APPROVAL');
    expect(a5DispatchProblems(x.deps(), x.s, { ...x.input(a), rights: { digest: 'd'.repeat(64), status: 'REVOKED' } })).toContain('RIGHTS_REVOKED');
    expect(a5DispatchProblems(x.deps(), x.s, { ...x.input(a), rights: { digest: 'e'.repeat(64), status: 'CLEARED' } })).toEqual(['RIGHTS_CHANGED_SINCE_APPROVAL']);
    const wrongCh = fixtureManifest(x.master, { ch: 'bep-nha-fixture' });
    expect(a5DispatchProblems(x.deps(), x.s, x.input(a, wrongCh))).toContain('MANIFEST_WRONG_CHANNEL');
  });
  it('kill switch blocks new dispatch before any adapter call', () => {
    const x = h();
    const a = x.approve();
    x.svc.emergencyStop(x.svc.ownerPrincipal(), true);
    expect(a5DispatchProblems(x.deps(), x.s, x.input(a))).toContain('EMERGENCY_STOP');
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(out.kind).toBe('GATE_BLOCKED');
    expect(x.adapter.calls).toEqual([]);
  });
});

describe('A5-T06 immutable spool: hash, traversal and junction defence', () => {
  it('rejects wrong bytes, wrong size, outside-root and symlink/junction sources; re-verifies the copy', () => {
    const root = tmpDir('wr-a5-spool-');
    const media = tmpDir('wr-a5-src-');
    const outside = tmpDir('wr-a5-out-');
    cleanups.push(() => {
      for (const f of fs.readdirSync(root)) fs.chmodSync(path.join(root, f), 0o666);
      rmDir(root);
      rmDir(media);
      rmDir(outside);
    });
    const sp = new PublisherSpool(root);
    const f = path.join(media, 'm.mp4');
    fs.writeFileSync(f, 'master-bytes');
    const sha = createHash('sha256').update('master-bytes').digest('hex');
    expect(code(() => sp.ingest(f, { sha256: 'a'.repeat(64), bytes: 12 }, [media]))).toBe('VALIDATION_FAILED');
    expect(code(() => sp.ingest(f, { sha256: sha, bytes: 13 }, [media]))).toBe('VALIDATION_FAILED');
    const o = path.join(outside, 'm.mp4');
    fs.writeFileSync(o, 'master-bytes');
    expect(code(() => sp.ingest(o, { sha256: sha, bytes: 12 }, [media]))).toBe('PATH_ESCAPE');
    expect(code(() => sp.ingest(path.join(media, '..', path.basename(outside), 'm.mp4'), { sha256: sha, bytes: 12 }, [media]))).toBe('PATH_ESCAPE');
    const link = path.join(media, 'jx');
    fs.symlinkSync(outside, link, 'junction');
    expect(code(() => sp.ingest(path.join(link, 'm.mp4'), { sha256: sha, bytes: 12 }, [media]))).toBe('PATH_ESCAPE');
    fs.mkdirSync(path.join(media, 'real'));
    fs.writeFileSync(path.join(media, 'real', 'm.mp4'), 'master-bytes');
    fs.symlinkSync(path.join(media, 'real'), path.join(media, 'inner-jx'), 'junction');
    expect(code(() => sp.ingest(path.join(media, 'inner-jx', 'm.mp4'), { sha256: sha, bytes: 12 }, [media]))).toBe('PATH_ESCAPE');
    const ref = sp.ingest(f, { sha256: sha, bytes: 12 }, [media]);
    expect(path.dirname(ref.path)).toBe(sp.root);
    fs.writeFileSync(f, 'master-BYTES'); // the source changing later does not matter: the spool copy is used
    expect(sp.verify(ref).sha256).toBe(sha);
    fs.chmodSync(ref.path, 0o666);
    fs.writeFileSync(ref.path, 'tampered!!!!');
    expect(code(() => sp.verify(ref))).toBe('VALIDATION_FAILED');
    expect(code(() => sp.verify({ ...ref, path: o }))).toBe('PATH_ESCAPE');
  });
  it('dispatch refuses when the spool copy was tampered after approval (no adapter call)', () => {
    const x = h();
    const a = x.approve();
    const p = path.join(x.spool.root, `${x.master.sha256}.mp4`);
    fs.chmodSync(p, 0o666);
    fs.appendFileSync(p, 'x');
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(out.kind).toBe('GATE_BLOCKED');
    expect(JSON.stringify(out)).toContain('SPOOL_INVALID');
    expect(x.adapter.calls.filter((c) => c.startsWith('initiate'))).toEqual([]);
  });
});

describe('A5-T08/T09/T10 credentials, account binding and channel isolation', () => {
  it('credential ref must be bound to this ws/channel/platform/account and connected', () => {
    const x = h();
    const a = x.approve();
    const i = x.input(a);
    expect(a5DispatchProblems(x.deps(), x.s, { ...i, account: { ...i.account, credentialRef: 'wr/ws-main/bep-nha-fixture/youtube/b-yt' } })).toContain('CREDENTIAL_REF_NOT_BOUND');
    x.keychain.delete(i.account.credentialRef);
    expect(a5DispatchProblems(x.deps(), x.s, i)).toContain('ACCOUNT_NOT_CONNECTED');
  });
  it('wrong external id (approved channel vs account) and wrong identity readback block before any write', () => {
    const x = h();
    const a = x.approve();
    const i = x.input(a);
    expect(a5DispatchProblems(x.deps(), x.s, { ...i, account: { ...i.account, externalId: 'UCother' } })).toContain('WRONG_DESTINATION_EXTERNAL_ID');
    x.adapter.identityId = 'UCsomeoneElse';
    const out = dispatchA5(x.deps(), x.s, i, x.job);
    expect(out).toEqual({ kind: 'GATE_BLOCKED', reasons: ['WRONG_ACCOUNT_IDENTITY'] });
    expect(x.adapter.calls.some((c) => c.startsWith('initiate'))).toBe(false);
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('LOCAL_QUEUED');
    expect(listReleaseApprovals(x.db, x.s)[0]!.usedBy).toBeNull(); // not consumed by a refused dispatch
  });
  it('the fake secret never appears in the DB, receipts, audit or outcomes', () => {
    const x = h();
    const a = x.approve();
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(out.kind).toBe('VERIFIED');
    const dump = JSON.stringify(x.db.all('SELECT * FROM receipts')) + JSON.stringify(x.db.all('SELECT * FROM publish_intents')) + JSON.stringify(x.db.all('SELECT * FROM audit_events')) + JSON.stringify(out) + JSON.stringify(x.keychain);
    expect(dump).not.toContain(SECRET);
    expect(dump).not.toContain('FIXTURE-SECRET');
  });
});

describe('A5 live gate (deny by default)', () => {
  it('live transport and the live flag can never pass', () => {
    const x = h();
    const a = x.approve();
    expect(LIVE_PUBLISHING_ENABLED).toBe(false);
    const live = new LiveTransportDisabled();
    expect(liveGateProblems(live, a)).toContain('LIVE_TRANSPORT_DISABLED');
    expect(liveGateProblems(x.deps().transport, a)).toEqual([]);
    expect(liveGateProblems(x.deps().transport, { ...a, scope: { ...a.scope, mode: 'LIVE' } })).toEqual(['LIVE_APPROVAL_NOT_ALLOWED_IN_A5']);
    // review P2-1: a transport that merely CLAIMS kind 'fixture' is not a fixture transport
    const impostor: PublishTransport = { kind: 'fixture', send: () => ({ kind: 'NOT_SENT', reason: 'x' }) };
    expect(liveGateProblems(impostor, a)).toEqual(['LIVE_TRANSPORT_DISABLED']);
    expect(dispatchA5({ ...x.deps(), transport: impostor }, x.s, x.input(a), x.job)).toMatchObject({ kind: 'GATE_BLOCKED', reasons: ['LIVE_TRANSPORT_DISABLED'] });
    expect(code(() => live.send({ method: 'GET', op: 'x', url: 'https://example.invalid' }, { credentialRef: 'r' }))).toBe('LIVE_DISABLED');
    const out = dispatchA5({ ...x.deps(), transport: live }, x.s, x.input(a), x.job);
    expect(out.kind).toBe('GATE_BLOCKED');
    expect(x.adapter.calls).toEqual([]);
  });
});

describe('A5 dispatch through the A1 state machine (stub adapter)', () => {
  it('verified schedule readback -> SCHEDULED_CONFIRMED (FIXTURE evidence); second dispatch never re-uploads', () => {
    const x = h();
    const a = x.approve();
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(out).toMatchObject({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED' });
    const i = getIntent(x.db, x.s, x.intentId);
    expect(projectA5(i, { metadataValid: true, approved: true, gateOk: true, cancelRequested: false, fixture: true })).toEqual({ state: 'SCHEDULED_CONFIRMED', evidence: 'FIXTURE', from: 'REMOTE_SCHEDULED' });
    const again = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(again.kind).toBe('ALREADY_VERIFIED');
    expect(x.adapter.calls.filter((c) => c.startsWith('initiate'))).toHaveLength(1);
  });
  it('privacy mismatch on readback is held, never adopted as success', () => {
    const x = h();
    const a = x.approve();
    x.adapter.readback = { kind: 'REMOTE', remoteId: 'yt-remote-1', status: 'PUBLISHED', scheduledForUtc: '2026-12-08T23:00:00Z', privacy: 'public', marker: null }; // public BEFORE the approved time
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(out).toMatchObject({ kind: 'RECONCILE_REQUIRED', reason: 'READBACK_MISMATCH' });
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('RECONCILE_REQUIRED');
  });
  it('ambiguous with early remote id -> UNKNOWN_REMOTE_STATE keeps the id; quota refusal -> BLOCKED (no retry)', () => {
    const x = h();
    const a = x.approve();
    x.adapter.next = { kind: 'AMBIGUOUS', reason: 'timeout after send', remoteId: 'fb-video-77' };
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(out).toMatchObject({ kind: 'RECONCILE_REQUIRED', reason: 'AMBIGUOUS_TIMEOUT_AFTER_SEND' });
    const i = getIntent(x.db, x.s, x.intentId);
    expect(i.remoteId).toBe('fb-video-77');
    expect(projectA5(i, { metadataValid: true, approved: true, gateOk: true, cancelRequested: false, fixture: true }).state).toBe('UNKNOWN_REMOTE_STATE');
    expect(getReleaseApproval(x.db, x.s, a.id).id).toBe(a.id);
  });
  it('a definite quota refusal blocks the destination and is not retried automatically', () => {
    const x = h();
    const a = x.approve();
    x.adapter.next = { kind: 'BLOCKED', reason: 'QUOTA_EXCEEDED' };
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(out.kind).toBe('BLOCKED');
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('BLOCKED');
    void CH;
    void YT_CHANNEL;
  });
});

describe('A5 review fixes and mutation gaps (round 2)', () => {
  it('M189: spool swapped AFTER the gate but before the upload is caught by the re-hash at upload time', () => {
    const x = h();
    const a = x.approve();
    const p = path.join(x.spool.root, `${x.master.sha256}.mp4`);
    const orig = x.adapter.identity.bind(x.adapter);
    x.adapter.identity = ((...args: Parameters<typeof orig>) => {
      fs.chmodSync(p, 0o666);
      const b = fs.readFileSync(p);
      b[0] = b[0]! ^ 0xff;
      fs.writeFileSync(p, b);
      return orig(...args);
    }) as typeof x.adapter.identity;
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(JSON.stringify(out)).toContain('SPOOL_INVALID');
    expect(x.adapter.calls.filter((c) => c.startsWith('initiate'))).toEqual([]);
  });
  it('M190: ambiguous without an id on a platform without marker search stays HELD forever (no blind retry)', () => {
    const x = h();
    const a = x.approve();
    x.adapter.next = { kind: 'AMBIGUOUS', reason: 'timeout after send' };
    expect(dispatchA5(x.deps(), x.s, x.input(a), x.job)).toMatchObject({ kind: 'RECONCILE_REQUIRED' });
    x.clock.advance(6 * 3600_000);
    let r: unknown;
    try {
      r = reconcileA5(x.deps(), x.s, x.input(a));
    } catch (e) {
      r = { kind: 'THREW', reason: (e as Error).message }; // must be an explicit HELD, not an exception from a search attempt
    }
    expect(r).toMatchObject({ kind: 'HELD' });
    expect((r as { reason: string }).reason).toMatch(/^MARKER_SEARCH_UNSUPPORTED/);
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('RECONCILE_REQUIRED');
  });
  it('review P1-1: a known remote id that cannot be read back is HELD, never SAFE_TO_RETRY (no duplicate upload)', () => {
    const x = h();
    const a = x.approve();
    x.adapter.next = { kind: 'ACCEPTED', remoteId: 'yt-remote-9' };
    x.adapter.readback = { kind: 'REMOTE', remoteId: 'yt-remote-9', status: 'NOT_FOUND', scheduledForUtc: null, privacy: null, marker: null };
    expect(dispatchA5(x.deps(), x.s, x.input(a), x.job).kind).toBe('RECONCILE_REQUIRED');
    x.clock.advance(6 * 3600_000);
    const r = reconcileA5(x.deps(), x.s, x.input(a), { visibilityWindowMs: 0 });
    expect(r).toMatchObject({ kind: 'HELD' });
    expect((r as { reason: string }).reason).toMatch(/^REMOTE_ID_KNOWN_BUT_NOT_READABLE/);
    const i = getIntent(x.db, x.s, x.intentId);
    expect(i.state).toBe('RECONCILE_REQUIRED');
    expect(i.remoteId).toBe('yt-remote-9');
    expect(dispatchA5(x.deps(), x.s, x.input(a), x.job).kind).not.toBe('VERIFIED');
    expect(x.adapter.calls.filter((c) => c.startsWith('initiate'))).toHaveLength(1);
  });
  it('review P1-2: the A1 simulator reconcile and worker sweep never touch an A5-owned intent', () => {
    const x = h();
    const a = x.approve();
    x.adapter.next = { kind: 'AMBIGUOUS', reason: 'timeout after send', remoteId: 'fb-video-5' };
    dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(isA5Intent(x.db, x.s, x.intentId)).toBe(true);
    x.clock.advance(6 * 3600_000);
    const owner = x.svc.ownerPrincipal();
    const r = x.svc.reconcile(owner, x.s.ws, x.s.ch, x.intentId, { visibilityWindowMs: 0 });
    expect(r.outcome).toMatchObject({ kind: 'HELD' });
    expect((r.outcome as { reason: string }).reason).toMatch(/^A5_INTENT/);
    x.svc.reconcilePending(owner);
    const i = getIntent(x.db, x.s, x.intentId);
    expect(i.state).toBe('RECONCILE_REQUIRED');
    expect(i.remoteId).toBe('fb-video-5');
  });
  it('review P3: a BLOCKED prepare never consumes the approval', () => {
    const x = h();
    const a = x.approve();
    x.adapter.prepare = (() => ({ kind: 'BLOCKED', reason: 'PAGE_ID_MISMATCH' })) as never;
    const out = dispatchA5(x.deps(), x.s, x.input(a), x.job);
    expect(out).toMatchObject({ kind: 'GATE_BLOCKED' });
    expect(listReleaseApprovals(x.db, x.s).find((y) => y.id === a.id)!.usedBy).toBeNull();
    void FixtureTransport;
  });
});
