// A7 quality-first: the dedicated authoring stage pieces (workspace, gate, the agent's own files, the MCP tools over stdio).
// No model is called; the authoring session itself is exercised with a fake CLI in tests/integration/a7-authoring.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { CREATIVE_BUNDLE_EXAMPLE, CreativeBundleSchema } from '@wr/contracts';
import { makePng } from '@wr/testing';
import { AuthoringTools, serveAuthoringTools } from '../src/authoring-mcp.ts';
import { PassThrough } from 'node:stream';
import {
  authorConsumedMarker, authorDigest, authorGateProblems, buildAuthoringWorkspace, compileScene, compositionSafetyProblems, importSpecifiers, moduleClosure, newAuthoringWorkspace, priorTree, proofProblems, readAuthoredComposition, runAuthorSession, PRIOR_LIMITS,
  type AuthorConfig, type ProofReport, type SceneMedia,
} from '../src/index.ts';
import crypto from 'node:crypto';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-authoring-unit-'));
const MCP = path.resolve('packages/production/src/authoring-mcp.ts');
const cfg = (o: Partial<AuthorConfig> = {}): AuthorConfig => ({
  exe: process.execPath, model: 'claude-opus-5-5', effort: 'max', timeoutMs: 10 * 60_000, maxTurns: 60, maxBudgetUsd: 40, mcpNode: process.execPath, mcpScript: MCP, lumreelsDir: tmp, consumedDir: path.join(tmp, 'consumed'), ...o,
});
const KEY = { ws: 'w', ch: 'c', requestId: 'r', requestDigest: 'd'.repeat(64) };
const SUB = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty' };
const script = (name: string, body: string) => {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, body);
  return f;
};
const ok = (c = cfg()) => ({ digest: authorDigest(c, KEY), approvedBy: 'owner' as const, approvedAt: '2026-12-10T00:00:00Z', note: 'FIXTURE' });

const bundle = CreativeBundleSchema.parse(structuredClone(CREATIVE_BUNDLE_EXAMPLE));
const measured = Object.fromEntries(bundle.beats.map((x, i) => [x.id, 2 + i]));
const PNG = makePng(1080, 1540);
const sha = crypto.createHash('sha256').update(PNG).digest('hex');
const media: Record<string, SceneMedia> = { 'a-proof': { bytes: PNG, ext: 'png', sha256: sha, kind: 'capture', credit: 'Recorded on this PC', width: 1080, height: 1540 } as SceneMedia };
const compiled = compileScene(bundle, { measuredVoiceSec: measured, media } as never);
function workspace(priorDir: string | null = null) {
  const ws = newAuthoringWorkspace(path.join(tmp, 'ws'));
  const lr = path.join(tmp, 'lumreels');
  fs.mkdirSync(path.join(lr, 'engine'), { recursive: true });
  fs.mkdirSync(path.join(lr, 'templates', 'guidance'), { recursive: true });
  fs.writeFileSync(path.join(lr, 'engine', 'AUTHORING.md'), '# authoring');
  fs.writeFileSync(path.join(lr, 'templates', 'guidance', '001.md'), '# style');
  fs.writeFileSync(path.join(lr, 'templates', 'catalog.json'), '[]');
  const r = buildAuthoringWorkspace({ workspace: ws, bundle, compiled, media, required: ['a-proof'], facts: [{ id: 'f1', text: 'FIXTURE', source: 'https://example.com', retrievedAt: '2026-12-08' }], brand: { background: '#0B0B0C', accent: '#C6FF00', text: '#F4F2EC' }, source: 'UNIT', refsDir: null, lumreelsDir: lr, audience: 'US freelancers', priorDir });
  return { ws, r };
}
const PAGE = (extra = '') => `<!doctype html><html><head><link rel="stylesheet" href="./lib/fonts/fonts.css"><script src="./lib/vendor/gsap.min.js"></script><script src="./lib/runtime/scene.js"></script><script src="./motion.js"></script></head><body><div id="root"><img id="p"></div><script>VideoScene.define({ setup: function () { document.getElementById("p").src = WR.media["a-proof"].src; }, render: function (t) { H.go(t); ${extra} } });</script></body></html>`;

