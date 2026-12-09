/**
 * WR-01.A7 S3/S4: reusable creative profile in the ORDINARY production path (per channel, traced by digest) and the
 * agent-facing bundle contract (rules + valid example) with diagnostics kept for rejected outputs. FIXTURE agents only.
 */
import { describe, expect, it } from 'vitest';
import { CREATIVE_BUNDLE_EXAMPLE, CREATIVE_BUNDLE_RULES, CreativeBundleSchema, CreativeProfileSchema, digest, ProductionRequestSchema } from '@wr/contracts';
import { agentPrincipal, FakeClock } from '@wr/core';
import { scope } from '@wr/storage';
import { AppService, invalidOutputDiagnostics, PRODUCTION_AGENT_PROMPT_VERSION, productionAgentInput } from '@wr/service';
import { FakeEngine, FixtureCreativeAgent, type CreativeAgent } from '@wr/production';
import { tmpDir } from '@wr/testing';
import { WS } from './helpers.ts';
import { PILOT, drainProduction, fxBundle, fxPilotRequest, fxProfile, seedPilot } from './production-fixtures.ts';

const OTHER = 'a4-pilot-b';

function setup(agents: CreativeAgent[]) {
  const clock = new FakeClock('2026-12-08T12:00:00.000Z');
  const svc = new AppService({ dataDir: tmpDir('wr-a7cp-'), clock, withOwnerAuthority: true, productionEngine: async () => new FakeEngine({}), creativeAgents: agents });
  const owner = svc.ownerPrincipal();
  seedPilot(svc, owner);
  seedPilot(svc, owner, OTHER);
  return { svc, clock, owner };
}

describe('A7 S4 agent bundle contract', () => {
  it('the example shown to agents is a valid bundle; prompt v2 carries the rules, the example and the profile digest', () => {
    expect(CreativeBundleSchema.safeParse(CREATIVE_BUNDLE_EXAMPLE).success).toBe(true);
    expect(CREATIVE_BUNDLE_RULES.join(' ')).toMatch(/first beat starts at 0/);
    expect(CREATIVE_BUNDLE_RULES.join(' ')).toMatch(/hook\.endSec is at most 3/);
    const req = ProductionRequestSchema.parse(fxPilotRequest('r1', { creative: undefined }));
    const plain = JSON.parse(productionAgentInput(req));
    expect(plain).toMatchObject({ promptVersion: 'production-script-prompt/5', creativeProfile: null, demoAvailable: false });
    expect(plain.rules).toEqual(CREATIVE_BUNDLE_RULES);
    // A7 P0-6: the agent is told what is rendered and gated, with the gate's own numbers
    expect(Array.isArray(plain.renderRules) && plain.renderRules.length >= 6).toBe(true);
    expect(plain.renderRules.join(' ')).toMatch(/never rendered/);
    expect(plain.renderRules.join(' ')).toMatch(/at most 70% of the runtime/);
    expect(plain.renderRules.join(' ')).toMatch(/"say"/);
    expect(JSON.parse(productionAgentInput({ ...req, receipts: { ...req.receipts, demo: 'rc-demo' } })).demoAvailable).toBe(true);
    const p = fxProfile();
    const withP = JSON.parse(productionAgentInput(req, { profile: p, digest: digest(p) }));
    expect(withP.creativeProfile).toMatchObject({ id: 'wr-creative', revision: 1, digest: digest(p), brand: { accent: '#C7F94E' } });
    expect(productionAgentInput(req, { profile: p, digest: digest(p) }).length).toBeLessThan(24_000);
  });
  it('rev 2 Bible rules (structure, script, evidence, palette) reach the agent; rev 1 input is unchanged; limits hold', () => {
    const req = ProductionRequestSchema.parse(fxPilotRequest('r2', { creative: undefined }));
    const v1 = fxProfile();
    expect(JSON.parse(productionAgentInput(req, { profile: v1, digest: digest(v1) })).creativeProfile).not.toHaveProperty('structureRules');
    const v2 = fxProfile({ revision: 2, structureRules: ['HOOK 0-3 s, SETUP 3-12 s'], scriptRules: ['Grade 6-8'], evidenceRules: ['Receipts show the source and date'],
      brand: { background: '#101113', accent: '#C7F94E', text: '#F5F5F0', fonts: ['Space Grotesk', 'Barlow Condensed', 'Manrope', 'JetBrains Mono', 'IBM Plex Mono'], fontsVerified: false, palette: { coral: '#FF5A5F' } },
      sourceDoc: { title: 'Bible', version: 'v1.0.0', sha256: 'a'.repeat(64) } });
    expect(CreativeProfileSchema.safeParse(v2).success).toBe(true);
    const cp = JSON.parse(productionAgentInput(req, { profile: v2, digest: digest(v2) })).creativeProfile;
    expect(cp).toMatchObject({ revision: 2, structureRules: ['HOOK 0-3 s, SETUP 3-12 s'], scriptRules: ['Grade 6-8'], evidenceRules: ['Receipts show the source and date'], brand: { palette: { coral: '#FF5A5F' } } });
    expect(CreativeProfileSchema.safeParse({ ...v2, brand: { ...v2.brand, palette: { coral: 'red' } } }).success).toBe(false);
    expect(CreativeProfileSchema.safeParse({ ...v2, evidenceRules: Array(9).fill('x') }).success).toBe(false);
    expect(CreativeProfileSchema.safeParse({ ...v2, sourceDoc: { title: 'B', version: '1', sha256: 'nothex' } }).success).toBe(false);
    expect(CreativeProfileSchema.safeParse({ ...v2, positioning: 'x'.repeat(300), scriptRules: Array(8).fill('y'.repeat(200)), structureRules: Array(8).fill('z'.repeat(200)), evidenceRules: Array(8).fill('w'.repeat(200)), hookRules: Array(8).fill('v'.repeat(200)), visualRules: Array(8).fill('u'.repeat(200)) }).success).toBe(false);
  });

  it('diagnostics name the exact rule/field, stay bounded and redact secrets', () => {
    const gap = structuredClone(CREATIVE_BUNDLE_EXAMPLE) as unknown as { beats: Array<{ startSec: number }> };
    gap.beats[1]!.startSec = 9;
    const d = invalidOutputDiagnostics(JSON.stringify(gap));
    expect(d.kind).toBe('SCHEMA');
    expect(d.issues.map((i) => i.message).join()).toMatch(/gap before beat b2/);
    const j = invalidOutputDiagnostics('not json at all, key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    expect(j.kind).toBe('JSON_PARSE');
    expect(j.excerpt).not.toMatch(/sk-ant-api03-AAAA/);
    const big = invalidOutputDiagnostics('x'.repeat(30_000));
    expect(big).toMatchObject({ kind: 'TOO_LONG', chars: 30_000 });
    expect(big.excerpt.length).toBeLessThanOrEqual(4000);
  });

  it('an INVALID_OUTPUT ledger row keeps its diagnostics and is never reused as a bundle', async () => {
    const good = () => JSON.stringify(fxBundle());
    const bad = new FixtureCreativeAgent('fx-bad', good, { script: ['INVALID'] });
    const x = setup([bad]);
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined }));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const rows = x.svc.db.all<{ outcome: string; output_json: string | null }>("SELECT outcome, output_json FROM planner_strategy_calls WHERE provider = 'fx-bad' ORDER BY attempt");
    expect(rows.map((r) => r.outcome)).toEqual(['INVALID_OUTPUT', 'OK']); // one repair, then the valid bundle
    const diag = JSON.parse(rows[0]!.output_json!).diagnostics;
    expect(diag.kind).toBe('SCHEMA');
    expect(diag.issues.some((i: { path: string }) => i.path === 'title')).toBe(true);
    x.svc.close();
  });
});

