/**
 * WR-01.A7 S3/S4: reusable creative profile in the ORDINARY production path (per channel, traced by digest) and the
 * agent-facing bundle contract (rules + valid example) with diagnostics kept for rejected outputs. FIXTURE agents only.
 */
import { describe, expect, it } from 'vitest';
import { CREATIVE_BUNDLE_EXAMPLE, CREATIVE_BUNDLE_RULES, CreativeBundleSchema, CreativeProfileSchema, digest, ProductionRequestSchema, type CreativeProfile } from '@wr/contracts';
import { agentPrincipal, FakeClock } from '@wr/core';
import { scope } from '@wr/storage';
import { AppService, invalidOutputDiagnostics, PRODUCTION_AGENT_PROMPT_VERSION, productionAgentInput } from '@wr/service';
import { FakeEngine, FixtureCreativeAgent, type CreativeAgent } from '@wr/production';
import { tmpDir } from '@wr/testing';
import { WS } from './helpers.ts';
import { PILOT, drainProduction, fxBundle, fxPilotRequest, seedPilot } from './production-fixtures.ts';

const OTHER = 'a4-pilot-b';
export function fxProfile(over: Partial<CreativeProfile> = {}): CreativeProfile {
  return {
    schemaVersion: 'wr.creative-profile/1', profileId: 'wr-creative', revision: 1,
    positioning: 'Practical AI & Automation / Cost-Saving AI & Creator Workflows', audience: 'Independent creators, freelancers and solopreneurs (US, adult)', language: 'en-US',
    tagline: 'Real Tests. Real Results. Honest Costs.',
    pillars: [{ id: 'p01', label: 'Save Money', category: 'ai-tools' }, { id: 'p04', label: 'Under the Hood', category: 'ai-tools' }],
    formats: [{ id: 'A', name: 'Cost Shock', rules: 'Open on the measured cost; show the receipt early.' }, { id: 'F', name: 'Impossible-Looking Result', rules: 'Show the finished result in the first 2 seconds, then how.' }],
    hookRules: ['Evidence-first opening; proof within 0-3 s', 'No logo intro'], visualRules: ['One subject change every 1.5-3 s when it helps'], audioRules: ['Natural measured voice duration; duck music under voice'],
    brand: { background: '#101113', accent: '#C7F94E', text: '#F5F5F0', fonts: ['Inter'], fontsVerified: false },
    captions: { note: 'Adjustable test target, not a retention guarantee', wpmTarget: [150, 175] }, sourceIds: ['A3-CREATIVE-BIBLE'], ...over,
  };
}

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
    expect(plain).toMatchObject({ promptVersion: 'production-script-prompt/2', creativeProfile: null });
    expect(plain.rules).toEqual(CREATIVE_BUNDLE_RULES);
    const p = fxProfile();
    const withP = JSON.parse(productionAgentInput(req, { profile: p, digest: digest(p) }));
    expect(withP.creativeProfile).toMatchObject({ id: 'wr-creative', revision: 1, digest: digest(p), brand: { accent: '#C7F94E' } });
    expect(productionAgentInput(req, { profile: p, digest: digest(p) }).length).toBeLessThan(24_000);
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
