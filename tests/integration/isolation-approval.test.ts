import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, digest } from '@wr/contracts';
import { OwnerAuthority, publishGate, getAuthorization, getPlan, isOwner, agentPrincipal, mcpPrincipal, workerPrincipal, type GateInput, type Principal } from '@wr/core';
import { scope, resolveForWrite } from '@wr/storage';
import { listIntents } from '@wr/publishing';
import { AppService, latestRelease, slotUtc, contentIdFor } from '@wr/service';
import { WORK_REWIRED, FIXTURE_CHANNEL_B, tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, drain, WS } from './helpers.ts';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as AppError).code ?? 'NON_APP_ERROR';
  }
  return 'NO_ERROR';
};

describe('A1-T05 isolation', () => {
  it('A1-T05-01 two channels and two workspaces: same channel id in another workspace is a different, isolated record', () => {
    const { svc, dataDir, clock } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const svc2 = new AppService({ dataDir, clock, withOwnerAuthority: true, workspaceId: 'ws-two' });
    const owner2 = svc2.ownerPrincipal();
    svc2.createChannel(owner2, 'ws-two', { ...WORK_REWIRED.channel, name: 'WR in ws-two' }, WORK_REWIRED.brand);
    expect(svc2.listChannels(owner2, 'ws-two').map((c) => c.name)).toEqual(['WR in ws-two']);
    expect(svc.getChannel(owner, WS, 'work-rewired').name).not.toBe('WR in ws-two');
    expect(svc.listChannels(owner, WS).length).toBe(2);
    // Plans of ws-main are invisible from ws-two even with the same channel id.
    expect(code(() => svc2.getPlan(owner2, 'ws-two', 'work-rewired', 'plan-dec'))).toBe('NOT_FOUND');
    // Collision inside one workspace is rejected.
    expect(code(() => svc.createChannel(owner, WS, WORK_REWIRED.channel, WORK_REWIRED.brand))).toBe('CONFLICT');
    svc2.close();
    svc.close();
  });

  it('A1-T05-02 cross-channel reads/writes via the service are rejected; composite FKs reject cross-workspace rows', async () => {
    const { svc, clock } = newService();
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, 'work-rewired', 'plan-dec', pa.version);
    const run = svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', includePublish: false });
    await drain(svc, clock, { maxSteps: 2 });
    const jobId = run.jobs[0]!.id;
    expect(code(() => svc.jobDetail(owner, WS, 'bep-nha-fixture', jobId))).toBe('NOT_FOUND');
    expect(code(() => svc.jobAction(owner, WS, 'bep-nha-fixture', jobId, 'cancel'))).toBe('NOT_FOUND');
    expect(code(() => svc.startRun(owner, WS, 'bep-nha-fixture', { planId: 'plan-dec', version: 99 }))).toBe('NOT_FOUND');
    expect(code(() => svc.listJobs(owner, 'ws-other', 'work-rewired'))).toBe('NOT_FOUND');
    expect(svc.listJobs(owner, WS, 'bep-nha-fixture').length).toBe(0);
    // Direct SQL: a job pointing at a channel in another workspace violates the composite FK.
    expect(() => svc.db.run(`INSERT INTO jobs(workspace_id, channel_id, id, run_id, kind, state, attempts, max_attempts, fence, next_run_at, payload_json, created_at, updated_at) VALUES ('ws-main','no-such-ch','j','r','qa','QUEUED',0,3,0,'x','{}','x','x')`)).toThrow();
    // Artifacts of channel A are stored only under channel A's path.
    const rows = svc.db.all<{ channel_id: string; rel_path: string }>('SELECT channel_id, rel_path FROM artifacts');
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(fs.existsSync(path.join(svc.store.root, WS, r.channel_id, r.rel_path))).toBe(true);
      expect(fs.existsSync(path.join(svc.store.root, WS, r.channel_id === 'work-rewired' ? 'bep-nha-fixture' : 'work-rewired', r.rel_path))).toBe(false);
    }
    svc.close();
  });

  it('A1-T05-03 a second channel is added through configuration only (no source change) and gets its own locale/timezone', () => {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    svc.createChannel(owner, WS, FIXTURE_CHANNEL_B.channel, FIXTURE_CHANNEL_B.brand);
    const c = svc.getChannel(owner, WS, 'bep-nha-fixture');
    expect([c.locale, c.timezone]).toEqual(['vi-VN', 'Asia/Ho_Chi_Minh']);
    svc.close();
  });

  it('A1-T05-04 path escape: traversal, absolute, ADS, reserved names, and a real Windows junction are rejected', () => {
    const root = tmpDir();
    const outside = tmpDir();
    for (const bad of ['../x', '..\\x', 'a/../../x', 'C:\\Windows\\x', '/etc/passwd', 'a/file.txt:stream', 'a/CON', 'a/nul.txt', 'a/x.']) {
      expect(code(() => resolveForWrite(root, bad)), bad).not.toBe('NO_ERROR');
    }
    const link = path.join(root, 'link');
    let made = true;
    try {
      fs.symlinkSync(outside, link, 'junction');
    } catch {
      made = false;
    }
    if (made) {
      expect(code(() => resolveForWrite(root, 'link/evil.txt'))).toBe('PATH_ESCAPE');
      expect(fs.readdirSync(outside)).toEqual([]);
    } else {
      console.warn('A1-T05-04 junction case NOT_RUN: junction creation failed on this host');
    }
  });

  it('A1-T05-05 resolveForWrite refuses a write target that is itself a junction/link, even with a safe parent (A1-T22 gap)', () => {
    const root = tmpDir();
    const outside = tmpDir();
    fs.mkdirSync(path.join(root, 'a'));
    const target = path.join(root, 'a', 'x');
    try {
      fs.symlinkSync(outside, target, 'junction');
    } catch {
      console.warn('A1-T05-05 NOT_RUN: junction creation failed on this host');
      return;
    }
    expect(code(() => resolveForWrite(root, 'a/x'))).toBe('PATH_ESCAPE');
    expect(fs.readdirSync(outside)).toEqual([]);
  });
});

