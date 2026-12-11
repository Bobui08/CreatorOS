// A7 quality-first Professional Mode: the dedicated authoring stage in the queue. A fake Claude CLI stands in for the
// model (no call is made): it reads the workspace, writes scene/ and prints a stream-json result. The proof probe is a
// fake too (the real one is exercised in packages/production/test/proof-probe.test.ts).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeClock } from '@wr/core';
import { AppService, type ProfessionalAuthor, type ProofProbeFn } from '@wr/service';
import { FakeEngine, authorArgv, authorConsumedMarker, authorDigest, type AuthorConfig, type CreativeAgent, type ProofReport } from '@wr/production';
import { makePng, tmpDir } from '@wr/testing';
import { WS } from './helpers.ts';
import { PILOT, drainProduction, fxPilotRequest, fxShotBundle, seedPilot } from './production-fixtures.ts';

const tmp = tmpDir('wr-a7auth-');
const FAKE = path.join(tmp, 'fake-author.mjs');
// The fake author: logs argv/cwd, then writes a page that shows the required proof picture (or an unsafe one on MODE_UNSAFE)
fs.writeFileSync(
  FAKE,
  `import fs from 'node:fs';
fs.readFileSync(0, 'utf8');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(path.join(tmp, 'calls.log'))}, JSON.stringify({ args, cwd: process.cwd(), files: fs.readdirSync(process.cwd()) }) + '\\n');
const data = JSON.parse(fs.readFileSync('wr-data.json', 'utf8'));
const id = Object.keys(data.media)[0];
const unsafe = fs.existsSync(${JSON.stringify(path.join(tmp, 'MODE_UNSAFE'))});
const html = '<!doctype html><html><head><link rel="stylesheet" href="./lib/fonts/fonts.css"><script src="./lib/vendor/gsap.min.js"></script><script src="./lib/runtime/scene.js"></script><script src="./helpers.js"></script></head><body><div id="root"><img id="p" style="position:absolute;left:0;top:300px;width:1080px"></div><script>VideoScene.define({ setup: function () { document.getElementById("p").src = WR.media["' + id + '"].src; }, render: function (t) { document.getElementById("p").style.opacity = String(Math.min(1, t)); ' + (unsafe ? 'fetch(\\'x\\');' : '') + ' } });</script></body></html>';
fs.writeFileSync('scene/index.html', html);
fs.writeFileSync('scene/helpers.js', 'window.H = 1;');
fs.writeFileSync('scene/sfx.json', JSON.stringify([{ beatId: data.beats[0].id, at: 0.2, name: 'whoosh' }]));
fs.writeFileSync('scene/NOTES.md', 'self-review: 7/10');
fs.mkdirSync('previews', { recursive: true });
fs.writeFileSync('previews/p1-grid.jpg', 'x');
console.log(JSON.stringify({ type: 'system', subtype: 'init' }));
console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write' }, { type: 'tool_use', name: 'mcp__wr__render_preview' }] } }));
const forced = fs.existsSync(${JSON.stringify(path.join(tmp, 'MODE_RESULT'))}) ? fs.readFileSync(${JSON.stringify(path.join(tmp, 'MODE_RESULT'))}, 'utf8') : null;
if (forced === 'limit-empty') { fs.rmSync('scene/index.html'); console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, num_turns: 3, result: "You've hit your 5-hour limit" })); process.exit(1); }
if (forced === 'limit') { console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, num_turns: 28, result: "You've hit your 5-hour limit" })); process.exit(1); }
if (forced) { console.log(JSON.stringify({ type: 'result', subtype: forced, is_error: true, num_turns: 120 })); process.exit(1); }
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 9, total_cost_usd: 3.5, usage: { input_tokens: 10, output_tokens: 20000, cache_read_input_tokens: 5000, cache_creation_input_tokens: 900 } }));
`,
);
const SUB = () => ({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty' });
const PNG = makePng(1080, 1540);
const cfg = (o: Partial<AuthorConfig> = {}): AuthorConfig => ({
  exe: process.execPath, exeArgs: [FAKE], model: 'claude-opus-5-5', effort: 'max', timeoutMs: 10 * 60_000, maxTurns: 60, maxBudgetUsd: 40,
  mcpNode: process.execPath, mcpScript: path.resolve('packages/production/src/authoring-mcp.ts'), lumreelsDir: tmp, consumedDir: path.join(tmp, 'consumed'), ...o,
});
const agent: CreativeAgent = {
  id: 'fx-script', label: 'FIXTURE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 96_000 }), health: async () => ({ available: true, reason: null }),
  invoke: async () => ({ outcome: 'OK', text: JSON.stringify(fxShotBundle()), tokensIn: null, tokensOut: null }),
};
const probe = (shown: boolean): ProofProbeFn => async (_dir, targets, beats) =>
  ({ version: 'wr.proof-probe/2', stepSec: 0.2, samples: 10, durationSec: 30, pageErrors: [], targets: targets.map((t) => ({ id: t.id, src: t.src, visibleSec: shown ? 6 : 0.4, longestRunSec: shown ? 6 : 0.4, firstVisibleAt: 1, maxWidthPx: 1080, maxOpacity: 1, beats: [beats[0]!.id] })) }) as ProofReport;

function setup(id: string, o: { author?: (svc: AppService) => ProfessionalAuthor | null; shown?: boolean; maxModelCalls?: number; forbidden?: string[] } = {}) {
  const clock = new FakeClock('2026-12-10T12:00:00.000Z');
  const dataDir = tmpDir('wr-a7auth-data-');
  const engine = new FakeEngine({});
  const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine });
  const owner = svc.ownerPrincipal();
  seedPilot(svc, owner);
  svc.production.setAgents([agent]);
  const src = tmpDir('wr-a7auth-src-');
  fs.writeFileSync(path.join(src, 'proof.png'), PNG);
  const cap = svc.production.importSceneInput(owner, WS, PILOT, path.join(src, 'proof.png'));
  svc.production.addAssetReceipt(owner, WS, PILOT, { receiptId: 'rc-cap', kind: 'DEMO_CAPTURE', source: 'FIXTURE capture', license: 'Owner original', licenseUrl: null, attribution: '', restrictions: '', fileSha256: cap.sha256, verifiedBy: 'OWNER_ATTESTATION', status: 'CLEARED' } as never);
  const facts = [{ id: 'c1', text: 'FIXTURE fact', source: 'https://example.com/a', retrievedAt: '2026-12-08' }, { id: 'ev-fixture-1', text: 'A 3B model runs on 8 GB RAM (FIXTURE).', source: 'https://example.com/ram', retrievedAt: '2026-12-08' }];
  const artefacts = [{ id: 'a-proof', kind: 'DEMO_CAPTURE', description: 'the real test output', source: 'local capture', sha256: cap.sha256, receiptId: 'rc-cap', required: true }];
  svc.production.createRequest(owner, WS, PILOT, fxPilotRequest(id, { creative: undefined, brief: { topic: 't', facts, forbidden: o.forbidden ?? [], artefacts, production: 'PROFESSIONAL' }, ...(o.maxModelCalls === undefined ? {} : { budget: { maxModelCalls: o.maxModelCalls, maxRenderMin: 5, maxDiskMB: 50 } }) } as never));
  if (o.author) svc.production.setAuthor(o.author(svc));
  svc.production.setProofProbe(probe(o.shown ?? true));
  return { svc, clock, owner, engine, dataDir };
}
type X = ReturnType<typeof setup>;
const stage = (x: X, id: string, s: string) => x.svc.production.status(x.owner, WS, PILOT, id).stages.find((y) => y.stage === s)!;
const approvedFor = (id: string, c = cfg()) => (svc: AppService): ProfessionalAuthor => ({ config: c, approval: { digest: authorDigest(c, svc.production.authorKeyFor(svc.ownerPrincipal(), WS, PILOT, id)), approvedBy: 'owner', approvedAt: '2026-12-10T12:00:00Z', note: 'FIXTURE' }, refsDir: null, auth: SUB, env: {}, workspaceRoot: path.join(tmp, 'ws') });
const calls = () => (fs.existsSync(path.join(tmp, 'calls.log')) ? fs.readFileSync(path.join(tmp, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { args: string[]; cwd: string; files: string[] }) : []);

describe('A7 quality-first: Professional Mode authoring stage', () => {
  it('the command is boxed: restricted file tools in the workspace only, no Bash/web/agents, reads and writes outside blocked, two WR tools', () => {
    const a = authorArgv(cfg(), 'E:/ws');
    const v = (k: string) => a[a.indexOf(k) + 1];
    expect(a).toContain('--restricted');
    expect(v('--tools')).toBe('Read,Write,Edit,Glob,Grep');
    expect(v('--permission-mode')).toBe('dontAsk');
    expect(a).toEqual(expect.arrayContaining(['--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', 'mcp__wr__render_preview', 'mcp__wr__check_page']));
    expect(a.slice(a.indexOf('--disallowedTools'))).toEqual(expect.arrayContaining(['Bash', 'WebFetch', 'WebSearch', 'Agent']));
    expect(JSON.parse(v('--settings')!)).toMatchObject({ disableAllHooks: true, permissions: { blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true } });
    expect(JSON.parse(v('--mcp-config')!).mcpServers.wr.args).toEqual(expect.arrayContaining(['--workspace', 'E:/ws']));
    // the approval binds model, effort, turns, timeout and the request; the workspace path is not part of it
    const key = { ws: 'w', ch: 'c', requestId: 'r', requestDigest: 'd' };
    const d0 = authorDigest(cfg(), key);
    expect(authorDigest(cfg({ effort: 'high' }), key)).not.toBe(d0);
    expect(authorDigest(cfg({ maxTurns: 61 }), key)).not.toBe(d0);
    expect(authorDigest(cfg(), { ...key, requestId: 'r2' })).not.toBe(d0);
  });

  it('a PROFESSIONAL brief with no page and no authoring session is BLOCKED before any TTS (never a silent Standard fallback)', async () => {
    const x = setup('r-none');
    x.svc.production.start(x.owner, WS, PILOT, 'r-none');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'r-none', 'STORYBOARD').job!.reason).toMatch(/^PROFESSIONAL_AUTHORING_UNAVAILABLE/);
    expect(x.engine.calls.synthVoice).toBe(0);
    x.svc.close();
  });

  it('an authoring session without a matching owner approval is BLOCKED before any TTS and never spawns', async () => {
    const before = calls().length;
    const x = setup('r-noapp', { author: () => ({ config: cfg(), approval: null, refsDir: null, auth: SUB, env: {} }) });
    x.svc.production.start(x.owner, WS, PILOT, 'r-noapp');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'r-noapp', 'STORYBOARD').job!.reason).toMatch(/^PROFESSIONAL_AUTHORING_NOT_APPROVED: no owner approval/);
    expect(x.engine.calls.synthVoice).toBe(0);
    expect(calls().length).toBe(before);
    x.svc.close();
  });

  it('RCV-04: a SCRIPT bundle that uses the brief\'s forbidden wording is blocked (a negated use is not)', async () => {
    const x = setup('r-word', { forbidden: ['narration 2'] });
    x.svc.production.start(x.owner, WS, PILOT, 'r-word');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'r-word', 'SCRIPT').job!.reason).toMatch(/^AGENT_FORBIDDEN_WORDING: .*"narration 2"/);
    x.svc.close();
    const y = setup('r-word2', { forbidden: ['legal advice'] });
    y.svc.production.start(y.owner, WS, PILOT, 'r-word2');
    await drainProduction(y.svc, y.clock);
    expect(stage(y, 'r-word2', 'SCRIPT').accepted).toBeTruthy();
    y.svc.close();
  });

  it('RCV-05: the request caps its LIVE model sessions: with 0 an approved authoring session is refused before any call', async () => {
    const before = calls().length;
    const x = setup('r-cap0', { author: approvedFor('r-cap0'), maxModelCalls: 0 });
    x.svc.production.start(x.owner, WS, PILOT, 'r-cap0');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'r-cap0', 'STORYBOARD').job!.reason).toMatch(/^MODEL_CALL_BUDGET: the request allows 0 LIVE model session\(s\) and 0 already ran/);
    expect(calls().length).toBe(before);
    x.svc.close();
    // 1 is enough for one authoring session when the SCRIPT came from a FIXTURE agent (not a LIVE call)
    const y = setup('r-cap1', { author: approvedFor('r-cap1'), maxModelCalls: 1 });
    y.svc.production.start(y.owner, WS, PILOT, 'r-cap1');
    await drainProduction(y.svc, y.clock);
    expect(stage(y, 'r-cap1', 'STORYBOARD').accepted).toBeTruthy();
    expect(calls().length).toBe(before + 1);
    y.svc.close();
  });

  it('an approved session authors on the measured timeline; its page is re-checked, the proof is measured, evidence is kept; the approval is single-use', async () => {
    const before = calls().length;
    const x = setup('r-ok', { author: approvedFor('r-ok') });
    x.svc.production.start(x.owner, WS, PILOT, 'r-ok');
    await drainProduction(x.svc, x.clock);
    const d = stage(x, 'r-ok', 'STORYBOARD').accepted!.detail as Record<string, any>;
    expect(d).toMatchObject({ renderPath: 'PROFESSIONAL_NATIVE', sceneSource: 'NATIVE_COMPOSITION:AUTHOR_SESSION:claude-opus-5-5', timing: 'MEASURED_TTS', authoring: { outcome: 'OK', numTurns: 9, model: 'claude-opus-5-5', effort: 'max' } });
    expect(d.proof).toEqual([expect.objectContaining({ id: 'a-proof', required: true, visibleSec: 6 })]);
    expect(stage(x, 'r-ok', 'REVIEW_READY').accepted).toBeTruthy();
    const c = calls().slice(before);
    expect(c).toHaveLength(1);
    // the agent ran in a fresh workspace holding the task, the measured data, the proof picture and nothing of the repo
    expect(c[0]!.files).toEqual(expect.arrayContaining(['TASK.md', 'wr-data.json', 'media', 'scene', 'engine-docs', '.wr']));
    expect(c[0]!.cwd.startsWith(path.join(tmp, 'ws'))).toBe(true);
    // evidence: receipt, stream, the authored page and its own files, previews, the proof report
    const sb = path.join(x.dataDir, 'artifacts');
    const find = (re: RegExp, dir = sb, out: string[] = []): string[] => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) (e.isDirectory() ? find(re, path.join(dir, e.name), out) : re.test(path.join(dir, e.name).replace(/\\/g, '/')) && out.push(path.join(dir, e.name)));
      return out;
    };
    expect(find(/r-ok\/storyboard\/.*\/authoring_receipt\.json$/)).toHaveLength(1);
    expect(find(/r-ok\/storyboard\/.*\/authored\/scene\/helpers\.js$/)).toHaveLength(1);
    expect(find(/r-ok\/storyboard\/.*\/authored\/previews\/p1-grid\.jpg$/)).toHaveLength(1);
    expect(find(/r-ok\/storyboard\/.*\/proof_report\.json$/)).toHaveLength(1);
    expect(find(/r-ok\/storyboard\/.*\/scene\/helpers\.js$/).length).toBeGreaterThanOrEqual(1);
    // single use: the same approval cannot author again (a second process, a redo)
    x.svc.production.redo(x.owner, WS, PILOT, 'r-ok', 'STORYBOARD');
    x.svc.production.start(x.owner, WS, PILOT, 'r-ok');
    x.svc.production.setAuthor(approvedFor('r-ok')(x.svc));
    const tts = x.engine.calls.synthVoice;
    await drainProduction(x.svc, x.clock);
    // refused at the gate, before any TTS (the session runner re-checks too, but it is not the first line)
    expect(stage(x, 'r-ok', 'STORYBOARD').job!.reason).toMatch(/^PROFESSIONAL_AUTHORING_NOT_APPROVED: .*single-use/);
    expect(x.engine.calls.synthVoice).toBe(tts);
    expect(calls().slice(before)).toHaveLength(1);
    x.svc.close();
  });

  it('with an approved authoring session, a page the SCRIPT agent wrote itself is set aside: the authoring stage draws', async () => {
    const page = '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><link rel="stylesheet" href="./lib/fonts/fonts.css" /><script src="./lib/vendor/gsap.min.js"></script><script src="./lib/runtime/scene.js"></script><style>#root{position:relative;width:1080px;height:1920px;background:#0B0B0C}</style></head><body><div id="root"><div id="dot"></div></div><script>(function () { var el = document.getElementById("dot"); VideoScene.define({ render: function (t) { var b = WR.beats[0]; el.style.transform = "translateX(" + (t * 20).toFixed(1) + "px)"; } }); })();</script></body></html>';
    const x = setup('r-oneshot', { author: approvedFor('r-oneshot') });
    x.svc.production.setAgents([{ ...agent, invoke: async () => ({ outcome: 'OK', text: JSON.stringify({ ...fxShotBundle(), composition: { html: page, sfx: [] } }), tokensIn: null, tokensOut: null }) }]);
    x.svc.production.start(x.owner, WS, PILOT, 'r-oneshot');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'r-oneshot', 'STORYBOARD').accepted!.detail).toMatchObject({ sceneSource: 'NATIVE_COMPOSITION:AUTHOR_SESSION:claude-opus-5-5' });
    x.svc.close();
  });

  it('a required proof picture that is not really shown blocks before the render (PROOF_NOT_SHOWN)', async () => {
    const x = setup('r-hidden', { author: approvedFor('r-hidden'), shown: false });
    x.svc.production.start(x.owner, WS, PILOT, 'r-hidden');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'r-hidden', 'STORYBOARD').job!.reason).toMatch(/^PROOF_NOT_SHOWN: a-proof: on screen 0.4s/);
    expect(x.engine.calls.render ?? 0).toBe(0);
    x.svc.close();
  });

  it('an unsafe authored page is refused by WR’s own checks after the session (the agent’s previews are advice only)', async () => {
    fs.writeFileSync(path.join(tmp, 'MODE_UNSAFE'), '1');
    try {
      const x = setup('r-unsafe', { author: approvedFor('r-unsafe') });
      x.svc.production.start(x.owner, WS, PILOT, 'r-unsafe');
      await drainProduction(x.svc, x.clock);
      expect(stage(x, 'r-unsafe', 'STORYBOARD').job!.reason).toMatch(/^CREATIVE_GATE: composition_safety: .*network/);
      x.svc.close();
    } finally {
      fs.rmSync(path.join(tmp, 'MODE_UNSAFE'));
    }
  });
  it('a session stopped by its own limits (max turns) leaves a checkpoint: its last check-passing scene is used, re-checked and proof-measured', async () => {
    fs.writeFileSync(path.join(tmp, 'MODE_RESULT'), 'error_max_turns');
    try {
      const x = setup('r-cp', { author: approvedFor('r-cp') });
      x.svc.production.start(x.owner, WS, PILOT, 'r-cp');
      await drainProduction(x.svc, x.clock);
      expect(stage(x, 'r-cp', 'STORYBOARD').accepted!.detail).toMatchObject({ sceneSource: 'NATIVE_COMPOSITION:AUTHOR_SESSION:claude-opus-5-5', authoring: { outcome: 'ERROR', checkpoint: true } });
      x.svc.close();
      // a session that failed for another reason leaves no checkpoint
      fs.writeFileSync(path.join(tmp, 'MODE_RESULT'), 'error_during_execution');
      const y = setup('r-err', { author: approvedFor('r-err') });
      y.svc.production.start(y.owner, WS, PILOT, 'r-err');
      await drainProduction(y.svc, y.clock);
      expect(stage(y, 'r-err', 'STORYBOARD').job!.reason).toMatch(/^AUTHORING_ERROR/);
      y.svc.close();
      // a usage limit (subtype "success" but is_error + HTTP 429) after the agent wrote a scene: that scene is used, re-checked like any other
      fs.writeFileSync(path.join(tmp, 'MODE_RESULT'), 'limit');
      const w = setup('r-limcp', { author: approvedFor('r-limcp') });
      w.svc.production.start(w.owner, WS, PILOT, 'r-limcp');
      await drainProduction(w.svc, w.clock);
      expect(stage(w, 'r-limcp', 'STORYBOARD').accepted!.detail).toMatchObject({ authoring: { outcome: 'ERROR', checkpoint: true } });
      w.svc.close();
      // before any scene: the reason says so
      fs.writeFileSync(path.join(tmp, 'MODE_RESULT'), 'limit-empty');
      const z = setup('r-lim', { author: approvedFor('r-lim') });
      z.svc.production.start(z.owner, WS, PILOT, 'r-lim');
      await drainProduction(z.svc, z.clock);
      // A7 CR-10: named as the shared subscription limit; no retry, no other provider
      expect(stage(z, 'r-lim', 'STORYBOARD').job!.reason).toMatch(/^AUTHORING_QUOTA: stopped by the subscription usage limit \(shared with every Claude session of the account\).*no retry, no other provider; the approval is spent/);
      z.svc.close();
    } finally {
      fs.rmSync(path.join(tmp, 'MODE_RESULT'));
    }
  });

  it('a retry resumes the checkpoint of the spent approval without a new call, only if the measured narration is the same', async () => {
    fs.writeFileSync(path.join(tmp, 'MODE_RESULT'), 'error_max_turns');
    try {
      const before = calls().length;
      const x = setup('r-res', { author: approvedFor('r-res'), shown: false });
      x.svc.production.start(x.owner, WS, PILOT, 'r-res');
      await drainProduction(x.svc, x.clock);
      expect(stage(x, 'r-res', 'STORYBOARD').job!.reason).toMatch(/^PROOF_NOT_SHOWN/);
      expect(calls().length - before).toBe(1);
      // the narration changed: the checkpoint no longer fits, and the spent approval cannot start a new session
      (x.engine.o as { voiceSec?: (s: string) => number }).voiceSec = (s) => s.length / 10;
      x.svc.production.setProofProbe(probe(true));
      x.svc.production.retry(x.owner, WS, PILOT, 'r-res');
      await drainProduction(x.svc, x.clock);
      expect(stage(x, 'r-res', 'STORYBOARD').job!.reason).toMatch(/^AUTHORING_RESUME_MISMATCH/);
      delete (x.engine.o as { voiceSec?: unknown }).voiceSec;
      // another approval (spent, never ran here) never resumes this session's checkpoint
      const c2 = cfg({ maxTurns: 61 });
      const other = approvedFor('r-res', c2)(x.svc);
      fs.mkdirSync(c2.consumedDir, { recursive: true });
      fs.writeFileSync(authorConsumedMarker(c2, other.approval!.digest), 'spent elsewhere');
      x.svc.production.setAuthor(other);
      x.svc.production.retry(x.owner, WS, PILOT, 'r-res');
      await drainProduction(x.svc, x.clock);
      expect(stage(x, 'r-res', 'STORYBOARD').job!.reason).toMatch(/single-use/);
      // same narration and the same approval: resumed from the checkpoint, no new spawn
      x.svc.production.setAuthor(approvedFor('r-res')(x.svc));
      x.svc.production.retry(x.owner, WS, PILOT, 'r-res');
      await drainProduction(x.svc, x.clock);
      const d = stage(x, 'r-res', 'STORYBOARD').accepted!.detail as Record<string, any>;
      expect(d).toMatchObject({ sceneSource: 'NATIVE_COMPOSITION:AUTHOR_SESSION:claude-opus-5-5', authoring: { checkpoint: true, resumedFrom: expect.stringMatching(/^attempt-1-/) } });
      expect(calls().length - before).toBe(1);
      x.svc.close();
    } finally {
      fs.rmSync(path.join(tmp, 'MODE_RESULT'));
    }
  });
});
