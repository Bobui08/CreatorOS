import fs from 'node:fs';
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import { z } from 'zod';
import { AppError, toApiError, ChannelInputSchema, BrandProfileSchema, Id, redact } from '@wr/contracts';
import { OwnerAuthority, correlationId, type Principal } from '@wr/core';
import { fixturePlan } from '@wr/planner';
import { resolveForRead } from '@wr/storage';
import type { AppService } from '@wr/service';

export interface HttpOptions {
  port: number;
  loginToken: string;
  controlToken: string;
  dashboardDir: string | null;
  onShutdown?: () => void;
  sessionTtlMs?: number;
}

interface Session {
  id: string;
  csrf: string;
  principal: Principal;
  expiresAt: number;
}

const STATUS: Record<string, number> = {
  VALIDATION_FAILED: 400, UNAUTHENTICATED: 401, CSRF_FAILED: 403, ORIGIN_REJECTED: 403, FORBIDDEN: 403, SCOPE_VIOLATION: 403, NOT_FOUND: 404, CONFLICT: 409,
  ILLEGAL_TRANSITION: 409, STALE_FENCE: 409, VERSION_MISMATCH: 409, APPROVAL_REQUIRED: 409, GATE_BLOCKED: 409, EMERGENCY_STOP: 423, PAUSED: 423, LIVE_DISABLED: 403,
  COST_NOT_AUTHORIZED: 402, PATH_ESCAPE: 400, TRANSFER_REJECTED: 409, HOST_INACTIVE: 409, RECONCILE_REQUIRED: 409, NOT_IMPLEMENTED: 501,
  SOURCE_BLOCKED: 403, NETWORK_BLOCKED: 403, RATE_LIMITED: 429, SOURCE_UNAVAILABLE: 503,
};
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Loopback HTTP facade over the AppService (spec §12.4). Owner session via HttpOnly SameSite=Strict cookie obtained with
 * the per-start login token; every mutation needs the session, an `x-wr-csrf` header, an allowed Origin and Host.
 * No CORS headers are ever sent. All writes go through AppService (no DB access here).
 */
