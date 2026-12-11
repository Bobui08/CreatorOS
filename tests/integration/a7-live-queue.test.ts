// A7 CR-A7-01/02/03: owner-approved LIVE agents in the ordinary production queue; agent bundles get the V2 scene compiler.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { digest } from '@wr/contracts';
import { agentPrincipal, FakeClock } from '@wr/core';
import { AppService, buildLiveAgents, liveAgentConfigs, liveAgentPlan, parseLiveProviders } from '@wr/service';
import { audioSpecProblems, claudeCliArgv, compileScene, FakeEngine, kokoroVoiceId, type CreativeAgent } from '@wr/production';
import { tmpDir } from '@wr/testing';
import { WS } from './helpers.ts';
import { drainProduction, fxBundle, fxPilotRequest, fxProfile, fxShotBundle, PILOT, seedPilot } from './production-fixtures.ts';

function setup() {
  const clock = new FakeClock('2026-12-08T12:00:00.000Z');
  const svc = new AppService({ dataDir: tmpDir('wr-a7lq-'), clock, withOwnerAuthority: true, productionEngine: async () => new FakeEngine({}) });
  const owner = svc.ownerPrincipal();
  seedPilot(svc, owner);
  return { svc, clock, owner };
}
const stage = (svc: AppService, owner: ReturnType<AppService['ownerPrincipal']>, st: string) =>
  svc.production.status(owner, WS, PILOT, 'r1').stages.find((s) => s.stage === st)?.accepted?.detail as Record<string, any> | undefined;

