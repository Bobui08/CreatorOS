// WR-01.A5 T04/T25: owner-only gates hold through service, CLI and MCP; MCP is read/propose only; CLI parity.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect, afterEach } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AppError, digest, type MasterRef } from '@wr/contracts';
import { FakeClock, agentPrincipal, mcpPrincipal, workerPrincipal } from '@wr/core';
import { AppService } from '@wr/service';
import { buildManifest, type ChannelPolicy } from '@wr/publishing';
import { buildMcp } from '@wr/mcp';
import { buildHttp } from '@wr/server';
import { runCli } from '@wr/cli';
import { rmDir, tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const closers: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});
const CH = 'work-rewired';
const POLICY: ChannelPolicy = {
  workspaceId: WS, channelId: CH, locale: 'en-US', timezone: 'America/New_York', youtube: { categoryId: '28', defaultTags: ['local ai'] }, facebook: { pageId: '100000000000001' }, tiktok: { defaultHashtags: ['#localai'] },
  allowedUrlHosts: [], affiliateDisclosureText: 'As an affiliate I may earn from qualifying purchases.', syntheticDisclosureText: 'This video contains AI-generated media.', paidPromotionDisclosureText: 'Includes paid promotion.',
};
const MASTER: MasterRef = { contentId: 'c-a5-iface', revision: 1, sha256: createHash('sha256').update('iface').digest('hex'), bytes: 5, durationSec: 40, width: 1080, height: 1920, label: 'FIXTURE' };
function manifest() {
  const b = buildManifest(MASTER, POLICY, { kind: 'FIXTURE', title: 'Summarize a PDF offline', hook: 'Summarize a PDF offline', beats: ['One step.'], cta: 'Follow.', claims: [{ text: 'Runs offline', sourceIds: ['s1'] }], affiliate: null, paidPromotion: false, syntheticMedia: true, madeForKids: false }, {
    youtube: { scheduleUtc: '2026-12-08T23:00:00Z' }, tiktok: { scheduleUtc: '2026-12-08T23:00:00Z' },
  });
  expect(b.problems).toEqual([]);
  return b.manifest!;
}
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.code : String(e);
  }
  return 'NO_THROW';
};