describe('A7 quality-first: the authoring gate (single-use owner approval of the exact command + request)', () => {
  it('passes only with the owner approval of this exact digest, the subscription login and no API env', () => {
    expect(authorGateProblems(cfg(), KEY, ok(), {}, SUB)).toEqual([]);
    expect(authorGateProblems(cfg(), KEY, null, {}, SUB)).toEqual(['no owner approval for this authoring session']);
    expect(authorGateProblems(cfg({ effort: 'high' }), KEY, ok(), {}, SUB).join()).toMatch(/does not match/);
    expect(authorGateProblems(cfg(), { ...KEY, requestDigest: 'e'.repeat(64) }, ok(), {}, SUB).join()).toMatch(/does not match/);
    expect(authorGateProblems(cfg(), KEY, ok(), { ANTHROPIC_API_KEY: 'x' }, SUB).join()).toMatch(/subscription login only/);
    expect(authorGateProblems(cfg(), KEY, ok(), { ANTHROPIC_BASE_URL: 'http://x' }, SUB).join()).toMatch(/subscription login only/);
    expect(authorGateProblems(cfg(), KEY, ok(), {}, { ...SUB, authMethod: 'api_key' }).join()).toMatch(/claude\.ai subscription/);
    expect(authorGateProblems(cfg(), KEY, ok(), {}, { ...SUB, apiProvider: 'bedrock' }).join()).toMatch(/firstParty/);
    expect(authorGateProblems(cfg(), KEY, ok(), {}, null).join()).toMatch(/auth status unknown/);
    expect(authorGateProblems(cfg({ timeoutMs: 91 * 60_000 }), KEY, ok(cfg({ timeoutMs: 91 * 60_000 })), {}, SUB).join()).toMatch(/timeout/);
    expect(authorGateProblems(cfg({ maxTurns: 201 }), KEY, ok(cfg({ maxTurns: 201 })), {}, SUB).join()).toMatch(/max turns/);
    expect(authorGateProblems(cfg({ mcpScript: path.join(tmp, 'nope.ts') }), KEY, ok(cfg({ mcpScript: path.join(tmp, 'nope.ts') })), {}, SUB).join()).toMatch(/MCP server script is missing/);
    expect(authorGateProblems(cfg(), KEY, { ...ok(), approvedBy: 'agent' as never }, {}, SUB).join()).toMatch(/not from the owner/);
  });

  it('the digest pins the MCP server bytes: an edited tool server needs a new approval', () => {
    const copy = path.join(tmp, 'mcp-copy.ts');
    fs.copyFileSync(MCP, copy);
    const d0 = authorDigest(cfg({ mcpScript: copy }), KEY);
    fs.appendFileSync(copy, '\n// edited\n');
    expect(authorDigest(cfg({ mcpScript: copy }), KEY)).not.toBe(d0);
  });

  it('a gated session never spawns; an approved one spends the approval before the spawn, even when the child fails', async () => {
    const { ws } = workspace();
    const c = cfg({ exeArgs: [script('exit3.cjs', 'process.exit(3)')], consumedDir: path.join(tmp, 'consumed-1') });
    const blocked = await runAuthorSession(c, KEY, null, ws, path.join(tmp, 's0.jsonl'), { env: {}, auth: () => SUB, taskSha256: 't' });
    expect(blocked).toMatchObject({ outcome: 'BLOCKED' });
    expect(fs.existsSync(path.join(tmp, 's0.jsonl'))).toBe(false);
    const r = await runAuthorSession(c, KEY, ok(c), ws, path.join(tmp, 's1.jsonl'), { env: {}, auth: () => SUB, taskSha256: 't' });
    expect(r).toMatchObject({ outcome: 'ERROR', exitCode: 3, reason: expect.stringMatching(/no result event/) });
    expect(fs.existsSync(authorConsumedMarker(c, ok(c).digest))).toBe(true);
    const again = await runAuthorSession(c, KEY, ok(c), ws, path.join(tmp, 's2.jsonl'), { env: {}, auth: () => SUB, taskSha256: 't' });
    expect(again).toMatchObject({ outcome: 'BLOCKED', reason: expect.stringMatching(/single-use/) });
  });

  it('the child gets no API keys or tokens, only the minimal env', async () => {
    const { ws } = workspace();
    const out = path.join(tmp, 'env.json');
    const c = cfg({ exeArgs: [script('env.cjs', `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify(Object.keys(process.env)))`)], consumedDir: path.join(tmp, 'consumed-2') });
    await runAuthorSession(c, KEY, ok(c), ws, path.join(tmp, 's3.jsonl'), { env: { PATH: process.env.PATH ?? '', GITHUB_TOKEN: 'x', OPENAI_API_KEY: 'y', SOME_SECRET: 'z' }, auth: () => SUB, taskSha256: 't' });
    const keys = JSON.parse(fs.readFileSync(out, 'utf8')) as string[];
    expect(keys.some((k) => /TOKEN|API_KEY|SECRET/i.test(k))).toBe(false);
  });
});