export async function buildHttp(svc: AppService, o: HttpOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: false });
  await app.register(cookie);
  const sessions = new Map<string, Session>();
  const ttl = o.sessionTtlMs ?? 12 * 3600_000;
  const hosts = new Set([`127.0.0.1:${o.port}`, `localhost:${o.port}`]);
  const origins = new Set([`http://127.0.0.1:${o.port}`, `http://localhost:${o.port}`]);
  const ws = svc.workspaceId;

  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('X-Frame-Options', 'DENY').header('Referrer-Policy', 'no-referrer')
      .header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    // DNS-rebinding defence: only loopback Host headers.
    if (!hosts.has(String(req.headers.host ?? ''))) throw new AppError('ORIGIN_REJECTED', 'Host header not allowed');
  });

  const corr = (req: FastifyRequest) => (req as FastifyRequest & { corr?: string }).corr ?? correlationId();
  app.setErrorHandler((err, req, reply) => {
    const c = corr(req);
    if (err instanceof AppError) return reply.status(STATUS[err.code] ?? 400).send({ error: err.toApi(c) });
    if (err instanceof z.ZodError) return reply.status(400).send({ error: { code: 'VALIDATION_FAILED', message: 'request validation failed', retryable: false, correlationId: c, evidenceId: null, state: null, details: err.issues.slice(0, 10).map((i) => redact(`${i.path.join('.')}: ${i.message}`)) } });
    const fe = err as { statusCode?: number; message?: string };
    if (fe.statusCode && fe.statusCode < 500) return reply.status(fe.statusCode).send({ error: { code: 'VALIDATION_FAILED', message: redact(String(fe.message)).slice(0, 300), retryable: false, correlationId: c, evidenceId: null, state: null } });
    return reply.status(500).send({ error: toApiError(err, c) });
  });

  function session(req: FastifyRequest): Session {
    const sid = req.cookies?.wr_session;
    const s = sid ? sessions.get(sid) : undefined;
    if (!s || s.expiresAt < Date.now()) throw new AppError('UNAUTHENTICATED', 'owner session required');
    return s;
  }
  function mutation(req: FastifyRequest): Principal {
    const origin = String(req.headers.origin ?? '');
    if (!origins.has(origin)) throw new AppError('ORIGIN_REJECTED', 'Origin not allowed for state-changing requests');
    const s = session(req);
    const tok = String(req.headers['x-wr-csrf'] ?? '');
    if (!tok || !safeEq(tok, s.csrf)) throw new AppError('CSRF_FAILED', 'missing or invalid CSRF token');
    return s.principal;
  }
  const reader = (req: FastifyRequest) => session(req).principal;
  const chParam = (req: FastifyRequest) => Id.parse((req.params as Record<string, string>).ch);
  const ok = (reply: FastifyReply, data: unknown) => reply.send({ data });

  // ---- public ----
  app.get('/api/health', async (_req, reply) => ok(reply, svc.health()));
  app.post('/api/session', async (req, reply) => {
    const origin = String(req.headers.origin ?? '');
    if (!origins.has(origin)) throw new AppError('ORIGIN_REJECTED', 'Origin not allowed');
    const body = z.object({ loginToken: z.string().min(10).max(200) }).strict().parse(req.body);
    if (!safeEq(body.loginToken, o.loginToken)) throw new AppError('UNAUTHENTICATED', 'invalid login token');
    const id = OwnerAuthority.token();
    const s: Session = { id, csrf: OwnerAuthority.token(), principal: svc.ownerPrincipal(`http-${id.slice(0, 8)}`), expiresAt: Date.now() + ttl };
    sessions.set(id, s);
    reply.setCookie('wr_session', id, { httpOnly: true, sameSite: 'strict', path: '/', secure: false, maxAge: Math.floor(ttl / 1000) });
    return ok(reply, { csrfToken: s.csrf, expiresAt: new Date(s.expiresAt).toISOString() });
  });
  app.get('/api/session', async (req, reply) => {
    try {
      const s = session(req);
      return ok(reply, { authenticated: true, csrfToken: s.csrf });
    } catch {
      return ok(reply, { authenticated: false });
    }
  });
  app.post('/api/session/logout', async (req, reply) => {
    mutation(req);
    sessions.delete(String(req.cookies.wr_session));
    reply.clearCookie('wr_session', { path: '/' });
    return ok(reply, { loggedOut: true });
  });
  /** Local control channel for `wr stop` (control token file in the data dir; same trust as the owner key). */
  app.post('/api/control/shutdown', async (req, reply) => {
    const tok = String(req.headers['x-wr-control'] ?? '');
    if (!tok || !safeEq(tok, o.controlToken)) throw new AppError('FORBIDDEN', 'control token required');
    setTimeout(() => o.onShutdown?.(), 50);
    return ok(reply, { stopping: true });
  });

  // ---- reads (owner session) ----
  app.get('/api/overview', async (req, reply) => ok(reply, svc.overview(reader(req), ws)));
  app.get('/api/channels', async (req, reply) => ok(reply, svc.listChannels(reader(req), ws)));
  app.get('/api/channels/:ch', async (req, reply) => ok(reply, svc.getChannel(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/calendar', async (req, reply) => ok(reply, svc.calendar(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/plans', async (req, reply) => ok(reply, svc.listPlans(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/authorizations', async (req, reply) => ok(reply, svc.listAuthorizations(reader(req), ws, chParam(req)).map((a) => ({ ...a, seal: `${a.seal.slice(0, 8)}…` }))));
  app.get('/api/channels/:ch/jobs', async (req, reply) => {
    const q = z.object({ state: z.string().max(32).optional(), runId: Id.optional() }).parse(req.query);
    return ok(reply, svc.listJobs(reader(req), ws, chParam(req), q));
  });
  app.get('/api/channels/:ch/jobs/:id', async (req, reply) => ok(reply, svc.jobDetail(reader(req), ws, chParam(req), Id.parse((req.params as Record<string, string>).id))));
  app.get('/api/channels/:ch/intents', async (req, reply) => ok(reply, svc.listIntents(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/runs/:runId/preview', async (req, reply) => ok(reply, svc.publishPreview(reader(req), ws, chParam(req), Id.parse((req.params as Record<string, string>).runId))));
  app.get('/api/channels/:ch/analytics', async (req, reply) => ok(reply, svc.analytics(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/analytics/youtube', async (req, reply) => ok(reply, svc.youtubeAnalytics(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/youtube/connections', async (req, reply) => ok(reply, svc.youtubeConnections(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/analytics/learning', async (req, reply) => ok(reply, svc.youtubeLearning(reader(req), ws, chParam(req))));
  app.get('/api/agents', async (req, reply) => ok(reply, svc.agentStatus(reader(req), ws)));
  app.get('/api/audit', async (req, reply) => ok(reply, svc.auditLog(reader(req), ws, 200)));
  app.get('/api/budget', async (req, reply) => ok(reply, svc.budget(reader(req), ws)));
  app.get('/api/settings', async (req, reply) => {
    reader(req);
    return ok(reply, { mode: 'SIMULATION', livePublishing: false, liveAgents: false, budgetUsd: 0, dataDir: redact(svc.dataDir), workspaceId: ws, port: o.port, manualStartOnly: true, osScheduler: 'NOT_INSTALLED (A1)', host: svc.health().host });
  });

  // ---- mutations (owner session + CSRF + Origin) ----
  app.post('/api/channels', async (req, reply) => {
    const p = mutation(req);
    const b = z.object({ channel: ChannelInputSchema, brand: BrandProfileSchema, accounts: z.array(z.object({ id: Id, platform: z.enum(['youtube', 'facebook', 'tiktok']), displayName: z.string().min(1).max(120) }).strict()).max(6).default([]) }).strict().parse(req.body);
    return ok(reply, svc.createChannel(p, ws, b.channel, b.brand, b.accounts));
  });
  app.patch('/api/channels/:ch', async (req, reply) => ok(reply, svc.editChannel(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/pause', async (req, reply) => {
    const p = mutation(req);
    const b = z.object({ paused: z.boolean() }).strict().parse(req.body);
    svc.pauseChannel(p, ws, chParam(req), b.paused);
    return ok(reply, svc.getChannel(p, ws, chParam(req)));
  });
  app.post('/api/channels/:ch/plans', async (req, reply) => {
    const p = mutation(req);
    const b = z.object({ planId: Id, body: z.unknown() }).strict().parse(req.body);
    return ok(reply, svc.proposePlan(p, ws, chParam(req), b.planId, b.body));
  });
  /** Convenience for the dashboard: a deterministic FIXTURE plan for this channel (no AI planner in A1). */
  app.post('/api/channels/:ch/plans/fixture', async (req, reply) => {
    const p = mutation(req);
    const b = z.object({ planId: Id, start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), days: z.number().int().min(1).max(31) }).strict().parse(req.body);
    const ch = svc.getChannel(p, ws, chParam(req));
    const platforms = [...new Set(ch.accounts.map((a) => a.platform))] as Array<'youtube' | 'facebook' | 'tiktok'>;
    if (!platforms.length) throw new AppError('VALIDATION_FAILED', 'channel has no accounts; add at least one (UNVERIFIED) account first');
    const body = fixturePlan({ timezone: ch.timezone, start: b.start, days: b.days, platforms, pillar: ch.brand.profile.pillars[0]!, topicPrefix: ch.name });
    return ok(reply, svc.proposePlan(p, ws, ch.id, b.planId, body));
  });
  app.post('/api/channels/:ch/plans/:planId/versions/:v/approve', async (req, reply) => {
    const prm = req.params as Record<string, string>;
    return ok(reply, svc.approvePlan(mutation(req), ws, chParam(req), Id.parse(prm.planId), z.coerce.number().int().positive().parse(prm.v)));
  });
  app.post('/api/channels/:ch/authorizations/:id/revoke', async (req, reply) => ok(reply, svc.revoke(mutation(req), ws, chParam(req), Id.parse((req.params as Record<string, string>).id))));
  app.post('/api/channels/:ch/runs', async (req, reply) => {
    const p = mutation(req);
    const b = z.object({ planId: Id, version: z.number().int().positive().optional(), slotId: Id.optional(), includePublish: z.boolean().optional(), live: z.literal(false).optional() }).strict().parse(req.body);
    return ok(reply, svc.startRun(p, ws, chParam(req), b));
  });
  app.post('/api/channels/:ch/jobs/:id/:action', async (req, reply) => {
    const prm = req.params as Record<string, string>;
    const action = z.enum(['pause', 'resume', 'retry', 'cancel', 'resolve-permission', 'mark-manual-done']).parse(prm.action);
    return ok(reply, svc.jobAction(mutation(req), ws, chParam(req), Id.parse(prm.id), action));
  });
  app.post('/api/channels/:ch/intents/:id/reconcile', async (req, reply) => ok(reply, svc.reconcile(mutation(req), ws, chParam(req), Id.parse((req.params as Record<string, string>).id))));
  app.post('/api/system/pause', async (req, reply) => ok(reply, svc.setPaused(mutation(req), z.object({ paused: z.boolean() }).strict().parse(req.body).paused)));
  app.post('/api/system/emergency-stop', async (req, reply) => {
    const p = mutation(req);
    const b = z.object({ on: z.boolean(), reason: z.string().max(300).optional() }).strict().parse(req.body);
    return ok(reply, svc.emergencyStop(p, b.on, b.reason));
  });
  app.post('/api/agents/discover', async (req, reply) => ok(reply, svc.agentStatus(mutation(req), ws, { discover: true })));

  // ---- WR-01.A2 market research (reads: session; mutations: session + CSRF + Origin; owner-only in the service) ----
  const R = svc.research;
  const asOfQ = z.object({ asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/).optional(), kind: z.string().max(32).optional(), sourceId: z.string().max(32).optional() }).strict();
  const idParam = (req: FastifyRequest, k = 'id') => Id.parse((req.params as Record<string, string>)[k]);
  app.get('/api/channels/:ch/research/status', async (req, reply) => ok(reply, R.status(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/research/profile', async (req, reply) => ok(reply, { profile: R.getProfile(reader(req), ws, chParam(req)), revisions: R.listProfileRevisions(reader(req), ws, chParam(req)) }));
  app.get('/api/channels/:ch/research/sources', async (req, reply) => ok(reply, { publicReadEnabled: R.publicReadEnabled(ws), sources: R.sources(reader(req), ws, chParam(req)) }));
  app.get('/api/channels/:ch/research/imports', async (req, reply) => ok(reply, R.listImports(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/research/imports/:id', async (req, reply) => ok(reply, R.getImport(reader(req), ws, chParam(req), idParam(req))));
  app.get('/api/channels/:ch/research/evidence', async (req, reply) => ok(reply, R.evidence(reader(req), ws, chParam(req), asOfQ.parse(req.query))));
  app.get('/api/channels/:ch/research/competitors', async (req, reply) => ok(reply, R.competitors(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/research/videos', async (req, reply) => {
    const q = z.object({ competitorId: z.string().regex(/^[A-Za-z0-9_-]{3,40}$/).optional() }).strict().parse(req.query);
    return ok(reply, R.videos(reader(req), ws, chParam(req), q.competitorId));
  });
  app.get('/api/channels/:ch/research/trends', async (req, reply) => ok(reply, R.trendSeries(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/research/runs', async (req, reply) => {
    const q = z.object({ kind: z.enum(['OUTLIERS', 'TRENDS', 'SCORE', 'EXPORT', 'COLLECT']).optional() }).strict().parse(req.query);
    return ok(reply, R.listRuns(reader(req), ws, chParam(req), q.kind));
  });
  app.get('/api/channels/:ch/research/runs/latest/:kind', async (req, reply) => ok(reply, R.latestRun(reader(req), ws, chParam(req), z.enum(['OUTLIERS', 'TRENDS', 'SCORE', 'EXPORT']).parse((req.params as Record<string, string>).kind))));
  app.get('/api/channels/:ch/research/runs/:id', async (req, reply) => ok(reply, R.getRun(reader(req), ws, chParam(req), idParam(req))));
  app.get('/api/channels/:ch/research/candidates', async (req, reply) => ok(reply, R.listCandidates(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/research/candidates/:id', async (req, reply) => {
    const p = reader(req);
    return ok(reply, { candidate: R.getCandidate(p, ws, chParam(req), idParam(req)), revisions: R.candidateRevisions(p, ws, chParam(req), idParam(req)) });
  });
  app.get('/api/channels/:ch/research/jobs', async (req, reply) => ok(reply, R.jobs(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/research/jobs/:id', async (req, reply) => ok(reply, R.job(reader(req), ws, chParam(req), idParam(req))));
  app.get('/api/channels/:ch/research/exports/:id', async (req, reply) => ok(reply, R.getExport(reader(req), ws, chParam(req), idParam(req))));
  app.put('/api/channels/:ch/research/profile', async (req, reply) => ok(reply, R.setProfile(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/research/imports/preview', { bodyLimit: 3 * 1024 * 1024 }, async (req, reply) => ok(reply, R.previewImport(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/research/imports/:id/commit', async (req, reply) => ok(reply, R.commitImport(mutation(req), ws, chParam(req), idParam(req))));
  app.post('/api/channels/:ch/research/runs', async (req, reply) => ok(reply, R.requestRun(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/research/collect', async (req, reply) => ok(reply, R.requestCollect(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/research/candidates', async (req, reply) => ok(reply, R.proposeCandidate(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/research/candidates/review', async (req, reply) => ok(reply, R.reviewCandidate(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/research/jobs/:id/:action', async (req, reply) => {
    const action = z.enum(['cancel', 'retry']).parse((req.params as Record<string, string>).action);
    return ok(reply, R.jobAction(mutation(req), ws, chParam(req), idParam(req), action));
  });
  app.post('/api/research/public-read', async (req, reply) => ok(reply, R.setPublicRead(mutation(req), ws, z.object({ enabled: z.boolean() }).strict().parse(req.body).enabled)));

  // ---- WR-01.A3 monthly planner (reads: session; mutations: session + CSRF + Origin; approve stays on /plans/.../approve) ----
  const P = svc.planner;
  app.get('/api/channels/:ch/planner/snapshots', async (req, reply) => ok(reply, P.listSnapshots(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/planner/snapshots/:id', async (req, reply) => {
    const r = P.getSnapshot(reader(req), ws, chParam(req), idParam(req));
    return ok(reply, { meta: r.meta, candidates: r.export.candidates.length, unresolved: r.export.unresolved });
  });
  app.post('/api/channels/:ch/planner/snapshots', async (req, reply) => ok(reply, P.createSnapshot(mutation(req), ws, chParam(req), z.object({ exportRunId: Id }).strict().parse(req.body).exportRunId)));
  app.post('/api/channels/:ch/planner/plans', async (req, reply) => ok(reply, await P.proposeMonthlyPlan(mutation(req), ws, chParam(req), req.body)));
  app.get('/api/channels/:ch/planner/plans/:planId/status', async (req, reply) => ok(reply, svc.planStatus(reader(req), ws, chParam(req), Id.parse((req.params as Record<string, string>).planId))));
  app.get('/api/channels/:ch/planner/plans/:planId/diff', async (req, reply) => {
    const q = z.object({ from: z.coerce.number().int().positive(), to: z.coerce.number().int().positive() }).strict().parse(req.query);
    return ok(reply, P.diff(reader(req), ws, chParam(req), Id.parse((req.params as Record<string, string>).planId), q.from, q.to));
  });
  app.post('/api/channels/:ch/planner/plans/:planId/versions/:v/reject', async (req, reply) => {
    const prm = req.params as Record<string, string>;
    const b = z.object({ reason: z.string().min(1).max(500) }).strict().parse(req.body);
    return ok(reply, P.rejectPlan(mutation(req), ws, chParam(req), Id.parse(prm.planId), z.coerce.number().int().positive().parse(prm.v), b.reason));
  });
  app.get('/api/channels/:ch/planner/strategy-usage', async (req, reply) => ok(reply, P.strategyUsage(reader(req), ws, chParam(req))));

  // ---- WR-01.A5 publishing core (FIXTURE only; reads: session; the only mutation here is owner revoke; approve stays CLI) ----
  const PA = svc.publishingA5;
  app.get('/api/publishing/capabilities', async (req, reply) => ok(reply, PA.capabilities(reader(req))));
  app.get('/api/channels/:ch/publishing/queue', async (req, reply) => ok(reply, PA.queue(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/publishing/manifests', async (req, reply) => ok(reply, PA.listManifests(reader(req), ws, chParam(req))));
  app.post('/api/channels/:ch/publishing/approvals/:id/revoke', async (req, reply) => {
    const p = mutation(req);
    const b = z.object({ reason: z.string().min(1).max(300) }).strict().parse(req.body);
    return ok(reply, PA.revoke(p, ws, chParam(req), idParam(req), b.reason));
  });

  // ---- WR-01.A4 production (reads: session; mutations: session + CSRF + Origin; owner-only in the service; nothing publishes) ----
  const PR = svc.production;
  app.get('/api/channels/:ch/production/requests', async (req, reply) => ok(reply, PR.listRequests(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/production/requests/:id', async (req, reply) => ok(reply, PR.status(reader(req), ws, chParam(req), idParam(req))));
  app.get('/api/channels/:ch/production/requests/:id/receipts', async (req, reply) => ok(reply, PR.receipts(reader(req), ws, chParam(req), idParam(req))));
  app.get('/api/channels/:ch/production/asset-receipts', async (req, reply) => ok(reply, PR.listAssetReceipts(reader(req), ws, chParam(req))));
  app.get('/api/channels/:ch/production/artifacts', async (req, reply) => {
    const q = z.object({ requestId: Id.optional() }).strict().parse(req.query);
    return ok(reply, PR.artifacts(reader(req), ws, chParam(req), q.requestId));
  });
  app.get('/api/channels/:ch/production/creative-profile', async (req, reply) => ok(reply, PR.creativeProfileView(reader(req), ws, chParam(req))));
  app.post('/api/channels/:ch/production/creative-profile', { bodyLimit: 64 * 1024 }, async (req, reply) => ok(reply, PR.setCreativeProfile(mutation(req), ws, chParam(req), req.body)));
  app.get('/api/production/doctor', async (req, reply) => ok(reply, await PR.doctor(reader(req))));
  /**
   * SAFE MEDIA ROUTE: authenticated session, channel-scoped lookup by artifact id (no path parameters), realpath
   * containment inside the media root, only the accepted render master, SHA-256 computed over the exact bytes served, single Range.
   */
  app.get('/api/channels/:ch/production/artifacts/:artifactId/media', async (req, reply) => {
    const m = PR.mediaFile(reader(req), ws, chParam(req), idParam(req, 'artifactId'));
    const buf = m.buf; // the exact bytes that were hashed (review M1)
    reply.header('Content-Type', m.contentType).header('Accept-Ranges', 'bytes').header('Cache-Control', 'private, no-store').header('X-Content-SHA256', m.sha256);
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, buf.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), buf.length - 1) : buf.length - 1;
      if (start > end || start >= buf.length) return reply.status(416).header('Content-Range', `bytes */${buf.length}`).send();
      return reply.status(206).header('Content-Range', `bytes ${start}-${end}/${buf.length}`).send(buf.subarray(start, end + 1));
    }
    return reply.send(buf);
  });
  app.post('/api/channels/:ch/production/requests', { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => ok(reply, PR.createRequest(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/production/requests/:id/:action', async (req, reply) => {
    const p = mutation(req);
    const action = z.enum(['start', 'cancel', 'retry', 'redo', 'human-review']).parse((req.params as Record<string, string>).action);
    const ch = chParam(req);
    const id = idParam(req);
    if (action === 'start') return ok(reply, PR.start(p, ws, ch, id));
    if (action === 'cancel') return ok(reply, PR.cancel(p, ws, ch, id));
    if (action === 'retry') return ok(reply, PR.retry(p, ws, ch, id));
    if (action === 'redo') return ok(reply, PR.redo(p, ws, ch, id, z.object({ stage: z.string().max(20) }).strict().parse(req.body).stage));
    const b = z.object({ artifactId: Id, verdict: z.enum(['PASS', 'FAIL']), notes: z.string().max(1000) }).strict().parse(req.body);
    return ok(reply, PR.recordHumanReview(p, ws, ch, id, b));
  });
  app.post('/api/channels/:ch/production/asset-receipts', async (req, reply) => ok(reply, PR.addAssetReceipt(mutation(req), ws, chParam(req), req.body)));
  app.post('/api/channels/:ch/production/pilot', async (req, reply) => ok(reply, PR.setPilotChannel(mutation(req), ws, chParam(req), z.object({ enabled: z.boolean() }).strict().parse(req.body).enabled)));

  // ---- dashboard static files (built SPA) ----
  app.get('/*', async (req, reply) => {
    if (!o.dashboardDir || !fs.existsSync(path.join(o.dashboardDir, 'index.html'))) return reply.type('text/plain').send('Dashboard not built. Run: pnpm build:dashboard');
    const rel = decodeURIComponent(String((req.params as Record<string, string>)['*'] ?? '')).replace(/^\/+/, '');
    let file = path.join(o.dashboardDir, 'index.html');
    if (rel && !rel.startsWith('api/')) {
      try {
        file = resolveForRead(o.dashboardDir, rel);
      } catch {
        file = path.join(o.dashboardDir, 'index.html');
      }
    }
    return reply.type(MIME[path.extname(file)] ?? 'application/octet-stream').send(fs.readFileSync(file));
  });
  return app;
}
