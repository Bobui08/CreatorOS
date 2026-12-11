/**
 * WR-01.A7 quality-first: the two tools the authoring agent gets (a minimal MCP server over stdio, newline-delimited
 * JSON-RPC, no dependencies). Started by Claude Code from the session's --mcp-config:
 *   node authoring-mcp.ts --workspace <ws> --lumreels <engine repo>
 *   check_page      WR's checks on scene/ (safety, numbers, SFX), as production will run them
 *   render_preview  assembles scene/ exactly as production does (WR data + captions/brand overlay), renders a 16-frame
 *                   grid or chosen seconds with the pinned LumReels preview IN ITS JAIL (the workspace), measures the proof
 *                   pictures with the proof probe, and returns image paths inside the workspace for the agent to Read.
 * It reads only the workspace and the engine; it writes only under <ws>/.wr/preview and <ws>/previews.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { CreativeBundle } from '@wr/contracts';
import type { BriefFact } from './scene-inputs.ts';
import { AUTHOR_LIMITS, readAuthoredComposition } from './authoring.ts';
import { assembleNativeScene, compositionChecks, type NativeCheck } from './native-composition.ts';
import { ENGINE_ENV_ALLOWLIST, minimalEnv } from './proc.ts';
import { probeProof, proofProblems, type RequiredCapture } from './proof-probe.ts';
import type { CompiledScene } from './scene-compiler.ts';
import type { SceneMedia } from './scene-shots.ts';

interface Ctx {
  bundle: CreativeBundle;
  compiled: CompiledScene;
  media: Record<string, { ext: SceneMedia['ext']; sha256: string; kind: SceneMedia['kind']; credit: string; width: number; height: number }>;
  facts: BriefFact[];
  brand: { background: string; accent: string; text: string } | null;
  source: string;
  required: string[];
  requiredText?: RequiredCapture[];
  forbidden?: string[];
}

export interface PreviewRunner {
  (args: { sceneDir: string; out: string; frame: number | null; jail: string; lumreelsDir: string; timeoutMs: number }): Promise<{ ok: boolean; log: string }>;
}

/** The real runner: the pinned engine's own preview.mjs, jailed to the workspace, minimal env, no shell. */
export const lumreelsPreview: PreviewRunner = ({ sceneDir, out, frame, jail, lumreelsDir, timeoutMs }) =>
  new Promise((resolve) => {
    const args = [path.join(lumreelsDir, 'engine', 'preview.mjs'), sceneDir, '-o', out, ...(frame === null ? [] : ['--frame', String(frame)])];
    const p = spawn(process.execPath, args, { cwd: lumreelsDir, env: minimalEnv(process.env, { LUMREELS_JAIL: jail }, [...ENGINE_ENV_ALLOWLIST, 'LUMREELS_JAIL']), shell: false, windowsHide: true });
    let log = '';
    p.stdout.on('data', (d: Buffer) => (log = (log + d.toString('utf8')).slice(-6000)));
    p.stderr.on('data', (d: Buffer) => (log = (log + d.toString('utf8')).slice(-6000)));
    const timer = setTimeout(() => p.kill(), timeoutMs);
    p.on('close', (code) => (clearTimeout(timer), resolve({ ok: code === 0 && fs.existsSync(out), log })));
    p.on('error', (e) => (clearTimeout(timer), resolve({ ok: false, log: e.message })));
  });

export class AuthoringTools {
  private previews = 0;
  private readonly ws: string;
  private readonly lumreelsDir: string;
  private readonly runner: PreviewRunner;
  private readonly probe: typeof probeProof;
  constructor(ws: string, lumreelsDir: string, runner: PreviewRunner = lumreelsPreview, probe: typeof probeProof = probeProof) {
    this.ws = ws;
    this.lumreelsDir = lumreelsDir;
    this.runner = runner;
    this.probe = probe;
  }

  private ctx(): Ctx {
    return JSON.parse(fs.readFileSync(path.join(this.ws, '.wr', 'context.json'), 'utf8')) as Ctx;
  }
  private mediaPaths(c: Ctx): Set<string> {
    return new Set(Object.values(c.media).map((m) => `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`));
  }

  checkPage(): { ok: boolean; checks: NativeCheck[]; problems: string[] } {
    const c = this.ctx();
    const r = readAuthoredComposition(this.ws);
    if (!r.composition) return { ok: false, checks: [], problems: r.problems };
    const checks = compositionChecks({ bundle: c.bundle, composition: r.composition, facts: c.facts, mediaPaths: this.mediaPaths(c), forbidden: c.forbidden ?? [] });
    return { ok: !r.problems.length && checks.every((x) => x.status === 'PASS'), checks, problems: r.problems };
  }