describe('A7 quality-first: the authoring workspace', () => {
  it('holds the task, the measured data, viewable proof copies and engine docs; nothing of the repo', () => {
    const { ws, r } = workspace();
    expect(r.files).toBeGreaterThan(5);
    const top = fs.readdirSync(ws).sort();
    expect(top).toEqual(expect.arrayContaining(['TASK.md', 'wr-data.json', 'media', 'scene', 'engine-docs', '.wr']));
    expect(top).not.toContain('packages');
    const data = JSON.parse(fs.readFileSync(path.join(ws, 'wr-data.json'), 'utf8'));
    expect(data.beats.map((b: { id: string }) => b.id)).toEqual(bundle.beats.map((b) => b.id));
    expect(data.media['a-proof']).toMatchObject({ required: true });
    expect(fs.readFileSync(path.join(ws, data.media['a-proof'].viewCopy))).toEqual(PNG);
    const task = fs.readFileSync(path.join(ws, 'TASK.md'), 'utf8');
    expect(task).toMatch(/a-proof/);
    expect(task).toMatch(/render_preview/);
    // A7 CR-01: no fixed band; the agent places WR's overlay per beat inside the area no platform covers
    expect(task).toMatch(/There is no fixed brand row, caption band or kicker/);
    expect(task).toMatch(/scene\/presentation\.json/);
    expect(task).toMatch(/x 120-888 \(x <= 780 below y 840\), y 288-1248/);
    // A7 CR-04/07: code is readable proof, held still and whole, never clipped or flashed
    expect(task).toMatch(/held still and whole for >= 1\.2 s/);
    expect(task).toMatch(/Do not flash code nobody can read/);
    expect(data.captures).toEqual([]);
    // the context the tool server rebuilds the page from carries no inline base64 media
    expect(fs.readFileSync(path.join(ws, '.wr', 'context.json'), 'utf8')).not.toMatch(/iVBORw0KGgo/);
  });

  it('reads the page, own files and SFX; refuses odd names and folders; the safety check covers own files', () => {
    const { ws } = workspace();
    expect(readAuthoredComposition(ws).problems).toEqual(['scene/index.html was not written']);
    fs.writeFileSync(path.join(ws, 'scene', 'index.html'), PAGE());
    fs.writeFileSync(path.join(ws, 'scene', 'motion.js'), 'window.H = { go: function (t) {} };');
    fs.writeFileSync(path.join(ws, 'scene', 'sfx.json'), JSON.stringify([{ beatId: bundle.beats[0]!.id, at: 0.3, name: 'pop' }]));
    fs.writeFileSync(path.join(ws, 'scene', 'NOTES.md'), 'score 7');
    const r = readAuthoredComposition(ws);
    expect(r.problems).toEqual([]);
    expect(r.composition!.files).toEqual([{ path: 'motion.js', content: expect.stringContaining('H =') }]);
    expect(r.composition!.sfx).toHaveLength(1);
    expect(r.notes).toBe('score 7');
    const assetPaths = new Set([`assets/media-${sha.slice(0, 16)}.png`]);
    expect(compositionSafetyProblems(r.composition!.html, assetPaths, r.composition!.files)).toEqual([]);
    expect(compositionSafetyProblems(r.composition!.html, assetPaths, [{ path: 'motion.js', content: 'fetch("x")' }]).join()).toMatch(/motion\.js/);
    fs.writeFileSync(path.join(ws, 'scene', 'Bad Name.js'), '1');
    fs.mkdirSync(path.join(ws, 'scene', 'sub'));
    fs.writeFileSync(path.join(ws, 'scene', 'sfx.json'), '{');
    expect(readAuthoredComposition(ws).problems.join('\n')).toMatch(/Bad Name\.js: not an allowed own file name[\s\S]*sub: only plain files[\s\S]*sfx\.json/);
  });
});

