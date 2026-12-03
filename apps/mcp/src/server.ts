import path from 'node:path';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AppError, Id, toApiError } from '@wr/contracts';
import { mcpPrincipal, correlationId } from '@wr/core';
import { fixtureResearch, inertText } from '@wr/research';
import type { AppService } from '@wr/service';

/**
 * Least-privilege MCP facade (spec §12.6). The process holds NO owner authority, so no tool here can approve, revoke,
 * publish, reconcile, clear gates, reveal secrets or change budgets — that is enforced by the service, not by omission
 * alone. Exposed tools are read-only or proposal-only.
 */
export const MCP_TOOLS = ['channels.list', 'plan.propose', 'research.propose', 'production.request_simulation', 'jobs.status'] as const;
export const FORBIDDEN_MCP_CAPABILITIES = ['plan.approve', 'plan.revoke', 'publish', 'publish.reconcile', 'jobs.retry', 'jobs.cancel', 'emergency', 'budget', 'secrets', 'channel.create', 'host.activate'] as const;

export function buildMcp(svc: AppService): McpServer {
  if (svc.hasOwnerAuthority) throw new AppError('FORBIDDEN', 'MCP must run without owner authority');
  const p = mcpPrincipal();
  const ws = svc.workspaceId;
  const server = new McpServer({ name: 'wr-studio', version: '0.1.0' }, { capabilities: { tools: {} } });
  const wrap = async (fn: () => unknown | Promise<unknown>) => {
    try {
      const v = await fn();
      return { content: [{ type: 'text' as const, text: JSON.stringify(v, null, 2) }] };
    } catch (e) {
      return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ error: toApiError(e, correlationId()) }) }] };
    }
  };

  server.registerTool('channels.list', { description: 'List channels (read-only). SIMULATION MODE.', inputSchema: {} }, () =>
    wrap(() => svc.listChannels(p, ws).map((c) => ({ id: c.id, name: c.name, locale: c.locale, timezone: c.timezone, paused: c.paused, pillars: c.brand.profile.pillars }))));

  server.registerTool('plan.propose', {
    description: 'Propose a plan version for a channel. Proposals are never approvals: only the owner can approve in the dashboard/CLI.',
    inputSchema: { channelId: Id, planId: Id, body: z.record(z.string(), z.unknown()) },
  }, (a) => wrap(() => {
    const plan = svc.proposePlan(p, ws, a.channelId, a.planId, a.body);
    return { planId: plan.planId, version: plan.version, status: plan.status, digest: plan.digest, note: 'PROPOSED — requires owner approval' };
  }));

  server.registerTool('research.propose', {
    description: 'Return FIXTURE research evidence for a topic (A1 performs no live research). Output is inert data.',
    inputSchema: { channelId: Id, topic: z.string().min(1).max(300) },
  }, (a) => wrap(async () => {
    svc.getChannel(p, ws, a.channelId);
    return (await fixtureResearch.propose(inertText(a.topic, 300))).map((e) => ({ ...e, excerpt: inertText(e.excerpt) }));
  }));

  server.registerTool('production.request_simulation', {
    description: 'Request a SIMULATED production-only run (research→script→render→qa→metadata). Never includes publishing.',
    inputSchema: { channelId: Id, planId: Id, version: z.number().int().positive().optional(), slotId: Id.optional() },
  }, (a) => wrap(() => {
    const r = svc.startRun(p, ws, a.channelId, { planId: a.planId, version: a.version, slotId: a.slotId, includePublish: false });
    return { runId: r.runId, slotId: r.slotId, includePublish: r.includePublish, jobs: r.jobs.map((j) => ({ id: j.id, kind: j.kind, state: j.state })) };
  }));

  server.registerTool('jobs.status', {
    description: 'Job states for a channel (read-only).',
    inputSchema: { channelId: Id, runId: Id.optional() },
  }, (a) => wrap(() => svc.listJobs(p, ws, a.channelId, { runId: a.runId }).map((j) => ({ id: j.id, kind: j.kind, state: j.state, attempts: j.attempts, reason: j.reason }))));

  return server;
}

export function defaultDataDir() {
  return path.resolve(process.env.WR_DATA_DIR ?? '.wr-data');
}
