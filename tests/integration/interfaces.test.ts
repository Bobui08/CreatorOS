import { describe, it, expect, afterEach } from 'vitest';
import net from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildHttp } from '@wr/server';
import { runCli } from '@wr/cli';
import { buildMcp, MCP_TOOLS, MCP_PUBLISHING_READ_PROPOSE, FORBIDDEN_MCP_CAPABILITIES } from '@wr/mcp';
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { fixturePlan } from '@wr/planner';
import { WORK_REWIRED, tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const PORT = 4499;
const H = { host: `127.0.0.1:${PORT}` };
const O = { ...H, origin: `http://127.0.0.1:${PORT}` };
const LOGIN = 'login-token-for-tests-0123456789';
const closers: Array<() => unknown> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function http() {
  const { svc, clock, dataDir } = newService();
  const app = await buildHttp(svc, { port: PORT, loginToken: LOGIN, controlToken: 'control-token-0123456789', dashboardDir: null });
  closers.push(() => svc.close(), () => app.close());
  const login = async () => {
    const r = await app.inject({ method: 'POST', url: '/api/session', headers: O, payload: { loginToken: LOGIN } });
    expect(r.statusCode).toBe(200);
    const cookie = String(r.headers['set-cookie']).split(';')[0]!;
    return { cookie, csrf: r.json().data.csrfToken as string };
  };
  return { svc, clock, dataDir, app, login };
}

describe('A1-T16 interfaces share one service; A1-T06 transport trust', () => {
  it('A1-T16-01 HTTP: health is public, owner data requires a session; no CORS headers', async () => {
    const { app } = await http();
    const h = await app.inject({ method: 'GET', url: '/api/health', headers: H });
    expect(h.statusCode).toBe(200);
    expect(h.json().data).toMatchObject({ mode: 'SIMULATION', livePublishing: false, liveAgents: false });
    expect(h.headers['access-control-allow-origin']).toBeUndefined();
    const c = await app.inject({ method: 'GET', url: '/api/channels', headers: H });
    expect(c.statusCode).toBe(401);
    expect(c.json().error.code).toBe('UNAUTHENTICATED');
    const pre = await app.inject({ method: 'OPTIONS', url: '/api/channels', headers: { ...O, 'access-control-request-method': 'POST' } });
    expect(pre.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('A1-T06-HTTP wrong login token, missing CSRF, wrong Origin, wrong Host (DNS rebinding) are all rejected', async () => {
    const { app, login } = await http();
    expect((await app.inject({ method: 'POST', url: '/api/session', headers: O, payload: { loginToken: 'x'.repeat(32) } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/session', headers: { ...H, origin: 'http://evil.example' }, payload: { loginToken: LOGIN } })).json().error.code).toBe('ORIGIN_REJECTED');
    const { cookie, csrf } = await login();
    const body = { channel: WORK_REWIRED.channel, brand: WORK_REWIRED.brand, accounts: [] };
    const noCsrf = await app.inject({ method: 'POST', url: '/api/channels', headers: { ...O, cookie }, payload: body });
    expect(noCsrf.statusCode, 'missing CSRF must be rejected').toBe(403);
    expect(noCsrf.json().error.code).toBe('CSRF_FAILED');
    const badCsrf = await app.inject({ method: 'POST', url: '/api/channels', headers: { ...O, cookie, 'x-wr-csrf': `${csrf.slice(0, -2)}xx` }, payload: body });
    expect(badCsrf.statusCode, 'wrong CSRF value must be rejected').toBe(403);
    expect(badCsrf.json().error.code).toBe('CSRF_FAILED');
    const evil = await app.inject({ method: 'POST', url: '/api/channels', headers: { ...H, origin: 'http://evil.example', cookie, 'x-wr-csrf': csrf }, payload: body });
    expect(evil.statusCode, 'foreign Origin must be rejected').toBe(403);
    expect(evil.json().error.code).toBe('ORIGIN_REJECTED');
    const noOrigin = await app.inject({ method: 'POST', url: '/api/channels', headers: { ...H, cookie, 'x-wr-csrf': csrf }, payload: body });
    expect(noOrigin.statusCode, 'missing Origin must be rejected').toBe(403);
    expect(noOrigin.json().error.code).toBe('ORIGIN_REJECTED');
    const rebind = await app.inject({ method: 'GET', url: '/api/channels', headers: { host: 'attacker.example:4499', cookie } });
    expect(rebind.statusCode, 'non-loopback Host must be rejected').toBe(403);
    expect(rebind.json().error.code).toBe('ORIGIN_REJECTED');
    const noSession = await app.inject({ method: 'POST', url: '/api/channels', headers: { ...O, 'x-wr-csrf': csrf }, payload: body });
    expect(noSession.statusCode, 'no session must be rejected').toBe(401);
    expect(noSession.json().error.code).toBe('UNAUTHENTICATED');
    // A forged "owner" field in the body is not an identity: schema is strict and rejects unknown keys.
    const forged = await app.inject({ method: 'POST', url: '/api/channels', headers: { ...O, cookie, 'x-wr-csrf': csrf }, payload: { ...body, actor: 'owner' } });
    expect(forged.statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/api/channels', headers: { ...O, cookie, 'x-wr-csrf': csrf }, payload: body });
    expect(ok.statusCode).toBe(200);
    expect(String((await app.inject({ method: 'POST', url: '/api/session', headers: O, payload: { loginToken: LOGIN } })).headers['set-cookie'])).toMatch(/HttpOnly.*SameSite=Strict|SameSite=Strict.*HttpOnly/i);
  });

  it('A1-T06-HTTP-expiry an expired owner session is rejected for reads and mutations (A1-T22 gap)', async () => {
    const { svc } = newService();
    const app = await buildHttp(svc, { port: PORT, loginToken: LOGIN, controlToken: 'control-token-0123456789', dashboardDir: null, sessionTtlMs: 200 });
    closers.push(() => svc.close(), () => app.close());
    const r = await app.inject({ method: 'POST', url: '/api/session', headers: O, payload: { loginToken: LOGIN } });
    expect(r.statusCode).toBe(200);
    const cookie = String(r.headers['set-cookie']).split(';')[0]!;
    const csrf = r.json().data.csrfToken as string;
    expect((await app.inject({ method: 'GET', url: '/api/channels', headers: { ...H, cookie } })).statusCode).toBe(200);
    await new Promise((res) => setTimeout(res, 400));
    const read = await app.inject({ method: 'GET', url: '/api/channels', headers: { ...H, cookie } });
    expect(read.statusCode).toBe(401);
    expect(read.json().error.code).toBe('UNAUTHENTICATED');
    const body = { channel: WORK_REWIRED.channel, brand: WORK_REWIRED.brand, accounts: [] };
    const write = await app.inject({ method: 'POST', url: '/api/channels', headers: { ...O, cookie, 'x-wr-csrf': csrf }, payload: body });
    expect(write.statusCode).toBe(401);
    expect(write.json().error.code).toBe('UNAUTHENTICATED');
    expect((await app.inject({ method: 'GET', url: '/api/session', headers: { ...H, cookie } })).json().data).toEqual({ authenticated: false });
  });

  it('A1-T16-02 HTTP full owner flow: channel → fixture plan → approve → simulated run; live run refused', async () => {
    const { app, login } = await http();
    const { cookie, csrf } = await login();
    const M = { ...O, cookie, 'x-wr-csrf': csrf };
    expect((await app.inject({ method: 'POST', url: '/api/channels', headers: M, payload: { channel: WORK_REWIRED.channel, brand: WORK_REWIRED.brand, accounts: [{ id: 'wr-yt', platform: 'youtube', displayName: 'YT (UNVERIFIED)' }] } })).statusCode).toBe(200);
    const plan = await app.inject({ method: 'POST', url: '/api/channels/work-rewired/plans/fixture', headers: M, payload: { planId: 'p1', start: '2026-12-08', days: 2 } });
    expect(plan.statusCode).toBe(200);
    const runNoAuth = await app.inject({ method: 'POST', url: '/api/channels/work-rewired/runs', headers: M, payload: { planId: 'p1' } });
    expect(runNoAuth.json().error.code).toBe('APPROVAL_REQUIRED');
    expect((await app.inject({ method: 'POST', url: '/api/channels/work-rewired/plans/p1/versions/1/approve', headers: M, payload: {} })).statusCode).toBe(200);
    const live = await app.inject({ method: 'POST', url: '/api/channels/work-rewired/runs', headers: M, payload: { planId: 'p1', live: true } });
    expect(live.statusCode).toBe(400); // schema: live must be literal false
    const run = await app.inject({ method: 'POST', url: '/api/channels/work-rewired/runs', headers: M, payload: { planId: 'p1' } });
    expect(run.statusCode).toBe(200);
    expect(run.json().data.includePublish).toBe(true);
    const cal = await app.inject({ method: 'GET', url: '/api/channels/work-rewired/calendar', headers: { ...H, cookie } });
    expect(cal.json().data[0]).toMatchObject({ status: 'APPROVED', timezone: 'America/New_York' });
    const unknown = await app.inject({ method: 'GET', url: '/api/channels/nope/jobs', headers: { ...H, cookie } });
    expect(unknown.statusCode).toBe(404);
    const bad = await app.inject({ method: 'GET', url: '/api/channels/..%2F..%2Fetc/jobs', headers: { ...H, cookie } });
    expect(bad.statusCode).toBe(400);
    // Authorizations never expose the full seal.
    const auths = await app.inject({ method: 'GET', url: '/api/channels/work-rewired/authorizations', headers: { ...H, cookie } });
    expect(auths.json().data[0].seal).toMatch(/^.{8}…$/);
    // Logout invalidates the session.
    await app.inject({ method: 'POST', url: '/api/session/logout', headers: M, payload: {} });
    expect((await app.inject({ method: 'GET', url: '/api/channels', headers: { ...H, cookie } })).statusCode).toBe(401);
  });

  it('A1-T16-03 server binds loopback only (no public listener)', async () => {
    const { app } = await http();
    await app.listen({ host: '127.0.0.1', port: 0 });
    const addr = app.server.address() as net.AddressInfo;
    expect(addr.address).toBe('127.0.0.1');
  });

  it('A1-T16-04 CLI: same contract; exit codes; no --by owner path; live refused', async () => {
    const dataDir = tmpDir();
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(`ERR ${s}`) };
    // A7-37 real-clock audit: the plan starts 2026-12-08, so the CLI runs on a fixed clock (with the real clock the
    // authorization expired and this test failed once the plan window passed)
    const opts = { clock: new FakeClock('2026-12-07T12:00:00.000Z') };
    expect(await runCli(['--data', dataDir, 'channel', 'create-sample', '--json'], io, opts)).toBe(0);
    expect(await runCli(['--data', dataDir, 'plan', 'propose', 'work-rewired', 'p1', '--fixture', '--start', '2026-12-08', '--days', '2', '--json'], io, opts)).toBe(0);
    await expect(runCli(['--data', dataDir, 'run', 'work-rewired', 'p1', '--simulate'], io, opts)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    expect(await runCli(['--data', dataDir, 'plan', 'approve', 'work-rewired', 'p1', '1', '--json'], io, opts)).toBe(0);
    await expect(runCli(['--data', dataDir, 'run', 'work-rewired', 'p1', '--live'], io, opts)).rejects.toMatchObject({ code: 'LIVE_DISABLED' });
    expect(await runCli(['--data', dataDir, 'run', 'work-rewired', 'p1', '--simulate', '--json'], io, opts)).toBe(0);
    expect(await runCli(['--data', dataDir, 'jobs', 'list', 'work-rewired'], io, opts)).toBe(0);
    expect(out.join('\n')).toContain('QUEUED');
    expect(await runCli(['--data', dataDir, 'bogus'], io, opts)).toBe(2);
    expect(await runCli(['--data', dataDir, 'doctor', '--json'], io, opts)).toBeTypeOf('number');
    const doctor = JSON.parse(out.filter((l) => l.startsWith('[{')).pop()!);
    expect(doctor.find((c: { check: string }) => c.check === 'live publishing').detail).toBe('DISABLED');
  });

  it('A1-T16-05 MCP: only read/proposal tools; no approve/publish; proposals stay PROPOSED; production-only runs', async () => {
    const { svc: ownerSvc, dataDir } = newService();
    const owner = ownerSvc.ownerPrincipal();
    seedTwoChannels(ownerSvc, owner);
    ownerSvc.close();
    expect(() => buildMcp(new AppService({ dataDir, withOwnerAuthority: true }))).toThrow(/without owner authority/);
    const svc = new AppService({ dataDir, withOwnerAuthority: false });
    closers.push(() => svc.close());
    const server = buildMcp(svc);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 't', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    closers.push(() => client.close());
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual([...MCP_TOOLS].sort());
    // A5: exactly the four read/propose publishing tools may contain "publish"; any other match is a violation.
    const allowed = new Set<string>(MCP_PUBLISHING_READ_PROPOSE);
    for (const f of FORBIDDEN_MCP_CAPABILITIES) expect(tools.some((t) => t === f || t.startsWith(`${f}.`) || (!allowed.has(t) && /approve|publish|secret|budget|revoke|emergency/.test(t)) || /approve|secret|budget|revoke|emergency|dispatch|credential|playback/.test(t))).toBe(false);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      return { isError: !!r.isError, v: JSON.parse((r.content as Array<{ text: string }>)[0]!.text) };
    };
    expect((await call('channels.list', {})).v.length).toBe(2);
    const prop = await call('plan.propose', { channelId: 'work-rewired', planId: 'mcp-plan', body: fixturePlan({ timezone: 'America/New_York', start: '2026-12-10', days: 1, platforms: ['youtube'], pillar: 'free-local-ai', topicPrefix: 'x' }) });
    expect(prop.isError).toBe(false);
    expect(prop.v.status).toBe('PROPOSED');
    const run = await call('production.request_simulation', { channelId: 'work-rewired', planId: 'mcp-plan' });
    expect(run.isError).toBe(false);
    expect(run.v.includePublish).toBe(false);
    expect(run.v.jobs.map((j: { kind: string }) => j.kind)).not.toContain('publish');
    const wrongCh = await call('jobs.status', { channelId: 'does-not-exist' });
    expect(wrongCh.isError).toBe(true);
    expect(wrongCh.v.error.code).toBe('NOT_FOUND');
    const unknownTool = await client.callTool({ name: 'plan.approve', arguments: {} }).catch((e) => ({ isError: true, e }));
    expect((unknownTool as { isError?: boolean }).isError).toBe(true);
    // Approval cannot be obtained via MCP even if a principal is forged at the service level.
    expect(() => svc.approvePlan({ kind: 'owner', id: 'forged' } as never, WS, 'work-rewired', 'mcp-plan', 1)).toThrow();
  });
});