describe('A7 quality-first: the agent’s tools', () => {
  it('check_page runs WR’s own checks on scene/; render_preview refuses an unsafe page without rendering', async () => {
    const { ws } = workspace();
    fs.writeFileSync(path.join(ws, 'scene', 'index.html'), PAGE());
    fs.writeFileSync(path.join(ws, 'scene', 'motion.js'), 'window.H = { go: function (t) {} };');
    let rendered = 0;
    const tools = new AuthoringTools(ws, tmp, async () => ((rendered++), { ok: false, log: '' }), async () => { throw new Error('no probe'); });
    expect(tools.checkPage()).toMatchObject({ ok: true });
    fs.writeFileSync(path.join(ws, 'scene', 'motion.js'), 'fetch("https://x")');
    expect(tools.checkPage().ok).toBe(false);
    expect(await tools.renderPreview(undefined)).toMatchObject({ ok: false, note: expect.stringMatching(/composition_safety/) });
    expect(rendered).toBe(0);
  });

  it('render_preview renders inside the workspace with the engine jailed to it and reports the proof measurement', async () => {
    const { ws } = workspace();
    fs.writeFileSync(path.join(ws, 'scene', 'index.html'), PAGE());
    fs.writeFileSync(path.join(ws, 'scene', 'motion.js'), 'window.H = { go: function (t) {} };');
    const seen: Array<{ jail: string; sceneDir: string; out: string }> = [];
    const runner = async (a: { sceneDir: string; out: string; jail: string }) => (seen.push(a), fs.writeFileSync(a.out, 'jpg'), { ok: true, log: 'CẢNH BÁO: FONT_FALLBACK x' });
    const probe = async (_d: string, _engine: string, targets: Array<{ id: string; src: string }>) => ({ version: 'wr.proof-probe/2', stepSec: 0.2, samples: 5, durationSec: 10, pageErrors: [], targets: targets.map((t) => ({ ...t, visibleSec: 1, longestRunSec: 1, firstVisibleAt: 2, maxWidthPx: 700, maxOpacity: 1, beats: [] })) }) as ProofReport;
    const tools = new AuthoringTools(ws, tmp, runner as never, probe as never);
    const r = (await tools.renderPreview([1, 2.5])) as Record<string, any>;
    expect(r.images).toEqual(['previews/p1-t1.00.jpg', 'previews/p1-t2.50.jpg']);
    expect(seen.every((s) => s.jail === ws && s.sceneDir.startsWith(path.join(ws, '.wr', 'preview')) && s.out.startsWith(ws))).toBe(true);
    // the preview scene is the production assembly: WR data + overlay injected, own file and proof asset shipped
    const sceneDir = seen[0]!.sceneDir;
    expect(fs.readFileSync(path.join(sceneDir, 'index.html'), 'utf8')).toMatch(/wr-cap|WR\b/);
    expect(fs.existsSync(path.join(sceneDir, 'motion.js'))).toBe(true);
    expect(fs.existsSync(path.join(sceneDir, 'assets', `media-${sha.slice(0, 16)}.png`))).toBe(true);
    expect(r.proof, JSON.stringify(r.proof)).toBeTruthy();
    expect(r.proof.problems.join()).toMatch(/a-proof: on screen 1s/);
    expect(r.warnings.join()).toMatch(/FONT_FALLBACK/);
    expect(r.previewsLeft).toBe(39);
  });

  it('serves MCP over stdio: initialize, tools/list, tools/call (a real child process)', async () => {
    const { ws } = workspace();
    fs.writeFileSync(path.join(ws, 'scene', 'index.html'), PAGE());
    fs.writeFileSync(path.join(ws, 'scene', 'motion.js'), 'window.H = { go: function (t) {} };');
    const p = spawn(process.execPath, [MCP, '--workspace', ws, '--lumreels', tmp], { stdio: ['pipe', 'pipe', 'pipe'] });
    const lines: string[] = [];
    let buf = '';
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      let k: number;
      while ((k = buf.indexOf('\n')) >= 0) (lines.push(buf.slice(0, k)), (buf = buf.slice(k + 1)));
    });
    const send = (m: unknown) => p.stdin.write(JSON.stringify(m) + '\n');
    const waitFor = async (id: number) => {
      for (let i = 0; i < 300; i++) {
        const hit = lines.map((l) => JSON.parse(l) as { id?: number }).find((m) => m.id === id);
        if (hit) return hit as Record<string, any>;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`no reply ${id}`);
    };
    try {
      send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
      expect((await waitFor(1)).result.serverInfo.name).toBe('wr-authoring');
      send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      expect((await waitFor(2)).result.tools.map((t: { name: string }) => t.name)).toEqual(['check_page', 'render_preview']);
      send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'check_page', arguments: {} } });
      const r = await waitFor(3);
      expect(r.result.isError).toBe(false);
      expect(JSON.parse(r.result.content[0].text)).toMatchObject({ ok: true });
      send({ jsonrpc: '2.0', id: 4, method: 'nope' });
      expect((await waitFor(4)).error.code).toBe(-32601);
      // nothing but JSON-RPC on stdout
      expect(lines.every((l) => l.startsWith('{"jsonrpc":"2.0"'))).toBe(true);
    } finally {
      p.kill();
    }
  }, 60_000);

  it('the in-process server answers unknown tools as errors', async () => {
    const { ws } = workspace();
    const i = new PassThrough();
    const o = new PassThrough();
    let got = '';
    o.on('data', (d: Buffer) => (got += d.toString('utf8')));
    serveAuthoringTools(new AuthoringTools(ws, tmp), i, o);
    i.write(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'bash', arguments: {} } }) + '\n');
    await new Promise((r) => setTimeout(r, 100));
    expect(JSON.parse(got.trim())).toMatchObject({ id: 9, result: { isError: true } });
  });
});

