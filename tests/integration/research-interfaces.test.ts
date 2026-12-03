import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildHttp } from '@wr/server';
import { runCli } from '@wr/cli';
import { buildMcp } from '@wr/mcp';
import { AppService } from '@wr/service';
import { A3ResearchExportSchema } from '@wr/contracts';
import { FX_CHANNELS_CSV, FX_EVIDENCE_CSV, FX_PROFILE_A, fxCandidate, tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const A = 'work-rewired';
const PORT = 4498;
const H = { host: `127.0.0.1:${PORT}` };
const O = { ...H, origin: `http://127.0.0.1:${PORT}` };
const LOGIN = 'login-token-for-tests-0123456789';
const closers: Array<() => unknown> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

describe('A2-T18 research interfaces (CLI, MCP, HTTP) share one service', () => {
  it('A2-T18-CLI owner workflow: profile → import preview/commit --wait → propose → score → export --out', async () => {
    const dataDir = tmpDir('wr-rcli-');
    const work = tmpDir('wr-rcli-files-');
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(`ERR ${s}`) };
    const cli = (...a: string[]) => runCli(['--data', dataDir, ...a, '--json'], io);
    const last = () => JSON.parse(out[out.length - 1]!).data ?? JSON.parse(out[out.length - 1]!);
    expect(await cli('channel', 'create-sample')).toBe(0);
    fs.writeFileSync(path.join(work, 'profile.json'), JSON.stringify({ body: FX_PROFILE_A, dataClass: 'FIXTURE' }));
    expect(await cli('research', 'profile', 'set', A, '--file', path.join(work, 'profile.json'))).toBe(0);
    fs.writeFileSync(path.join(work, 'ev.csv'), FX_EVIDENCE_CSV);
    expect(await cli('research', 'import', 'preview', A, '--schema', 'wr.evidence/1', '--source', 'manual', '--file', path.join(work, 'ev.csv'), '--policy', 'VALID_ROWS_ONLY')).toBe(0);
    const pv = last();
    const importId = (pv.receipt ?? pv).importId as string;
    expect(importId).toMatch(/^imp-/);
    expect(await cli('research', 'import', 'commit', A, importId, '--wait')).toBe(0);
    expect(last().state).toBe('SUCCEEDED');
    fs.writeFileSync(path.join(work, 'ch.csv'), FX_CHANNELS_CSV);
    expect(await cli('research', 'import', 'preview', A, '--schema', 'wr.youtube-channels/1', '--source', 'youtube', '--file', path.join(work, 'ch.csv'))).toBe(0);
    // Unknown subcommand → usage error, not a crash.
    await expect(cli('research', 'frobnicate', A)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    // Evidence ids come from the registry; a candidate may cite only those.
    expect(await cli('research', 'evidence', 'list', A)).toBe(0);
    const evIds = (last().items as Array<{ evidenceId: string }>).map((e) => e.evidenceId);
    expect(evIds.length).toBeGreaterThan(0);
    fs.writeFileSync(path.join(work, 'cand.json'), JSON.stringify({ candidateId: 'cli-cand', body: fxCandidate({ evidenceIds: evIds.slice(0, 2) }) }));
    expect(await cli('research', 'topics', 'propose', A, '--file', path.join(work, 'cand.json'))).toBe(0);
    expect(await cli('research', 'topics', 'score', A, '--wait')).toBe(0);
    expect(await cli('research', 'topics', 'list', A)).toBe(0);
    expect(last().items[0].score).not.toBeNull();
    const exportDir = path.join(work, 'export');
    expect(await cli('research', 'export', A, '--wait', '--out', exportDir)).toBe(0);
    const ex = JSON.parse(fs.readFileSync(path.join(exportDir, 'A3_RESEARCH_EXPORT.json'), 'utf8'));
    expect(A3ResearchExportSchema.safeParse(ex).success).toBe(true);
    expect(ex.dataClass).toBe('FIXTURE');
    for (const f of ['A3_RESEARCH_EXPORT.csv', 'A3_RESEARCH_EXPORT.md']) expect(fs.existsSync(path.join(exportDir, f))).toBe(true);
    // Collect without public-read is BLOCKED (exit 4) or refused; never a network call.
    const rc = await cli('research', 'collect', A, '--hn', 'local ai', '--wait').catch((e) => e.code);
    expect([4, 'SOURCE_BLOCKED', 'NETWORK_BLOCKED']).toContain(rc);
  });

  it('A2-T18-MCP research tools: read/list/propose only; owner actions absent and refused; outputs bounded', async () => {
    const { svc: ownerSvc, dataDir } = newService();
    const owner = ownerSvc.ownerPrincipal();
    seedTwoChannels(ownerSvc, owner);
    ownerSvc.research.setProfile(owner, WS, A, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
    const pv = ownerSvc.research.previewImport(owner, WS, A, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY', evidenceClass: 'OWNER_IMPORT' });
    ownerSvc.research.commitImport(owner, WS, A, pv.receipt.importId);
    for (let i = 0; i < 5; i++) {
      const c = ownerSvc.research.claim('t', 60_000);
      if (!c) break;
      await ownerSvc.research.execute(c, 't');
    }
    ownerSvc.close();
    const svc = new AppService({ dataDir, withOwnerAuthority: false });
    closers.push(() => svc.close());
    const server = buildMcp(svc);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 't', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    closers.push(() => client.close());
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const t of tools.filter((x) => x.startsWith('research.'))) expect(t).not.toMatch(/import|commit|review|collect|public|run|export|retry|cancel|profile/);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      return { isError: !!r.isError, v: JSON.parse((r.content as Array<{ text: string }>)[0]!.text) };
    };
    const st = await call('research.status', { channelId: A });
    expect(st.isError).toBe(false);
    expect(st.v.counts.evidence).toBeGreaterThan(0);
    const ev = await call('research.evidence.list', { channelId: A, limit: 1 });
    expect(ev.v.items.length).toBe(1);
    expect(ev.v.total).toBeGreaterThanOrEqual(1);
    const evId = ev.v.items[0].evidenceId as string;
    const bad = await call('research.candidate.propose', { channelId: A, candidateId: 'mcp-c', body: fxCandidate({ evidenceIds: ['ev-does-not-exist'] }) });
    expect(bad.isError).toBe(true);
    const ok = await call('research.candidate.propose', { channelId: A, candidateId: 'mcp-c', body: fxCandidate({ evidenceIds: [evId] }) });
    expect(ok.isError).toBe(false);
    expect(ok.v.revision).toBe(1);
    const got = await call('research.candidate.get', { channelId: A, candidateId: 'mcp-c' });
    expect(got.v.reviewStatus).toBe('UNREVIEWED');
    expect((await call('research.candidates.list', { channelId: A })).v.items.length).toBe(1);
    expect((await call('research.outliers.latest', { channelId: A })).v).toBeNull();
    // Cross-channel: evidence of channel A cannot be cited from channel B.
    const cross = await call('research.candidate.propose', { channelId: 'bep-nha-fixture', candidateId: 'x', body: fxCandidate({ evidenceIds: [evId] }) });
    expect(cross.isError).toBe(true);
    // Service-level owner actions refuse the MCP principal even if a tool existed.
    expect(() => svc.research.reviewCandidate({ kind: 'mcp', id: 'mcp' } as never, WS, A, { candidateId: 'mcp-c', revision: 1, status: 'OWNER_LIKED' })).toThrow();
    expect(() => svc.research.setPublicRead({ kind: 'mcp', id: 'mcp' } as never, WS, true)).toThrow();
    const unknown = await client.callTool({ name: 'research.import.commit', arguments: {} }).catch(() => ({ isError: true }));
    expect((unknown as { isError?: boolean }).isError).toBe(true);
  });

  it('A2-T18-HTTP research routes: session+CSRF required; preview/commit/status; bad schema → 400', async () => {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const app = await buildHttp(svc, { port: PORT, loginToken: LOGIN, controlToken: 'control-token-0123456789', dashboardDir: null });
    closers.push(() => svc.close(), () => app.close());
    const unauth = await app.inject({ method: 'GET', url: `/api/channels/${A}/research/status`, headers: H });
    expect(unauth.statusCode).toBe(401);
    const s = await app.inject({ method: 'POST', url: '/api/session', headers: O, payload: { loginToken: LOGIN } });
    const cookie = String(s.headers['set-cookie']).split(';')[0]!;
    const csrf = s.json().data.csrfToken as string;
    const W = { ...O, cookie, 'x-wr-csrf': csrf };
    const noCsrf = await app.inject({ method: 'PUT', url: `/api/channels/${A}/research/profile`, headers: { ...O, cookie }, payload: { body: FX_PROFILE_A, dataClass: 'FIXTURE' } });
    expect(noCsrf.statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: `/api/channels/${A}/research/profile`, headers: W, payload: { body: FX_PROFILE_A, dataClass: 'FIXTURE' } })).statusCode).toBe(200);
    const pv = await app.inject({ method: 'POST', url: `/api/channels/${A}/research/imports/preview`, headers: W, payload: { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY', evidenceClass: 'OWNER_IMPORT' } });
    expect(pv.statusCode).toBe(200);
    const importId = pv.json().data.receipt.importId as string;
    const cm = await app.inject({ method: 'POST', url: `/api/channels/${A}/research/imports/${importId}/commit`, headers: W, payload: {} });
    expect(cm.statusCode).toBe(200);
    const badSchema = await app.inject({ method: 'POST', url: `/api/channels/${A}/research/imports/preview`, headers: W, payload: { schemaId: 'wr.nope/9', sourceId: 'manual', content: 'a\n1' } });
    expect(badSchema.statusCode).toBe(400);
    const st = await app.inject({ method: 'GET', url: `/api/channels/${A}/research/status`, headers: { ...H, cookie } });
    expect(st.statusCode).toBe(200);
    expect(st.json().data.counts.imports).toBeGreaterThanOrEqual(1);
    const other = await app.inject({ method: 'GET', url: `/api/channels/no-such-ch/research/status`, headers: { ...H, cookie } });
    expect(other.statusCode).toBe(404);
  });
});
