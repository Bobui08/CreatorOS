/**
 * WR-01.A3-T23 planner interfaces: CLI, MCP and HTTP share one PlannerService. MCP may only list/propose/status/diff;
 * approval and rejection stay owner-only (service-enforced, not just absent). FIXTURE data, no network, no model.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildHttp } from '@wr/server';
import { runCli } from '@wr/cli';
import { buildMcp, MCP_PUBLISHING_READ_PROPOSE, MCP_TOOLS } from '@wr/mcp';
import { AppService } from '@wr/service';
import { mcpPrincipal } from '@wr/core';
import { FX_EVIDENCE_CSV, FX_PROFILE_A, fxCandidate, tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const A = 'work-rewired';
const PORT = 4497;
const H = { host: `127.0.0.1:${PORT}` };
const O = { ...H, origin: `http://127.0.0.1:${PORT}` };
const LOGIN = 'login-token-for-tests-0123456789';
const closers: Array<() => unknown> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});
const startDate = () => new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10);
// The CLI runs on the real clock (re-review P2-5): shift fixture timestamps by whole days so evidence freshness and
// candidate recheckAt keep the same distance to "now" whatever day the suite runs.
const DAY_SHIFT = Math.max(0, Math.floor((Date.now() - Date.parse('2026-12-01T00:00:00Z')) / 86_400_000)) * 86_400_000;
const shiftDates = (t: string) => t.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z/g, (m) => new Date(Date.parse(m) + DAY_SHIFT).toISOString().replace('.000Z', 'Z'));
const CAP = {
  ownerMinutesPerWeek: 600, minutesPerItem: { short: { value: 90, basis: 'ESTIMATED' }, long: { value: 300, basis: 'ESTIMATED' } },
  maxPostsPerWeek: 3, maxPerDay: 1, maxConcurrentRender: 1, renderMinutesPerDay: 120, safetyMargin: 0.2, bufferDays: 3, demoAvailable: {}, rightsCleared: true,
};

/** Owner-side seed shared by the MCP and HTTP cases: profile, evidence, 3 short candidates, one export, one snapshot. */
async function seedSnapshot(svc: AppService) {
  const owner = svc.ownerPrincipal();
  seedTwoChannels(svc, owner);
  svc.research.setProfile(owner, WS, A, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
  const pv = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY' });
  svc.research.commitImport(owner, WS, A, pv.receipt.importId);
  const drain = async () => {
    for (let i = 0; i < 10; i++) {
      const c = svc.research.claim('t', 60_000);
      if (!c) break;
      await svc.research.execute(c, 't');
    }
  };
  await drain();
  const ev = svc.research.evidence(owner, WS, A).items.filter((e) => e.freshness.status === 'FRESH' && e.kind === 'pain-point').map((e) => e.evidenceId);
  for (const k of [1, 2, 3]) svc.research.proposeCandidate(owner, WS, A, { candidateId: `c${k}`, body: { ...fxCandidate({ evidenceIds: ev }), format: 'short', title: `FIXTURE: interface topic ${k}` } });
  const r = svc.research.requestRun(owner, WS, A, { kind: 'EXPORT' });
  await drain();
  const runId = (svc.research.job(owner, WS, A, r.job.id).job.result as { runId: string }).runId;
  return { owner, runId, snap: svc.planner.createSnapshot(owner, WS, A, runId) };
}

describe('A3-T23 planner interfaces (CLI, MCP, HTTP)', () => {
  it('A3-T23-CLI owner: export → snapshot → propose → status → calendar → re-propose → diff → reject; approve refused for a draft', async () => {
    const dataDir = tmpDir('wr-pcli-');
    const work = tmpDir('wr-pcli-files-');
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(`ERR ${s}`) };
    const cli = (...a: string[]) => runCli(['--data', dataDir, ...a, '--json'], io);
    const last = () => JSON.parse(out[out.length - 1]!).data ?? JSON.parse(out[out.length - 1]!);
    expect(await cli('channel', 'create-sample')).toBe(0);
    fs.writeFileSync(path.join(work, 'profile.json'), JSON.stringify({ body: FX_PROFILE_A, dataClass: 'FIXTURE' }));
    expect(await cli('research', 'profile', 'set', A, '--file', path.join(work, 'profile.json'))).toBe(0);
    fs.writeFileSync(path.join(work, 'ev.csv'), shiftDates(FX_EVIDENCE_CSV));
    expect(await cli('research', 'import', 'preview', A, '--schema', 'wr.evidence/1', '--source', 'manual', '--file', path.join(work, 'ev.csv'), '--policy', 'VALID_ROWS_ONLY')).toBe(0);
    const pv = last();
    expect(await cli('research', 'import', 'commit', A, (pv.receipt ?? pv).importId, '--wait')).toBe(0);
    expect(await cli('research', 'evidence', 'list', A)).toBe(0);
    const evIds = (last().items as Array<{ evidenceId: string; kind: string; freshness: { status: string } }>).filter((e) => e.freshness.status === 'FRESH' && e.kind === 'pain-point').map((e) => e.evidenceId).slice(0, 1); // a FRESH row, not whichever id sorts first
    fs.writeFileSync(path.join(work, 'cand.json'), shiftDates(JSON.stringify({ candidateId: 'cli-cand', body: { ...fxCandidate({ evidenceIds: evIds }), format: 'short' } })));
    expect(await cli('research', 'topics', 'propose', A, '--file', path.join(work, 'cand.json'))).toBe(0);
    expect(await cli('research', 'export', A, '--wait')).toBe(0);
    const runId = last().runId as string;
    expect(await cli('planner', 'snapshot', 'create', A, runId)).toBe(0);
    const snapshotId = last().snapshotId as string;
    expect(await cli('planner', 'snapshot', 'list', A)).toBe(0);
    expect(last()[0].snapshotId).toBe(snapshotId);
    const req = { planId: 'cli-month', snapshotId, startDate: startDate(), days: 30, platforms: ['youtube', 'facebook'], formats: ['short'], capacity: { ...CAP, ownerMinutesPerWeek: null } };
    fs.writeFileSync(path.join(work, 'req.json'), JSON.stringify(req));
    expect(await cli('planner', 'propose', A, '--file', path.join(work, 'req.json'))).toBe(0);
    expect(last()).toMatchObject({ planId: 'cli-month', version: 1, readiness: 'NOT_READY', strategy: { status: 'OFF', calls: 0 } });
    expect(await cli('planner', 'status', A, 'cli-month')).toBe(0);
    expect(last().versions[0].snapshot.snapshotId).toBe(snapshotId);
    const cal = path.join(work, 'calendar.md');
    expect(await cli('planner', 'calendar', A, 'cli-month', '--out', cal)).toBe(0);
    const md = fs.readFileSync(cal, 'utf8');
    expect(md).toContain('EXPLORATORY DRAFT');
    expect(md).toContain('| BUFFER |');
    // A draft is never approvable (CONFLICT PLAN_NOT_READY), even for the owner.
    await expect(cli('plan', 'approve', A, 'cli-month', '1')).rejects.toMatchObject({ code: 'CONFLICT' });
    fs.writeFileSync(path.join(work, 'req2.json'), JSON.stringify({ ...req, publishTime: '19:00' }));
    expect(await cli('planner', 'propose', A, '--file', path.join(work, 'req2.json'))).toBe(0);
    expect(await cli('planner', 'diff', A, 'cli-month', '1', '2')).toBe(0);
    expect(last().material).toBe(true);
    expect(await cli('planner', 'reject', A, 'cli-month', '2', '--reason', 'capacity unknown')).toBe(0);
    expect(await cli('planner', 'strategy-usage', A)).toBe(0);
    expect(last().rows).toEqual([]);
    await expect(cli('planner', 'frobnicate', A)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('A3-T23-MCP planner tools: list/propose/status/diff only; no approve/reject/snapshot-create; service refuses MCP owner actions', async () => {
    const { svc: ownerSvc, dataDir } = newService();
    const { snap } = await seedSnapshot(ownerSvc);
    ownerSvc.close();
    const svc = new AppService({ dataDir, withOwnerAuthority: false });
    closers.push(() => svc.close());
    const server = buildMcp(svc);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 't', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    closers.push(() => client.close());
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools.filter((t) => t.startsWith('planner.')).sort()).toEqual(MCP_TOOLS.filter((t) => t.startsWith('planner.')).sort());
    for (const t of tools) expect(t).not.toMatch(/approve|reject|revoke|snapshot\.create/);
    // A5: the only tools that mention publishing are the explicit read/propose allowlist (approve/dispatch never exist).
    for (const t of tools.filter((x) => /publish/.test(x))) expect(MCP_PUBLISHING_READ_PROPOSE as readonly string[]).toContain(t);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      return { isError: !!r.isError, v: JSON.parse((r.content as Array<{ text: string }>)[0]!.text) };
    };
    expect((await call('planner.snapshots.list', { channelId: A })).v[0].snapshotId).toBe(snap.snapshotId);
    const req = { planId: 'mcp-month', snapshotId: snap.snapshotId, startDate: startDate(), platforms: ['youtube'], formats: ['short'], capacity: CAP };
    const p1 = await call('planner.plan.propose', { channelId: A, request: req });
    expect(p1.isError).toBe(false);
    expect(p1.v).toMatchObject({ planId: 'mcp-month', version: 1 });
    expect((await call('planner.plan.propose', { channelId: A, request: { ...req, strategy: 'LIVE' } })).isError).toBe(true); // no live strategy mode exists
    await call('planner.plan.propose', { channelId: A, request: { ...req, publishTime: '20:00' } });
    expect((await call('planner.plan.diff', { channelId: A, planId: 'mcp-month', from: 1, to: 2 })).v.material).toBe(true);
    const st = await call('planner.plan.status', { channelId: A, planId: 'mcp-month' });
    expect(st.v.versions.map((v: { proposedBy: string }) => v.proposedBy)).toEqual(['mcp', 'mcp']);
    // Even with direct service access, the MCP principal cannot approve, reject or pin snapshots of its own choosing.
    expect(() => svc.approvePlan(mcpPrincipal(), WS, A, 'mcp-month', 2)).toThrow();
    expect(() => svc.planner.rejectPlan(mcpPrincipal(), WS, A, 'mcp-month', 2, 'x')).toThrow();
    const unknown = await client.callTool({ name: 'planner.plan.approve', arguments: {} }).catch(() => ({ isError: true }));
    expect((unknown as { isError?: boolean }).isError).toBe(true);
  });

  it('A3-T23-HTTP planner routes: session + CSRF; snapshot → propose → status → approve (owner) → reject refused while approved', async () => {
    const { svc } = newService();
    const { snap } = await seedSnapshot(svc);
    const app = await buildHttp(svc, { port: PORT, loginToken: LOGIN, controlToken: 'control-token-0123456789', dashboardDir: null });
    closers.push(() => svc.close(), () => app.close());
    expect((await app.inject({ method: 'GET', url: `/api/channels/${A}/planner/snapshots`, headers: H })).statusCode).toBe(401);
    const s = await app.inject({ method: 'POST', url: '/api/session', headers: O, payload: { loginToken: LOGIN } });
    const cookie = String(s.headers['set-cookie']).split(';')[0]!;
    const W = { ...O, cookie, 'x-wr-csrf': s.json().data.csrfToken as string };
    const req = { planId: 'http-month', snapshotId: snap.snapshotId, startDate: startDate(), platforms: ['youtube', 'tiktok'], formats: ['short'], capacity: CAP };
    expect((await app.inject({ method: 'POST', url: `/api/channels/${A}/planner/plans`, headers: { ...O, cookie }, payload: req })).statusCode).toBe(403); // no CSRF
    const list = await app.inject({ method: 'GET', url: `/api/channels/${A}/planner/snapshots`, headers: { ...H, cookie } });
    expect(list.json().data[0].snapshotId).toBe(snap.snapshotId);
    const one = await app.inject({ method: 'GET', url: `/api/channels/${A}/planner/snapshots/${snap.snapshotId}`, headers: { ...H, cookie } });
    expect(one.json().data.meta.contentSha256).toBe(snap.contentSha256);
    const again = await app.inject({ method: 'POST', url: `/api/channels/${A}/planner/snapshots`, headers: W, payload: { exportRunId: snap.exportRunId } });
    expect(again.json().data.snapshotId).toBe(snap.snapshotId);
    const pr = await app.inject({ method: 'POST', url: `/api/channels/${A}/planner/plans`, headers: W, payload: req });
    expect(pr.statusCode).toBe(200);
    expect(pr.json().data.plan.body.a3.readiness).toBe('READY');
    const bad = await app.inject({ method: 'POST', url: `/api/channels/${A}/planner/plans`, headers: W, payload: { ...req, startDate: '2020-01-01' } });
    expect(bad.statusCode).toBe(400); // PAST_START
    const ap = await app.inject({ method: 'POST', url: `/api/channels/${A}/plans/http-month/versions/1/approve`, headers: W, payload: {} });
    expect(ap.statusCode).toBe(200);
    const st = await app.inject({ method: 'GET', url: `/api/channels/${A}/planner/plans/http-month/status`, headers: { ...H, cookie } });
    expect(st.json().data.versions[0].approvals[0].problems).toEqual([]);
    const rj = await app.inject({ method: 'POST', url: `/api/channels/${A}/planner/plans/http-month/versions/1/reject`, headers: W, payload: { reason: 'x' } });
    expect(rj.statusCode).toBe(409);
    const usage = await app.inject({ method: 'GET', url: `/api/channels/${A}/planner/strategy-usage`, headers: { ...H, cookie } });
    expect(usage.statusCode).toBe(200);
  });
});