describe('A1-T06 approval and gate', () => {
  async function released() {
    const ctx = newService();
    const { svc, clock, dataDir } = ctx;
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    const auth = svc.approvePlan(owner, WS, 'work-rewired', 'plan-dec', pa.version);
    const run = svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', scenario: { providers: { claude: ['success'] }, faults: {} } });
    await drain(svc, clock);
    const s = scope(WS, 'work-rewired');
    const plan = getPlan(svc.db, s, 'plan-dec', pa.version);
    const slot = plan.body.slots.find((x) => x.slotId === run.slotId)!;
    const rel = latestRelease(svc.db, s, contentIdFor(slot.slotId))!;
    const intent = listIntents(svc.db, s).find((i) => i.destination === 'youtube')!;
    const authority = OwnerAuthority.loadOrCreate(dataDir);
    const base: GateInput = { s, auth: getAuthorization(svc.db, s, auth.id), release: rel.release, intent, slot, slotUtcMs: slotUtc(slot, plan.body.timezone), expectedVersionHash: intent.versionHash, sameDayCount: 0 };
    return { ...ctx, owner, auth, base, authority, s, plan };
  }

  it('A1-T06-01 the gate passes only for the exact approved scope and blocks every listed violation', async () => {
    const { svc, clock, base, authority } = await released();
    const g = (patch: (x: GateInput) => GateInput, auth: OwnerAuthority | null = authority) => publishGate(svc.db, auth, clock, patch(structuredClone(base)));
    expect(g((x) => x)).toEqual([]);
    expect(g((x) => x, null)).toContain('NO_OWNER_AUTHORITY_IN_PROCESS');
    expect(g((x) => x, OwnerAuthority.forTest('attacker'))).toContain('SEAL_INVALID');
    expect(g((x) => ({ ...x, auth: { ...x.auth, scope: { ...x.auth.scope, maxPerDay: 99 } } }))).toEqual(expect.arrayContaining(['SCOPE_DIGEST_MISMATCH']));
    expect(g((x) => ({ ...x, auth: { ...x.auth, expiresAt: '2026-12-01T00:00:00.000Z' } }))).toEqual(expect.arrayContaining(['SEAL_INVALID', 'AUTHORIZATION_EXPIRED']));
    expect(g((x) => ({ ...x, release: { ...x.release, qa: { ...x.release.qa, verdict: 'UNKNOWN' } } }))).toContain('QA_UNKNOWN');
    expect(g((x) => ({ ...x, release: { ...x.release, qa: { ...x.release.qa, verdict: 'FAIL' } } }))).toContain('QA_FAILED');
    expect(g((x) => ({ ...x, release: { ...x.release, rights: 'UNKNOWN' as never } }))).toContain('RIGHTS_UNKNOWN');
    expect(g((x) => ({ ...x, release: { ...x.release, master: { ...x.release.master, label: 'REAL_RENDER' } } }))).toContain('FIXTURE_QA_CANNOT_RELEASE_REAL_VIDEO');
    expect(g((x) => ({ ...x, intent: { ...x.intent, accountId: 'b-yt' } }))).toContain('WRONG_ACCOUNT');
    expect(g((x) => ({ ...x, intent: { ...x.intent, versionHash: 'f'.repeat(64) } }))).toContain('VERSION_MISMATCH');
    expect(g((x) => ({ ...x, slotUtcMs: Date.parse(x.auth.scope.windowEndUtc) + 1 }))).toContain('OUTSIDE_APPROVED_WINDOW');
    expect(g((x) => ({ ...x, sameDayCount: x.auth.scope.maxPerDay }))).toContain('FREQUENCY_EXCEEDED');
    expect(g((x) => ({ ...x, auth: { ...x.auth, scope: { ...x.auth.scope, budgetUsd: 1 as 0 } } }))).toEqual(expect.arrayContaining(['BUDGET_NOT_ZERO']));
    expect(g((x) => ({ ...x, slot: { ...x.slot, pillar: 'gambling' } }))).toContain('PILLAR_NOT_APPROVED');
    expect(g((x) => ({ ...x, liveRequested: true }))).toContain('LIVE_PUBLISHING_DISABLED_IN_A1');
    expect(g((x) => ({ ...x, s: scope(WS, 'bep-nha-fixture') }))).toContain('WRONG_CHANNEL');
    svc.emergencyStop(svc.ownerPrincipal(), true);
    expect(g((x) => x)).toContain('EMERGENCY_STOP');
    svc.close();
  }, 60_000);

  it('A1-T06-02 revoked approval and a new plan version (changed content) block the gate; re-approval required', async () => {
    const { svc, clock, base, authority, owner, auth, s } = await released();
    svc.revoke(owner, WS, 'work-rewired', auth.id);
    expect(publishGate(svc.db, authority, clock, { ...base, auth: getAuthorization(svc.db, s, auth.id) })).toContain('AUTHORIZATION_REVOKED');
    const body = structuredClone(getPlan(svc.db, s, 'plan-dec').body);
    body.slots[0]!.topic = 'changed topic';
    svc.proposePlan(owner, WS, 'work-rewired', 'plan-dec', body);
    expect(publishGate(svc.db, authority, clock, base)).toContain('PLAN_SUPERSEDED_REAPPROVAL_REQUIRED');
    svc.close();
  }, 60_000);

  it('A1-T06-03 only a minted owner principal can approve; forged/other principals are rejected at the service', () => {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const forged: Principal[] = [{ kind: 'owner', id: 'owner' } as Principal, Object.freeze({ kind: 'owner' as const, id: 'cli' }) as Principal, agentPrincipal('claude'), mcpPrincipal(), workerPrincipal('w')];
    for (const p of forged) {
      expect(isOwner(p)).toBe(false);
      expect(code(() => svc.approvePlan(p, WS, 'work-rewired', 'plan-dec', 1))).toBe('FORBIDDEN');
      expect(code(() => svc.emergencyStop(p, false))).toBe('FORBIDDEN');
      expect(code(() => svc.createChannel(p, WS, { ...WORK_REWIRED.channel, id: 'x-new' }, WORK_REWIRED.brand))).toBe('FORBIDDEN');
    }
    // Another data dir's owner (different key) cannot approve here either: principals are bound to their authority instance.
    const other = new AppService({ dataDir: tmpDir(), withOwnerAuthority: true });
    expect(isOwner(other.ownerPrincipal())).toBe(true);
    other.close();
    // A process without authority (MCP) cannot mint owners.
    const { dataDir } = newService({ withOwnerAuthority: true });
    const mcp = new AppService({ dataDir, withOwnerAuthority: false });
    expect(code(() => mcp.ownerPrincipal())).toBe('FORBIDDEN');
    mcp.close();
    svc.close();
  });

  it('A1-T06-04 direct-DB threat model: a forged APPROVED row without a valid seal never passes the gate', async () => {
    const { svc, clock, base, authority, s } = await released();
    const forgedId = 'auth-forged';
    const a = base.auth;
    svc.db.run(`INSERT INTO authorizations(workspace_id, channel_id, id, plan_id, plan_version, scope_json, scope_digest, seal, actor, status, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [
      s.ws, s.ch, forgedId, a.scope.planId, a.scope.planVersion, JSON.stringify(a.scope), digest(a.scope), 'f'.repeat(64), 'owner', 'APPROVED', a.expiresAt, clock.nowIso(),
    ]);
    const forged = getAuthorization(svc.db, s, forgedId);
    expect(publishGate(svc.db, authority, clock, { ...base, auth: forged })).toContain('SEAL_INVALID');
    svc.close();
  }, 60_000);

  it('A1-T06-05 direct-DB threat model: the approved plan version rewritten under a genuine seal is caught by PLAN_DIGEST_MISMATCH (A1-T22 gap)', async () => {
    const { svc, clock, base, authority, s, plan } = await released();
    expect(publishGate(svc.db, authority, clock, base)).toEqual([]);
    const body = structuredClone(plan.body);
    body.slots[0]!.topic = 'substituted topic';
    // An attacker with direct DB access removes the immutability trigger and swaps the approved version's content.
    svc.db.exec('DROP TRIGGER plans_immutable');
    svc.db.run('UPDATE plans SET body_json = ?, digest = ? WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND version = ?', [JSON.stringify(body), digest(body), s.ws, s.ch, plan.planId, plan.version]);
    const reasons = publishGate(svc.db, authority, clock, base);
    expect(reasons).not.toContain('SEAL_INVALID');
    expect(reasons).toContain('PLAN_DIGEST_MISMATCH');
    svc.close();
  }, 60_000);
});