describe('A7 live agents in the production queue', () => {
  it('a LIVE agent set on the queue gets the exact owner-visible input; its bundle is NATIVE_AGENT and compiled by the V2 scene compiler', async () => {
    const x = setup();
    const p = fxProfile({ revision: 2, structureRules: ['HOOK 0-3 s'] });
    x.svc.production.setCreativeProfile(x.owner, WS, PILOT, p);
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined }));
    const plan = x.svc.production.agentInputFor(x.owner, WS, PILOT, 'r1');
    expect(() => x.svc.production.agentInputFor(agentPrincipal('a7-agent'), WS, PILOT, 'r1')).toThrow();
    expect(plan).toMatchObject({ hasAuthoredBundle: false, creativeProfile: { revision: 2, digest: digest(p) } });
    const seen: string[] = [];
    const live: CreativeAgent = {
      id: 'live-stub', label: 'LIVE', liveApproved: () => true, capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 }),
      health: async () => ({ available: true, reason: null }),
      invoke: async (input: string) => (seen.push(input), { outcome: 'OK', text: JSON.stringify(fxShotBundle()), tokensIn: null, tokensOut: null }),
    };
    x.svc.production.setAgents([live]);
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(seen).toEqual([plan.input]);
    expect(stage(x.svc, x.owner, 'SCRIPT')).toMatchObject({ source: 'NATIVE_AGENT:live-stub', creativeProfile: { revision: 2 } });
    const sb = stage(x.svc, x.owner, 'STORYBOARD')!;
    expect(sb.sceneSource).toMatch(/^wr\.scene-compiler\//);
    expect(sb.timing).toBeDefined();
    x.svc.close();
  });

  it('an unapproved LIVE provider is recorded BLOCKED and the next provider is used; fixture agents stay AGENT_FIXTURE', async () => {
    const x = setup();
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined }));
    let liveCalls = 0;
    const blocked: CreativeAgent = {
      id: 'live-unapproved', label: 'LIVE', liveApproved: () => false, capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 }),
      health: async () => ({ available: true, reason: null }), invoke: async () => (liveCalls++, { outcome: 'OK', text: '{}', tokensIn: null, tokensOut: null }),
    };
    const fx: CreativeAgent = {
      id: 'fx-next', label: 'FIXTURE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 }), health: async () => ({ available: true, reason: null }),
      invoke: async () => ({ outcome: 'OK', text: JSON.stringify(fxShotBundle()), tokensIn: null, tokensOut: null }),
    };
    x.svc.production.setAgents([blocked, fx]);
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(liveCalls).toBe(0);
    expect(stage(x.svc, x.owner, 'SCRIPT')).toMatchObject({ source: 'AGENT_FIXTURE:fx-next' });
    const ledger = x.svc.db.all<{ provider: string; outcome: string }>('SELECT provider, outcome FROM planner_strategy_calls ORDER BY created_at, attempt');
    expect(ledger.map((l) => `${l.provider}:${l.outcome}`)).toEqual(['live-unapproved:BLOCKED', 'fx-next:OK']);
    x.svc.close();
  });

  it('a brief reaches the agent; claimIds must be brief facts; a bundle citing a source outside the brief is BLOCKED', async () => {
    const x = setup();
    const brief = { topic: 'FIXTURE topic', title: 'FIXTURE title', facts: [{ id: 'c1', text: 'FIXTURE fact', source: 'https://example.com/a', retrievedAt: '2026-12-08' }], forbidden: ['100% free'], artefacts: [{ id: 'a1', kind: 'RENDERED_ANIMATION', description: 'FIXTURE animation', source: 'FIXTURE local render' }] };
    expect(() => x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('rbad', { creative: undefined, brief: { ...brief, facts: [{ ...brief.facts[0]!, id: 'other' }] } } as never))).toThrow(/claimId c1 is not a brief fact id/);
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined, brief } as never));
    const input = JSON.parse(x.svc.production.agentInputFor(x.owner, WS, PILOT, 'r1').input);
    expect(input.brief).toMatchObject({ topic: 'FIXTURE topic', facts: [{ id: 'c1' }] });
    expect(input.briefRule).toMatch(/Use only brief\.facts/);
    const fx: CreativeAgent = {
      id: 'fx-cites', label: 'FIXTURE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 }), health: async () => ({ available: true, reason: null }),
      invoke: async () => ({ outcome: 'OK', text: JSON.stringify(fxShotBundle()), tokensIn: null, tokensOut: null }), // cites ev-fixture-1, not in the brief
    };
    x.svc.production.setAgents([fx]);
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const st = x.svc.production.status(x.owner, WS, PILOT, 'r1');
    expect(JSON.stringify(st)).toMatch(/AGENT_CLAIM_SOURCE_NOT_IN_BRIEF: ev-fixture-1/);
    expect(st.stages.find((s) => s.stage === 'SCRIPT')?.accepted ?? null).toBeNull();
    // a request without a brief keeps the exact pre-A7 input shape
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r2', { creative: undefined }));
    expect(JSON.parse(x.svc.production.agentInputFor(x.owner, WS, PILOT, 'r2').input)).not.toHaveProperty('brief');
    x.svc.close();
  });

  it('a free-text speaker naming exactly one Kokoro voice compiles to that id (lineage records it); ambiguous text still fails the engine check', () => {
    expect(kokoroVoiceId('am_michael')).toBe('am_michael');
    expect(kokoroVoiceId('Kokoro-82M am_michael (local, synthetic)')).toBe('am_michael');
    expect(kokoroVoiceId('am_michael or af_heart')).toBe('am_michael or af_heart');
    expect(kokoroVoiceId('narrator')).toBe('narrator');
    expect(kokoroVoiceId('xam_michael')).toBe('xam_michael');
    const b = fxBundle();
    const c = compileScene({ ...b, voice: { ...b.voice, speaker: 'Kokoro-82M am_michael (local, synthetic)' } });
    const audio = JSON.parse(c.files.find((f) => f.path === 'audio.json')!.content);
    expect(audio.voice.speaker).toBe('am_michael');
    expect(audioSpecProblems(audio)).toEqual([]);
    expect(c.lineage.voiceSpeaker).toEqual({ given: 'Kokoro-82M am_michael (local, synthetic)', used: 'am_michael' });
    const amb = JSON.parse(compileScene({ ...b, voice: { ...b.voice, speaker: 'am_michael or af_heart' } }).files.find((f) => f.path === 'audio.json')!.content);
    expect(audioSpecProblems(amb).join(' ')).toMatch(/Kokoro voice/);
    expect(compileScene({ ...b, voice: { ...b.voice, speaker: 'am_michael' } }).lineage).not.toHaveProperty('voiceSpeaker');
  });

  it('CLI wiring: providers, approvals and the dry-run digests are strict and make no call', () => {
    expect(parseLiveProviders('claude,agy')).toEqual(['claude', 'agy']);
    expect(() => parseLiveProviders('claude,openai')).toThrow();
    expect(() => parseLiveProviders('')).toThrow();
    const home = tmpDir('wr-a7lq-home-');
    const c = liveAgentConfigs({ home, tmp: home, env: { WR_CLAUDE_EXE: process.execPath, WR_AGY_EXE: process.execPath } });
    expect(() => buildLiveAgents(['agy'], { agy: 'a'.repeat(64) }, '', c, '2026-12-08T00:00:00.000Z')).toThrow(/--note/);
    expect(() => buildLiveAgents(['agy'], { claude: 'a'.repeat(64) }, 'ok', c, '2026-12-08T00:00:00.000Z')).toThrow(/not in --agents/);
    expect(() => buildLiveAgents(['agy'], { agy: 'XYZ' }, 'ok', c, '2026-12-08T00:00:00.000Z')).toThrow(/64-char/);
    const agents = buildLiveAgents(['claude', 'agy'], { agy: 'b'.repeat(64) }, 'owner ok', c, '2026-12-08T00:00:00.000Z');
    expect(agents.map((a) => [a.id, a.liveApproved()])).toEqual([['claude-code-cli', false], ['antigravity-cli', true]]);
    const settings = JSON.stringify({ useG1Credits: false, toolPermission: 'strict', permissions: { deny: ['command(*)', 'unsandboxed(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'mcp(*)'] } });
    const deps = { env: {}, claudeAuth: () => ({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'team' }) as never, agySettings: () => settings };
    const a = liveAgentPlan('{"task":"x"}', ['claude', 'agy'], c, deps);
    const b = liveAgentPlan('{"task":"x"}', ['claude', 'agy'], c, deps);
    expect(a.map((p) => p.approvalDigest)).toEqual(b.map((p) => p.approvalDigest));
    expect(a.every((p) => /^[0-9a-f]{64}$/.test(p.approvalDigest))).toBe(true);
    expect(liveAgentPlan('{"task":"y"}', ['agy'], c, deps)[0]!.approvalDigest).not.toBe(a[1]!.approvalDigest);
    for (const p of a) expect(p.gateProblemsWithoutApproval).toContain('no owner approval for this exact command');
    expect(liveAgentPlan('{"task":"x"}', ['agy'], c, { ...deps, agySettings: () => '{}' })[0]!.gateProblemsWithoutApproval.join(' ')).toMatch(/useG1Credits/);
    expect(liveAgentPlan('{"task":"x"}', ['claude'], c, { ...deps, env: { ANTHROPIC_API_KEY: 'sk-test' } })[0]!.gateProblemsWithoutApproval.join(' ')).toMatch(/ANTHROPIC_API_KEY/);
    expect(fs.existsSync(path.join(home, '.wr-studio'))).toBe(false); // a dry run writes nothing
  });
  it('A7 Opus experiment: the creative model and effort are allowlisted, in the argv, and change the approval digest', () => {
    const home = tmpDir('wr-a7lq-opus-');
    const base = { home, tmp: home, env: { WR_CLAUDE_EXE: process.execPath } };
    const deps = { env: {}, claudeAuth: () => ({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'team' }) as never };
    const sonnet = liveAgentConfigs(base);
    expect(sonnet.claude.model).toBe('claude-sonnet-5-5'); // the default stays Sonnet
    expect(sonnet.claude.effort).toBeUndefined();
    const opus = liveAgentConfigs({ ...base, claudeModel: 'claude-opus-5-5', claudeEffort: 'high' });
    const argv = claudeCliArgv(opus.claude);
    expect(argv.slice(argv.indexOf('--model'), argv.indexOf('--model') + 4)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'high']);
    expect(claudeCliArgv(sonnet.claude)).not.toContain('--effort');
    expect(opus.claude.maxBudgetUsd).toBe(2);
    expect(sonnet.claude.maxBudgetUsd).toBe(0.5);
    const d = (c: ReturnType<typeof liveAgentConfigs>) => liveAgentPlan('{"task":"x"}', ['claude'], c, deps)[0]!;
    expect(d(opus).model).toBe('claude-opus-5-5');
    const digests = new Set([d(sonnet), d(opus), d(liveAgentConfigs({ ...base, claudeModel: 'claude-opus-5-5' })), d(liveAgentConfigs({ ...base, claudeModel: 'claude-opus-5-5', claudeEffort: 'xhigh' }))].map((x) => x.approvalDigest));
    expect(digests.size).toBe(4); // an approval for one model/effort never runs another
    expect(() => liveAgentConfigs({ ...base, claudeModel: 'claude-fable-5-2' })).toThrow(/--claude-model/);
    expect(() => liveAgentConfigs({ ...base, claudeEffort: 'ultra' })).toThrow(/--claude-effort/);
    // A7 Professional Mode: timeout and output cap are owner flags, bound in the digest; defaults unchanged
    expect(sonnet.claude.timeoutMs).toBe(180_000);
    expect(sonnet.claude.maxOutputTokens).toBeUndefined();
    const pro = liveAgentConfigs({ ...base, claudeModel: 'claude-opus-5-5', claudeTimeoutSec: '540', claudeMaxOutputTokens: '64000' });
    expect(pro.claude).toMatchObject({ timeoutMs: 540_000, maxOutputTokens: 64_000, maxBudgetUsd: 4 });
    const opusPlain = liveAgentConfigs({ ...base, claudeModel: 'claude-opus-5-5' });
    expect(new Set([d(opusPlain), d(pro), d(liveAgentConfigs({ ...base, claudeModel: 'claude-opus-5-5', claudeTimeoutSec: '540' }))].map((x) => x.approvalDigest)).size).toBe(3);
    expect(() => liveAgentConfigs({ ...base, claudeTimeoutSec: '601' })).toThrow(/--claude-timeout-sec/);
    expect(() => liveAgentConfigs({ ...base, claudeTimeoutSec: '30' })).toThrow(/--claude-timeout-sec/);
    expect(() => liveAgentConfigs({ ...base, claudeMaxOutputTokens: '200000' })).toThrow(/--claude-max-output-tokens/);
  });
});

describe('A7 P0-7 brief artefact requirement', () => {
  it('a brief with nothing demonstrable is HELD before any agent call; naming an artefact lets it start', async () => {
    const x = setup();
    let calls = 0;
    const fx: CreativeAgent = {
      id: 'fx-art', label: 'FIXTURE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 }), health: async () => ({ available: true, reason: null }),
      invoke: async () => (calls++, { outcome: 'OK', text: JSON.stringify(fxShotBundle()), tokensIn: null, tokensOut: null }),
    };
    x.svc.production.setAgents([fx]);
    const facts = [{ id: 'c1', text: 'FIXTURE licence fact', source: 'https://example.com/licence', retrievedAt: '2026-12-08' }];
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined, brief: { topic: 'licence only', facts, forbidden: [] } } as never));
    const held = x.svc.production.start(x.owner, WS, PILOT, 'r1');
    expect(held).toMatchObject({ started: false, status: 'HELD', heldReasons: ['BRIEF_NO_DEMONSTRABLE_ARTEFACT'] });
    await drainProduction(x.svc, x.clock);
    expect(calls).toBe(0);
    const artefacts = [{ id: 'a1', kind: 'CODE_FILE', description: 'the scene source that drew the animation', source: 'local repo file', sha256: 'a'.repeat(64) }];
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r2', { creative: undefined, brief: { topic: 'built with code', facts, forbidden: [], artefacts } } as never));
    expect(x.svc.production.start(x.owner, WS, PILOT, 'r2')).toMatchObject({ started: true });
    expect(JSON.parse(x.svc.production.agentInputFor(x.owner, WS, PILOT, 'r2').input).brief.artefacts).toEqual(artefacts);
    expect(() => x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r3', { creative: undefined, brief: { topic: 't', facts, forbidden: [], artefacts: [...artefacts, artefacts[0]] } } as never))).toThrow(/artefact ids must be unique/);
    // fixture-authored bundles (no agent) are not gated on the brief
    x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest('r4', { brief: { topic: 'licence only', facts, forbidden: [] } } as never));
    expect(x.svc.production.start(x.owner, WS, PILOT, 'r4')).toMatchObject({ started: true });
    x.svc.close();
  });
});