describe('A7 quality-first: proof problems', () => {
  const rep = (visibleSec: number, longestRunSec: number, pageErrors: string[] = []): ProofReport => ({ version: 'wr.proof-probe/2', stepSec: 0.2, samples: 10, durationSec: 30, pageErrors, targets: [{ id: 'a', src: 's', visibleSec, longestRunSec, firstVisibleAt: 1, maxWidthPx: 1000, maxOpacity: 1, beats: ['b1'] }] }) as ProofReport;
  it('a required picture must be on screen long enough in one run; optional pictures are not required; page errors count', () => {
    expect(proofProblems(rep(2, 1.2), ['a'])).toEqual([]);
    expect(proofProblems(rep(1.8, 1.8), ['a'])).toHaveLength(1);
    expect(proofProblems(rep(3, 1), ['a'])).toHaveLength(1);
    expect(proofProblems(rep(0, 0), [])).toEqual([]);
    expect(proofProblems(rep(3, 3), ['missing'])).toEqual(['missing: required proof picture is not in the page']);
    expect(proofProblems(rep(3, 3, ['TypeError: x']), ['a']).join()).toMatch(/page errors/);
  });
});

describe('A7 V3: a previous version the next session starts from (pinned by the approval digest)', () => {
  const prior = (name: string) => {
    const d = path.join(tmp, name);
    fs.mkdirSync(path.join(d, 'scene'), { recursive: true });
    fs.mkdirSync(path.join(d, 'frames'), { recursive: true });
    fs.writeFileSync(path.join(d, 'scene', 'index.html'), '<!doctype html><p>v2</p>');
    fs.writeFileSync(path.join(d, 'frames', 'sheet.jpg'), 'jpg');
    fs.writeFileSync(path.join(d, 'REVIEW.md'), '# review: fix the slow start');
    return d;
  };

  it('the digest binds the prior folder: none, this one, or an edited one are three different approvals', () => {
    const d = prior('prior-a');
    const none = authorDigest(cfg(), KEY);
    const withPrior = authorDigest(cfg({ priorDir: d }), KEY);
    expect(withPrior).not.toBe(none);
    expect(authorGateProblems(cfg({ priorDir: d }), KEY, ok(cfg({ priorDir: d })), {}, SUB)).toEqual([]);
    fs.writeFileSync(path.join(d, 'REVIEW.md'), '# review: edited after the approval');
    expect(authorDigest(cfg({ priorDir: d }), KEY)).not.toBe(withPrior);
    expect(authorGateProblems(cfg({ priorDir: d }), KEY, { ...ok(), digest: withPrior }, {}, SUB)).toContain('approved digest does not match the exact command and request that would run');
  });

  it('refuses a prior folder without a scene, with too many files, or that does not exist', () => {
    const empty = path.join(tmp, 'prior-empty');
    fs.mkdirSync(empty, { recursive: true });
    fs.writeFileSync(path.join(empty, 'REVIEW.md'), 'x');
    expect(priorTree(empty).problem).toBe('prior: no scene/index.html');
    expect(authorGateProblems(cfg({ priorDir: empty }), KEY, ok(cfg({ priorDir: empty })), {}, SUB)).toContain('prior: no scene/index.html');
    const big = prior('prior-big');
    for (let n = 0; n < PRIOR_LIMITS.maxFiles; n++) fs.writeFileSync(path.join(big, 'frames', `f${n}.jpg`), 'x');
    expect(priorTree(big).problem).toMatch(/^prior: over 60 files/);
    expect(priorTree(path.join(tmp, 'no-such-prior')).problem).toBe('prior: not a folder');
  });

  it('the workspace holds an exact copy as prior/ and the task says to start from it; without one the task never mentions it', () => {
    const d = prior('prior-b');
    const { ws } = workspace(d);
    expect(fs.readFileSync(path.join(ws, 'prior', 'scene', 'index.html'), 'utf8')).toBe('<!doctype html><p>v2</p>');
    expect(priorTree(path.join(ws, 'prior')).sha256).toBe(priorTree(d).sha256);
    const task = fs.readFileSync(path.join(ws, 'TASK.md'), 'utf8');
    expect(task).toMatch(/starting REFERENCE, not a template/);
    expect(task).toMatch(/REDESIGN any weak scene/);
    expect(task).toMatch(/prior\/REVIEW\.md/);
    expect(fs.readdirSync(path.join(ws, 'scene'))).toEqual([]);
    const plain = workspace().ws;
    expect(fs.existsSync(path.join(plain, 'prior'))).toBe(false);
    expect(fs.readFileSync(path.join(plain, 'TASK.md'), 'utf8')).not.toMatch(/prior\//);
  });
});

describe('A7 V4: the approval pins the code the session runs, not only the MCP entry file', () => {
  it('editing a module the MCP server imports (directly or through another) changes the digest', () => {
    const d = path.join(tmp, 'closure');
    fs.mkdirSync(path.join(d, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(d, 'mcp.ts'), "import { a } from './lib/a.ts';\nimport {\n  b,\n} from './b.ts';\nexport const x = a + b;\n");
    fs.writeFileSync(path.join(d, 'lib', 'a.ts'), "export { c as a } from './c.ts';\n");
    fs.writeFileSync(path.join(d, 'lib', 'c.ts'), 'export const c = 1;\n');
    fs.writeFileSync(path.join(d, 'b.ts'), 'export const b = 2;\n');
    const c = cfg({ mcpScript: path.join(d, 'mcp.ts') });
    expect(moduleClosure(c.mcpScript)).toMatchObject({ files: 4, unresolved: [] });
    // RCV-05: an import that resolves to no file is listed and refuses the session
    fs.writeFileSync(path.join(d, 'b.ts'), "export { z } from './gone.ts';\nexport const b = 2;\n");
    expect(moduleClosure(c.mcpScript).unresolved).toEqual(['gone.ts']);
    expect(authorGateProblems(c, KEY, { approvedBy: 'owner', digest: authorDigest(c, KEY) } as never, {}, { loggedIn: true, authMethod: 'claude.ai' } as never).join()).toMatch(/unresolved imports: gone.ts/);
    fs.writeFileSync(path.join(d, 'b.ts'), 'export const b = 2;\n');
    const d0 = authorDigest(c, KEY);
    fs.writeFileSync(path.join(d, 'lib', 'c.ts'), 'export const c = 3;\n');
    const d1 = authorDigest(c, KEY);
    expect(d1).not.toBe(d0);
    fs.writeFileSync(path.join(d, 'b.ts'), 'export const b = 4;\n');
    expect(authorDigest(c, KEY)).not.toBe(d1);
  });

  it('the real MCP server closure includes the proof probe and the TASK template (checked on a copy of the sources)', () => {
    // a mirrored tree: packages/production/src and packages/contracts (the @wr/contracts workspace package is pinned too)
    const root = path.join(tmp, 'repo-copy');
    const src = path.join(root, 'packages', 'production', 'src');
    const contracts = path.resolve(path.dirname(MCP), '..', '..', 'contracts');
    fs.cpSync(path.dirname(MCP), src, { recursive: true });
    fs.cpSync(contracts, path.join(root, 'packages', 'contracts'), { recursive: true, filter: (f) => !f.includes('node_modules') });
    const entry = path.join(src, path.basename(MCP));
    expect(moduleClosure(entry).sha256).toBe(moduleClosure(MCP).sha256);
    expect(moduleClosure(entry).files).toBeGreaterThanOrEqual(6);
    expect(moduleClosure(MCP).unresolved).toEqual([]);
    // only real statements count: an example inside a string or a template is not a dependency
    expect(importSpecifiers("import a from './a.ts';\nexport {\n  b,\n} from '../b.ts';\nimport './side.ts';\nconst m = await import('./dyn.ts');\nconst t = `use import * as T from './lib/x.js' here`;\nconst q = \"from './no.ts'\";\n")).toEqual(['./a.ts', '../b.ts', './side.ts', './dyn.ts']);
    for (const f of ['proof-probe.ts', 'authoring.ts', 'code-capture.ts', 'safe-zones.ts', '../../contracts/src/production.ts']) {
      const before = moduleClosure(entry).sha256;
      fs.appendFileSync(path.join(src, f), '\n// edited\n');
      expect(moduleClosure(entry).sha256, f).not.toBe(before);
    }
  });
});