describe('A5-T04/T25 publishing interfaces', () => {
  it('service: non-owner principals can read/propose but never approve, record playback, revoke, export or record manual posts', () => {
    const { svc, dataDir } = newService();
    closers.push(() => (svc.close(), rmDir(dataDir)));
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const PA = svc.publishingA5;
    PA.setPolicy(owner, WS, CH, POLICY);
    const m = manifest();
    for (const p of [agentPrincipal(), mcpPrincipal(), workerPrincipal('w')]) {
      expect(code(() => PA.setPolicy(p, WS, CH, POLICY))).toBe('FORBIDDEN');
      expect(code(() => PA.recordPlayback(p, WS, CH, MASTER.sha256, 'x'))).toBe('FORBIDDEN');
      expect(code(() => PA.approve(p, WS, CH, {} as never))).toBe('FORBIDDEN');
      expect(code(() => PA.revoke(p, WS, CH, 'ra-x', 'x'))).toBe('FORBIDDEN');
      expect(code(() => PA.manualExport(p, WS, CH, 'a'.repeat(64), dataDir))).toBe('FORBIDDEN');
      expect(code(() => PA.recordManual(p, WS, CH, 'pi-x', {}))).toBe('FORBIDDEN');
    }
    const prop = PA.proposeManifest(agentPrincipal(), WS, CH, m);
    expect(prop).toMatchObject({ digest: digest(m), problems: [], proposedBy: 'agent' });
    expect(code(() => PA.proposeManifest(agentPrincipal(), WS, 'bep-nha-fixture', m))).toBe('SCOPE_VIOLATION');
    expect(PA.queue(agentPrincipal(), WS, CH)).toMatchObject({ LIVE_PUBLISHING_READY: 'NO', A5_SECURITY_GATE: 'HOLD', intents: [] });
    expect(PA.playbackStatus(agentPrincipal(), WS, CH, MASTER.sha256).humanPlayback).toBe('PENDING_OWNER');
    // no spool directory is created just by using read/propose interfaces
    expect(fs.existsSync(path.join(dataDir, 'publisher-spool'))).toBe(false);
  });

  it('MCP: only the four read/propose publishing tools exist; proposals are recorded as mcp; approve is not a tool', async () => {
    const dataDir = tmpDir();
    closers.push(() => rmDir(dataDir));
    const o = new AppService({ dataDir, withOwnerAuthority: true });
    seedTwoChannels(o, o.ownerPrincipal());
    o.publishingA5.setPolicy(o.ownerPrincipal(), WS, CH, POLICY);
    o.close();
    const svc = new AppService({ dataDir, withOwnerAuthority: false });
    closers.push(() => svc.close());
    const server = buildMcp(svc);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 't', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    closers.push(() => client.close());
    const tools = (await client.listTools()).tools.map((t) => t.name).filter((t) => t.startsWith('publish'));
    expect(tools.sort()).toEqual(['publishing.capabilities', 'publishing.manifest.propose', 'publishing.manifests.list', 'publishing.queue']);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      return { isError: !!r.isError, text: (r.content as Array<{ text: string }>)[0]!.text };
    };
    const caps = JSON.parse((await call('publishing.capabilities', {})).text);
    expect(caps).toMatchObject({ LIVE_PUBLISHING_READY: 'NO', livePublishing: false, TIKTOK: 'MANUAL_REQUIRED' });
    expect(JSON.stringify(caps)).not.toMatch(/seal|token|secret/i);
    const prop = JSON.parse((await call('publishing.manifest.propose', { channelId: CH, manifest: manifest() })).text);
    expect(prop.proposedBy).toBe('mcp');
    const denied = await client.callTool({ name: 'publishing.approve', arguments: {} }).catch((e: Error) => ({ isError: true, content: [{ text: e.message }] }));
    expect(denied.isError).toBe(true);
  });

  it('CLI parity: policy, manifest, playback, approve, queue, dry-run (never dispatches), manual export, revoke', async () => {
    const dataDir = tmpDir();
    const work = tmpDir('wr-a5-cli-');
    closers.push(() => (rmDir(dataDir), rmDir(work)));
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(`ERR ${s}`) };
    const last = () => JSON.parse(out[out.length - 1]!);
    // fixed test clock: the fixture schedules 2026-12-08T23:00Z, so the CLI must run before it (the guard itself stays real)
    const clock = new FakeClock('2026-12-08T12:00:00Z');
    const cli = (...args: string[]) => runCli(['--data', dataDir, ...args, '--json'], io, { clock });
    expect(await cli('channel', 'create-sample')).toBe(0);
    expect(await cli('plan', 'propose', CH, 'p1', '--fixture', '--start', '2026-12-08', '--days', '2')).toBe(0);
    expect(await cli('plan', 'approve', CH, 'p1', '1')).toBe(0);
    expect(last().createdAt).toBe('2026-12-08T12:00:00.000Z'); // the CLI runs on the injected test clock
    const planAuthId = last().id as string;
    fs.writeFileSync(path.join(work, 'policy.json'), JSON.stringify(POLICY));
    expect(await cli('publish', 'policy', CH, 'set', '--file', path.join(work, 'policy.json'))).toBe(0);
    const m = manifest();
    fs.writeFileSync(path.join(work, 'manifest.json'), JSON.stringify(m));
    expect(await cli('publish', 'manifest', CH, '--file', path.join(work, 'manifest.json'))).toBe(0);
    expect(last().problems).toEqual([]);
    expect(await cli('publish', 'capabilities')).toBe(0);
    expect(last().LIVE_PUBLISHING_READY).toBe('NO');
    expect(await cli('publish', 'playback-status', CH, MASTER.sha256)).toBe(0);
    expect(last().humanPlayback).toBe('PENDING_OWNER');
    expect(await cli('publish', 'playback', CH, MASTER.sha256, '--statement', 'FIXTURE: owner reviewed the fixture master (test only)')).toBe(0);
    const pbDigest = digest(last());
    const yt = m.destinations.find((d) => d.meta.platform === 'youtube')!;
    const sc = {
      workspaceId: WS, channelId: CH, contentId: MASTER.contentId, contentRevision: 1, destination: 'youtube', accountId: 'wr-yt', destinationExternalId: 'UCfixtureWorkRewired00001', masterSha256: MASTER.sha256, masterBytes: MASTER.bytes,
      metadataDigest: yt.metaDigest, manifestDigest: digest(m), rightsDigest: 'd'.repeat(64), disclosure: m.disclosure, scheduleUtc: '2026-12-08T23:00:00Z', timezone: 'America/New_York', planAuthorizationId: planAuthId,
      humanPlaybackDigest: pbDigest, approvalScope: 'SINGLE_POST', mode: 'FIXTURE',
    };
    fs.writeFileSync(path.join(work, 'scope.json'), JSON.stringify(sc));
    expect(await cli('publish', 'approve', CH, '--file', path.join(work, 'scope.json'), '--ttl-hours', '24')).toBe(0);
    const approvalId = last().id as string;
    fs.writeFileSync(path.join(work, 'live.json'), JSON.stringify({ ...sc, mode: 'LIVE' }));
    await expect(cli('publish', 'approve', CH, '--file', path.join(work, 'live.json'))).rejects.toMatchObject({ code: 'LIVE_DISABLED' });
    expect(await cli('publish', 'dry-run', CH, approvalId)).toBe(0);
    const dry = last();
    expect(dry).toMatchObject({ dryRun: true, wouldDispatch: false });
    expect(dry.problems).toEqual(expect.arrayContaining(['LIVE_PUBLISHING_DISABLED_IN_A5', expect.stringMatching(/^RIGHTS:/)]));
    expect(dry.prepared.requests.length).toBeGreaterThan(0);
    expect(JSON.stringify(dry)).not.toMatch(/Bearer|access_token/);
    expect(await cli('publish', 'queue', CH)).toBe(0);
    expect(last().approvals).toHaveLength(1);
    expect(await cli('publish', 'manual-export', CH, digest(m), '--out', path.join(work, 'manual'))).toBe(0);
    expect(last().status).toMatch(/MANUAL_REQUIRED/);
    expect(await cli('publish', 'revoke', CH, approvalId, '--reason', 'test')).toBe(0);
    expect(await cli('publish', 'queue', CH)).toBe(0);
    expect(last().approvals[0].revoked).toBe(true);
  });

  it('HTTP (T07): publishing reads need a session; owner revoke needs session + CSRF + Origin; other channel is refused', async () => {
    const { svc } = newService();
    const PORT = 4498;
    const H = { host: `127.0.0.1:${PORT}` };
    const O = { ...H, origin: `http://127.0.0.1:${PORT}` };
    const LOGIN = 'login-token-for-tests-0123456789';
    const app = await buildHttp(svc, { port: PORT, loginToken: LOGIN, controlToken: 'control-token-0123456789', dashboardDir: null });
    closers.push(() => svc.close(), () => app.close());
    seedTwoChannels(svc, svc.ownerPrincipal());
    const url = `/api/channels/${CH}/publishing/approvals/ra-x/revoke`;
    expect((await app.inject({ method: 'GET', url: '/api/publishing/capabilities', headers: H })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: `/api/channels/${CH}/publishing/queue`, headers: H })).statusCode).toBe(401);
    const s = await app.inject({ method: 'POST', url: '/api/session', headers: O, payload: { loginToken: LOGIN } });
    const cookie = String(s.headers['set-cookie']).split(';')[0]!;
    const csrf = s.json().data.csrfToken as string;
    const caps = await app.inject({ method: 'GET', url: '/api/publishing/capabilities', headers: { ...H, cookie } });
    expect(caps.statusCode).toBe(200);
    expect(caps.json().data.LIVE_PUBLISHING_READY).toBe('NO');
    expect(JSON.stringify(caps.json())).not.toMatch(/seal|access_token|Bearer/i);
    const noCsrf = await app.inject({ method: 'POST', url, headers: { ...O, cookie }, payload: { reason: 'x' } });
    expect(noCsrf.statusCode).toBe(403);
    const evil = await app.inject({ method: 'POST', url, headers: { ...H, origin: 'http://evil.example', cookie, 'x-wr-csrf': csrf }, payload: { reason: 'x' } });
    expect(evil.statusCode).toBe(403);
    const noSession = await app.inject({ method: 'POST', url, headers: { ...O, 'x-wr-csrf': csrf }, payload: { reason: 'x' } });
    expect(noSession.statusCode).toBe(401);
    const extra = await app.inject({ method: 'POST', url, headers: { ...O, cookie, 'x-wr-csrf': csrf }, payload: { reason: 'x', actor: 'owner' } });
    expect(extra.statusCode).toBe(400);
    const missing = await app.inject({ method: 'POST', url, headers: { ...O, cookie, 'x-wr-csrf': csrf }, payload: { reason: 'x' } });
    expect(missing.statusCode).toBe(404);
    const otherWs = await app.inject({ method: 'GET', url: '/api/channels/no-such-channel/publishing/queue', headers: { ...H, cookie } });
    expect(otherWs.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('review P2-2/P2-3/P2-8: approve and manual export need a manifest that passes the CURRENT policy and a scope that matches it; re-set policy wins', () => {
    const { svc, dataDir } = newService();
    closers.push(() => (svc.close(), rmDir(dataDir)));
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const PA = svc.publishingA5;
    const m = manifest();
    // proposed before any policy exists -> stored with CHANNEL_POLICY_NOT_SET; owner cannot approve or export it
    expect(PA.proposeManifest(agentPrincipal(), WS, CH, m).problems).toEqual(['CHANNEL_POLICY_NOT_SET']);
    const yt = m.destinations.find((d) => d.meta.platform === 'youtube')!;
    const sc = {
      workspaceId: WS, channelId: CH, contentId: MASTER.contentId, contentRevision: 1, destination: 'youtube', accountId: 'wr-yt', destinationExternalId: 'UCfixtureWorkRewired00001', masterSha256: MASTER.sha256, masterBytes: MASTER.bytes,
      metadataDigest: yt.metaDigest, manifestDigest: digest(m), rightsDigest: 'd'.repeat(64), disclosure: m.disclosure, scheduleUtc: '2026-12-08T23:00:00Z', timezone: 'America/New_York', planAuthorizationId: 'pa-x',
      humanPlaybackDigest: 'a'.repeat(64), approvalScope: 'SINGLE_POST', mode: 'FIXTURE',
    } as const;
    const msg = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return (e as Error).message;
      }
      return 'NO_THROW';
    };
    expect(msg(() => PA.approve(owner, WS, CH, sc as never))).toMatch(/MANIFEST_HAS_PROBLEMS: CHANNEL_POLICY_NOT_SET/);
    expect(msg(() => PA.manualExport(owner, WS, CH, digest(m), path.join(dataDir, 'x')))).toMatch(/MANIFEST_HAS_PROBLEMS/);
    PA.setPolicy(owner, WS, CH, POLICY);
    expect(msg(() => PA.approve(owner, WS, CH, { ...sc, masterBytes: 999 } as never))).toMatch(/SCOPE_DOES_NOT_MATCH_MANIFEST: MASTER/);
    expect(msg(() => PA.approve(owner, WS, CH, { ...sc, scheduleUtc: '2026-12-09T23:00:00Z' } as never))).toMatch(/SCOPE_DOES_NOT_MATCH_MANIFEST: SCHEDULE/);
    expect(msg(() => PA.approve(owner, WS, CH, { ...sc, metadataDigest: 'b'.repeat(64) } as never))).toMatch(/METADATA_DIGEST/);
    const fb = m.destinations.find((d) => d.meta.platform === 'facebook');
    if (fb) expect(msg(() => PA.approve(owner, WS, CH, { ...sc, destination: 'facebook', accountId: 'wr-fb', metadataDigest: fb.metaDigest, scheduleUtc: null } as never))).toMatch(/FACEBOOK_IMMEDIATE_PUBLIC_NOT_ALLOWED_IN_A5/);
    // P2-3: A -> B -> A must make A current again
    const loose = { ...POLICY, allowedUrlHosts: ['example.com'] };
    PA.setPolicy(owner, WS, CH, loose);
    expect(PA.policy(owner, WS, CH)).toEqual(loose);
    PA.setPolicy(owner, WS, CH, POLICY);
    expect(PA.policy(owner, WS, CH)).toEqual(POLICY);
  });
});