  async renderPreview(at: number[] | undefined): Promise<Record<string, unknown>> {
    if (this.previews >= AUTHOR_LIMITS.maxPreviews) return { ok: false, error: `preview budget used (${AUTHOR_LIMITS.maxPreviews} per session)` };
    const frames = (at ?? []).filter((x) => Number.isFinite(x)).slice(0, 8);
    const c = this.ctx();
    const r = readAuthoredComposition(this.ws);
    if (!r.composition) return { ok: false, problems: r.problems };
    const media: Record<string, SceneMedia> = {};
    for (const [id, m] of Object.entries(c.media)) {
      const name = `media-${m.sha256.slice(0, 16)}.${m.ext}`;
      media[id] = { bytes: fs.readFileSync(path.join(this.ws, '.wr', 'media', name)), ext: m.ext, sha256: m.sha256, kind: m.kind, credit: m.credit, width: m.width, height: m.height } as SceneMedia;
    }
    const assetFiles = Object.values(media).map((m) => ({ path: `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`, content: m.bytes.toString('base64'), encoding: 'base64' as const }));
    const compiled = { ...c.compiled, files: [...c.compiled.files, ...assetFiles] } as CompiledScene;
    const nat = assembleNativeScene({ bundle: c.bundle, composition: r.composition, compiled, media, facts: c.facts, brand: c.brand, source: c.source });
    const checks = nat.lineage.native!.checks;
    if (checks.some((x) => x.id === 'composition_safety' && x.status === 'FAIL')) return { ok: false, checks, note: 'fix composition_safety first: an unsafe page is not rendered' };
    this.previews++;
    const n = this.previews;
    const sceneDir = path.join(this.ws, '.wr', 'preview', String(n), 'scene');
    fs.mkdirSync(sceneDir, { recursive: true });
    for (const f of nat.files) {
      const abs = path.join(sceneDir, ...f.path.split('/'));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, 'encoding' in f && f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : f.content);
    }
    fs.mkdirSync(path.join(this.ws, 'previews'), { recursive: true });
    const images: string[] = [];
    const logs: string[] = [];
    for (const fr of frames.length ? frames : [null]) {
      const rel = `previews/p${n}-${fr === null ? 'grid' : `t${fr.toFixed(2)}`}.jpg`;
      const res = await this.runner({ sceneDir, out: path.join(this.ws, rel), frame: fr, jail: this.ws, lumreelsDir: this.lumreelsDir, timeoutMs: 8 * 60_000 });
      if (res.ok) images.push(rel);
      logs.push(...res.log.split(/\r?\n/).filter((l) => /FONT_|SHADER|lỗi|error|Error|cảnh báo/i.test(l)).slice(0, 12));
    }
    let proof: Record<string, unknown> | null = null;
    try {
      const targets = Object.entries(media).map(([id, m]) => ({ id, src: `assets/media-${m.sha256.slice(0, 16)}.${m.ext}` }));
      const beats = nat.lineage.beats.map((b) => ({ id: b.id, s: b.startSec, e: b.endSec }));
      const rep = await this.probe(sceneDir, path.join(this.lumreelsDir, 'engine'), targets, beats);
      proof = { targets: rep.targets, problems: proofProblems(rep, c.required, c.requiredText ?? []), pageErrors: rep.pageErrors };
    } catch (e) {
      proof = { error: (e as Error).message.slice(0, 300) };
    }
    return {
      ok: images.length > 0,
      images,
      note: frames.length ? 'Read each image path (full 1080x1920 frames, WR captions and brand drawn on top).' : 'Read the image: 16 frames, left to right, top to bottom, at i/16 of the duration (WR captions and brand drawn on top).',
      checks: checks.map((x) => `${x.id}: ${x.status}${x.detail ? ' - ' + x.detail : ''}`),
      warnings: [...new Set(logs)].slice(0, 20),
      proof,
      previewsLeft: AUTHOR_LIMITS.maxPreviews - this.previews,
    };
  }
}

const TOOLS = [
  { name: 'check_page', description: "Run WR's checks on scene/ (safety, numbers on screen, SFX) exactly as production will. Returns PASS/FAIL per check.", inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  {
    name: 'render_preview',
    description: 'Render scene/ with WR captions/brand on top. No arguments: one image with 16 frames across the video. With "at": full-size frames at those seconds (max 8). Also measures whether each proof picture is really visible. Returns image paths to Read.',
    inputSchema: { type: 'object', properties: { at: { type: 'array', items: { type: 'number' }, maxItems: 8, description: 'seconds to render as full frames' } }, additionalProperties: false },
  },
];

/** Serves the tools over newline-delimited JSON-RPC on stdin/stdout (the MCP stdio transport). */
export function serveAuthoringTools(tools: AuthoringTools, input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): void {
  const send = (m: unknown) => output.write(JSON.stringify(m) + '\n');
  const rl = readline.createInterface({ input });
  rl.on('line', async (line) => {
    let msg: { id?: number | string; method?: string; params?: { name?: string; arguments?: { at?: number[] }; protocolVersion?: string } };
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    const reply = (result: unknown) => msg.id !== undefined && send({ jsonrpc: '2.0', id: msg.id, result });
    if (msg.method === 'initialize') return reply({ protocolVersion: msg.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'wr-authoring', version: '1.0.0' } });
    if (msg.method === 'tools/list') return reply({ tools: TOOLS });
    if (msg.method === 'ping') return reply({});
    if (msg.method === 'tools/call') {
      try {
        const out = msg.params?.name === 'check_page' ? tools.checkPage() : msg.params?.name === 'render_preview' ? await tools.renderPreview(msg.params?.arguments?.at) : { ok: false, error: 'unknown tool' };
        return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], isError: (out as { ok?: boolean }).ok === false });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: `error: ${(e as Error).message.slice(0, 400)}` }], isError: true });
      }
    }
    if (msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'method not found' } });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k: string) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const ws = arg('--workspace');
  const lr = arg('--lumreels');
  if (!ws || !lr || !fs.existsSync(path.join(ws, '.wr', 'context.json'))) {
    process.stderr.write('usage: authoring-mcp.ts --workspace <ws> --lumreels <dir>\n');
    process.exit(2);
  }
  serveAuthoringTools(new AuthoringTools(path.resolve(ws), path.resolve(lr)));
}