describe('A7 S3 creative profile in the ordinary production path', () => {
  it('owner-only, validated, revisioned; the agent receives it; SCRIPT lineage records its digest; never crosses channels', async () => {
    const inputs: string[] = [];
    const spy: CreativeAgent = {
      id: 'fx-spy', label: 'FIXTURE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 }), health: async () => ({ available: true, reason: null }),
      invoke: async (input: string) => (inputs.push(input), { outcome: 'OK', text: JSON.stringify(fxBundle()), tokensIn: null, tokensOut: null }),
    };
    const x = setup([spy]);
    const p = fxProfile();
    expect(() => x.svc.production.setCreativeProfile(agentPrincipal('a7-agent'), WS, PILOT, p)).toThrow();
    expect(() => x.svc.production.setCreativeProfile(x.owner, WS, PILOT, { ...p, brand: { ...p.brand, accent: 'green' } })).toThrow();
    const set = x.svc.production.setCreativeProfile(x.owner, WS, PILOT, p);
    expect(set).toEqual({ digest: digest(p), revision: 1 });
    expect(() => x.svc.production.setCreativeProfile(x.owner, WS, PILOT, { ...p, tagline: 'changed, same revision' })).toThrow(/revision must increase/);
    expect(x.svc.production.creativeProfile(scope(WS, OTHER))).toBeNull();
    // Dashboard/CLI/MCP parity: one read view; a non-owner reads the same digest but can never set
    expect(x.svc.production.creativeProfileView(agentPrincipal('a7-agent'), WS, PILOT)).toMatchObject({ state: 'SET', digest: digest(p), promptVersion: PRODUCTION_AGENT_PROMPT_VERSION });
    expect(x.svc.production.creativeProfileView(agentPrincipal('a7-agent'), WS, OTHER)).toMatchObject({ state: 'NOT_SET', profile: null });
    for (const ch of [PILOT, OTHER]) {
      x.svc.production.createRequest(x.owner, WS, ch, fxPilotRequest('r1', { creative: undefined, channelId: ch }));
      x.svc.production.start(x.owner, WS, ch, 'r1');
    }
    await drainProduction(x.svc, x.clock);
    const detail = (ch: string) => x.svc.production.status(x.owner, WS, ch, 'r1').stages.find((s) => s.stage === 'SCRIPT')!.accepted!.detail as Record<string, any>;
    expect(detail(PILOT)).toMatchObject({ creativeProfile: { id: 'wr-creative', revision: 1, digest: digest(p) }, promptVersion: PRODUCTION_AGENT_PROMPT_VERSION });
    expect(detail(OTHER).creativeProfile).toBeNull();
    const seen = inputs.map((i) => JSON.parse(i).creativeProfile?.digest ?? null).sort();
    expect(seen).toEqual([digest(p), null].sort());
    expect(CreativeProfileSchema.safeParse({ ...p, captions: { ...p.captions, wpmTarget: [190, 150] } }).success).toBe(false);
    x.svc.close();
  });
});
