/**
 * WR-01.A7 quality-first Professional Mode: the dedicated AUTHORING stage.
 *
 * Root cause of the weak one-shot pages: the production model wrote the whole video as one JSON string with no tools,
 * no references, no preview and no second look, while the interactive dev agent (same model family) iterated with
 * files, references and rendered frames. This stage gives the production model that loop, inside a box:
 *   - a fresh WORKSPACE folder (task, measured timing, proof pictures, executable reference scenes, engine docs);
 *   - Claude Code headless in --restricted mode: file tools only (Read, Write, Edit, Glob, Grep), confined to the
 *     workspace, reads and writes outside it blocked, no Bash, no web, no sub-agents, no hooks, no session kept;
 *   - two WR tools over a local MCP server (authoring-mcp.ts): check_page and render_preview (LumReels preview in
 *     its jail + the proof probe), so the agent sees its own frames and revises them;
 *   - one owner approval per session, bound to the exact command (digest) and the request; single use.
 * What the agent writes is only a proposal: production re-runs every check with its own data afterwards.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canonicalJson, sha256Hex, type CreativeBundle } from '@wr/contracts';
import type { BriefFact } from './scene-inputs.ts';
import { claudeExeSha256 } from './agent-claude-cli.ts';
import { AUTHORED_FILE, AUTHORED_LIMITS, NATIVE_LAYOUT, PRESENTATION_FILE, PRESENTATION_LIMITS, type AuthoredComposition } from './native-composition.ts';
import { minimalEnv } from './proc.ts';
import type { CompiledScene } from './scene-compiler.ts';
import type { SceneMedia } from './scene-shots.ts';
import { CUT_LIMITS, PROOF_LIMITS } from './proof-probe.ts';
import { CAPTURE_LIMITS, captureStatement, codeCaptureHtml } from './code-capture.ts';

export const AUTHORING_VERSION = 'wr.authoring/1' as const;
export const AUTHOR_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export const AUTHOR_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const AUTHOR_LIMITS = { minTimeoutMs: 5 * 60_000, maxTimeoutMs: 90 * 60_000, minTurns: 10, maxTurns: 200, maxPreviews: 40 } as const;
/** A7 V3: a previous version of THIS video (its scene, frames and an independent review) the next session starts from */
export const PRIOR_LIMITS = { maxFiles: 60, maxBytes: 30 * 1024 * 1024 } as const;
export const AUTHOR_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep'] as const;
export const AUTHOR_MCP_TOOLS = ['mcp__wr__check_page', 'mcp__wr__render_preview'] as const;

export interface AuthorConfig {
  exe: string;
  exeArgs?: string[];
  model: (typeof AUTHOR_MODELS)[number];
  effort: (typeof AUTHOR_EFFORTS)[number];
  timeoutMs: number;
  maxTurns: number;
  /** list-price stop checked by the CLI (subscription use is not billed per call) */
  maxBudgetUsd: number;
  /** node + the WR authoring MCP server script (absolute paths; part of the digest) */
  mcpNode: string;
  mcpScript: string;
  lumreelsDir: string;
  consumedDir: string;
  /** A7 V3: the previous version folder (copied into the workspace as prior/); its tree hash is part of the digest */
  priorDir?: string | null;
}
export interface AuthorApproval {
  digest: string;
  approvedBy: 'owner';
  approvedAt: string;
  note: string;
}
/** What the approval binds besides the command: this request (its digest), so one approval never authors another video. */
export interface AuthorRequestKey {
  ws: string;
  ch: string;
  requestId: string;
  requestDigest: string;
}

const WORKSPACE = '<WORKSPACE>';
/** The MCP config as passed on the command line; the workspace path is the only per-run value. */
export function authorMcpConfig(c: AuthorConfig, workspace: string): string {
  return JSON.stringify({ mcpServers: { wr: { type: 'stdio', command: c.mcpNode, args: [c.mcpScript, '--workspace', workspace, '--lumreels', c.lumreelsDir], env: {} } } });
}
const AUTHOR_SETTINGS = JSON.stringify({ disableAllHooks: true, permissions: { blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true, deny: ['Bash', 'WebFetch', 'WebSearch', 'Agent'] } });

export function authorArgv(c: AuthorConfig, workspace: string): string[] {
  return [
    '-p',
    '--model', c.model,
    '--effort', c.effort,
    '--output-format', 'stream-json', '--verbose',
    // file tools confined to the working directory (the workspace); command-running tools and WebFetch removed
    '--restricted',
    '--tools', AUTHOR_TOOLS.join(','),
    '--allowedTools', 'Read', 'Glob', 'Grep', 'Write(*)', 'Edit(*)', ...AUTHOR_MCP_TOOLS,
    '--disallowedTools', 'Bash', 'WebFetch', 'WebSearch', 'Agent', 'NotebookEdit',
    '--permission-mode', 'dontAsk',
    '--strict-mcp-config', '--mcp-config', authorMcpConfig(c, workspace),
    '--setting-sources', 'project',
    '--settings', AUTHOR_SETTINGS,
    '--disable-slash-commands',
    '--no-session-persistence',
    '--max-turns', String(c.maxTurns),
    '--max-budget-usd', String(c.maxBudgetUsd),
  ];
}

/** The owner approves THIS digest: exe (+hash), argv (workspace path as a placeholder), timeout, MCP server file hash, request. */
export function authorDigest(c: AuthorConfig, key: AuthorRequestKey): string {
  const mcpSha = fs.existsSync(c.mcpScript) ? sha256Hex(fs.readFileSync(c.mcpScript)) : 'missing';
  const prior = c.priorDir ? { prior: priorTree(c.priorDir).sha256 ?? 'invalid' } : {};
  return sha256Hex(canonicalJson({ v: AUTHORING_VERSION, exe: path.resolve(c.exe).toLowerCase(), exeSha256: claudeExeSha256(c.exe), exeArgs: c.exeArgs ?? [], argv: authorArgv(c, WORKSPACE), timeoutMs: c.timeoutMs, mcpScriptSha256: mcpSha, mcpCodeSha256: moduleClosure(c.mcpScript).sha256, request: key, ...prior }));
}

/**
 * A7 V4: the code the approval runs is the MCP server AND every local module it imports (the proof probe, the page checks,
 * this file with the TASK template), so all of it is pinned: editing any of them needs a new approval.
 */
/** The source entry of a workspace package (`@wr/x` -> packages/x, its package.json "exports" "."), found above `from`. */
function workspacePackageEntry(spec: string, from: string): string {
  const name = spec.slice('@wr/'.length);
  for (let d = path.dirname(from); ; d = path.dirname(d)) {
    const pj = path.join(d, 'packages', name, 'package.json');
    if (fs.existsSync(pj)) {
      try {
        const j = JSON.parse(fs.readFileSync(pj, 'utf8')) as { name?: string; exports?: string | Record<string, string> };
        const e = typeof j.exports === 'string' ? j.exports : j.exports?.['.'];
        if (j.name === spec && e) return path.resolve(path.dirname(pj), e);
      } catch { /* an unreadable package.json is pinned as missing below */ }
      return pj + '#unresolved';
    }
    if (path.dirname(d) === d) return `${spec}#unresolved`;
  }
}
/** Module specifiers of a TS/JS file's static import/export statements and dynamic import() calls. */
export function importSpecifiers(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/^[ \t]*(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|^[ \t]*import\s*['"]([^'"]+)['"]|(?<![\w`])import\s*\(\s*['"]([^'"]+)['"]\s*\)/gm)) out.push((m[1] ?? m[2] ?? m[3])!);
  return out;
}
/** RCV-05: `unresolved` lists relative or @wr imports that resolve to no file; the author gate refuses a session then. */
export function moduleClosure(entry: string): { sha256: string; files: number; unresolved: string[] } {
  const seen = new Map<string, string>();
  const stack = [path.resolve(entry)];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) {
      seen.set(f, 'missing');
      continue;
    }
    const src = fs.readFileSync(f);
    seen.set(f, sha256Hex(src));
    // RCV-05: only real import/export statements (at the start of a line) and dynamic import() calls; an example
    // inside a string or template (the TASK text) is not a dependency
    for (const spec of importSpecifiers(src.toString('utf8'))) {
      if (/^\.\.?\//.test(spec)) stack.push(path.resolve(path.dirname(f), spec));
      else if (/^@wr\/[a-z0-9-]+$/.test(spec)) stack.push(workspacePackageEntry(spec, f));
    }    // A7 review: workspace packages (@wr/contracts ...) are part of what runs, so they are pinned too

  }
  const base = path.dirname(path.resolve(entry));
  const list = [...seen].map(([f, h]) => [path.relative(base, f).replace(/\\/g, '/'), h] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { sha256: sha256Hex(canonicalJson(list)), files: list.length, unresolved: list.filter(([f, h]) => h === 'missing' || f.endsWith('#unresolved')).map(([f]) => f) };
}

/** Hash of a prior-version folder: every plain file's relative path and sha256 (no links, bounded size). */
export function priorTree(dir: string): { sha256: string | null; files: number; problem: string | null } {
  const list: Array<[string, string]> = [];
  let bytes = 0;
  const walk = (d: string, rel: string): string | null => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink()) return `prior: ${r} is a link`;
      if (st.isDirectory()) {
        const w = walk(p, r);
        if (w) return w;
        continue;
      }
      if (!st.isFile()) return `prior: ${r} is not a plain file`;
      bytes += st.size;
      if (list.length >= PRIOR_LIMITS.maxFiles || bytes > PRIOR_LIMITS.maxBytes) return `prior: over ${PRIOR_LIMITS.maxFiles} files or ${PRIOR_LIMITS.maxBytes} bytes`;
      list.push([r, sha256Hex(fs.readFileSync(p))]);
    }
    return null;
  };
  if (!fs.existsSync(dir) || !fs.lstatSync(dir).isDirectory() || fs.lstatSync(dir).isSymbolicLink()) return { sha256: null, files: 0, problem: 'prior: not a folder' };
  const problem = walk(dir, '');
  if (problem) return { sha256: null, files: list.length, problem };
  if (!list.some(([r]) => r === 'scene/index.html')) return { sha256: null, files: list.length, problem: 'prior: no scene/index.html' };
  return { sha256: sha256Hex(canonicalJson(list)), files: list.length, problem: null };
}
export const authorConsumedMarker = (c: AuthorConfig, digest: string) => path.join(c.consumedDir, `${digest}.consumed`);

export function authorGateProblems(c: AuthorConfig, key: AuthorRequestKey, approval: AuthorApproval | null, env: NodeJS.ProcessEnv, auth: { loggedIn?: boolean | null; authMethod?: string | null; apiProvider?: string | null } | null): string[] {
  const out: string[] = [];
  if (!approval) out.push('no owner approval for this authoring session');
  else if (approval.approvedBy !== 'owner') out.push('approval is not from the owner');
  else if (approval.digest !== authorDigest(c, key)) out.push('approved digest does not match the exact command and request that would run');
  if (approval && fs.existsSync(authorConsumedMarker(c, approval.digest))) out.push('approval is single-use and was already consumed');
  // RCV-05: the approved MCP server code must be a closed, fully resolved set of files (nothing unpinned)
  if (fs.existsSync(c.mcpScript)) {
    const un = moduleClosure(c.mcpScript).unresolved;
    if (un.length) out.push(`the MCP server code has unresolved imports: ${un.slice(0, 3).join(', ')}`);
  } else out.push('the MCP server script is missing');
  if (!(AUTHOR_MODELS as readonly string[]).includes(c.model)) out.push(`model ${c.model} is not an authoring model`);
  if (!(AUTHOR_EFFORTS as readonly string[]).includes(c.effort)) out.push(`effort ${c.effort} is not allowed`);
  if (c.timeoutMs < AUTHOR_LIMITS.minTimeoutMs || c.timeoutMs > AUTHOR_LIMITS.maxTimeoutMs) out.push(`timeout ${c.timeoutMs} ms outside [${AUTHOR_LIMITS.minTimeoutMs}, ${AUTHOR_LIMITS.maxTimeoutMs}]`);
  if (!Number.isInteger(c.maxTurns) || c.maxTurns < AUTHOR_LIMITS.minTurns || c.maxTurns > AUTHOR_LIMITS.maxTurns) out.push(`max turns ${c.maxTurns} outside [${AUTHOR_LIMITS.minTurns}, ${AUTHOR_LIMITS.maxTurns}]`);
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_BASE_URL) out.push('ANTHROPIC_API_KEY/AUTH_TOKEN/BASE_URL is set: authoring runs on the subscription login only (no paid API billing)');
  if (!auth) out.push('auth status unknown');
  else if (!auth.loggedIn || auth.authMethod !== 'claude.ai') out.push('needs the claude.ai subscription login');
  else if (auth.apiProvider && auth.apiProvider !== 'firstParty') out.push('needs the firstParty provider');
  if (!fs.existsSync(c.mcpScript)) out.push('the WR authoring MCP server script is missing');
  if (c.priorDir) {
    const t = priorTree(c.priorDir);
    if (t.problem) out.push(t.problem);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Workspace

export interface AuthoringInputs {
  workspace: string;
  bundle: CreativeBundle;
  compiled: CompiledScene;
  media: Readonly<Record<string, SceneMedia>>;
  /** brief artefact ids that must really be shown (brief.artefacts[].required) */
  required: readonly string[];
  /** RCV-01: the brief's AUDIENCE_PROOF code artefact ids (each must be shown as WR's capture) */
  requiredCode?: readonly string[];
  /** RCV-04: the brief's forbidden wording (checked on the page like in production) */
  forbidden?: readonly string[];
  facts: readonly BriefFact[];
  brand: { background: string; accent: string; text: string } | null;
  source: string;
  /** executable reference scenes (folders with index.html, preview.jpg, README.md) */
  refsDir: string | null;
  /** the pinned engine: its AUTHORING.md and template guidance are copied for reading */
  lumreelsDir: string;
  audience: string;
  /** A7 V3: the approved previous-version folder (the digest pins its tree hash) */
  priorDir?: string | null;
  /** A7 CR-04: the verified text of each code artefact the bundle shows (artefact id -> text, source path) */
  code?: Readonly<Record<string, { text: string; source: string }>>;
}

/** The 1-based line where `lines` (verbatim, indentation aside) start in `text`; null when they are not there in order. */
export function findSourceLines(text: string, lines: readonly string[]): number | null {
  const src = text.replace(/\r\n/g, '\n').split('\n');
  const want = lines.map((l) => l.trim());
  if (!want.length || !want[0]) return null;
  for (let i = 0; i + want.length <= src.length; i++) if (want.every((w, k) => src[i + k]!.trim() === w)) return i + 1;
  return null;
}

/**
 * A7 CR-04: a phone-size capture of every code shot in the bundle (`captures/<beat>-<n>.html`, WR's code capture with
 * file and line numbers). Pure data: the agent pastes the fragment; the proof probe measures it as readable proof text.
 */
export interface WorkspaceCapture { file: string; beat: string; artefactId: string; source: string; lines: string; rows: number; problems: string[]; html: string | null; text?: string }
export function workspaceCaptures(i: Pick<AuthoringInputs, 'bundle' | 'code'>): WorkspaceCapture[] {
  const out: WorkspaceCapture[] = [];
  for (const b of i.bundle.beats) {
    (b.shots ?? []).forEach((sh, n) => {
      const c = sh.code;
      if (!c) return;
      const file = `captures/${b.id}-${n + 1}.html`;
      const src = i.code?.[c.artefactId];
      if (!src) { out.push({ file, beat: b.id, artefactId: c.artefactId, source: c.artefactId, lines: '', rows: 0, problems: ['the code file is not available to the workspace'], html: null }); return; }
      const from = findSourceLines(src.text, c.lines);
      if (from === null) { out.push({ file, beat: b.id, artefactId: c.artefactId, source: src.source, lines: '', rows: 0, problems: ['the shot lines are not in the code file in order'], html: null }); return; }
      // A7 review: the same lines in two places would put the wrong line number on screen
      if (findSourceLines(src.text.split(/\r?\n/).slice(from).join('\n'), c.lines) !== null) { out.push({ file, beat: b.id, artefactId: c.artefactId, source: src.source, lines: '', rows: 0, problems: ['the shot lines occur more than once in the code file (line numbers would be ambiguous)'], html: null }); return; }
      const highlight = [...new Set(c.highlight ?? [])].sort((x, y) => x - y).filter((k) => k >= 0 && k < c.lines.length && c.lines[k]!.trim()).map((k) => ({ line: from + k, text: c.lines[k]!.trim() }));
      const cap = captureStatement(src.text, { source: src.source, fromLine: from, toLine: from + c.lines.length - 1, highlight });
      out.push({ file, beat: b.id, artefactId: c.artefactId, source: src.source, lines: `${cap.fromLine}-${cap.toLine}`, rows: cap.rows.length, problems: cap.problems, html: cap.problems.length ? null : codeCaptureHtml(cap, { id: `${b.id}-${n + 1}` }), text: cap.rows.map((r) => r.text).join('\n') });
    });
  }
  return out;
}

/**
 * RCV-01: the code proof a request MUST show comes from the brief (its AUDIENCE_PROOF code artefacts), not from the
 * captures that happened to build. A required artefact with no shot, or a shot whose capture failed, is a problem
 * (fail closed); every capture that did build is an exact obligation (RCV-02 identity).
 */
export function requiredCodeProof(requiredCodeIds: readonly string[], captures: readonly WorkspaceCapture[]): { expect: Array<{ captureId: string; artefactId: string; source: string; span: string; text: string }>; problems: string[] } {
  const expect: Array<{ captureId: string; artefactId: string; source: string; span: string; text: string }> = [];
  const problems: string[] = [];
  for (const id of requiredCodeIds) {
    const mine = captures.filter((c) => c.artefactId === id);
    if (!mine.length) { problems.push(`required code proof ${id}: no shot of the script shows it`); continue; }
    for (const c of mine) {
      if (!c.html || c.text === undefined) problems.push(`required code proof ${id} (${c.file}): no valid capture (${c.problems.slice(0, 2).join('; ') || 'not built'})`);
      else expect.push({ captureId: path.basename(c.file, '.html'), artefactId: id, source: c.source, span: c.lines, text: c.text });
    }
  }
  return { expect, problems };
}

const mediaSrc = (m: SceneMedia) => `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`;

/** Writes the workspace. Everything the agent may read is a COPY; production never reads back anything but scene/. */
export function buildAuthoringWorkspace(i: AuthoringInputs): { taskSha256: string; files: number } {
  const ws = i.workspace;
  if (fs.existsSync(ws) && fs.readdirSync(ws).length) throw new Error('authoring workspace must be new and empty');
  fs.mkdirSync(path.join(ws, 'scene'), { recursive: true });
  fs.mkdirSync(path.join(ws, 'media'), { recursive: true });
  fs.mkdirSync(path.join(ws, '.wr', 'media'), { recursive: true });
  const lin = i.compiled.lineage;
  const voiceAt = new Map((lin.voiceLines ?? []).map((v) => [v.beatId, v.t]));
  const beats = lin.beats.map((x) => {
    const b = i.bundle.beats.find((y) => y.id === x.id)!;
    return { id: x.id, s: x.startSec, e: x.endSec, voiceAt: voiceAt.get(x.id) ?? x.startSec, narration: b.narration, caption: b.caption, role: (b as { role?: string }).role ?? null, visual: (b as { visual?: unknown }).visual ?? null };
  });
  const media = Object.fromEntries(Object.entries(i.media).map(([id, m]) => [id, { src: mediaSrc(m), w: m.width, h: m.height, credit: m.credit, kind: m.kind, required: i.required.includes(id), viewCopy: `media/${id}.${m.ext}` }]));
  for (const [id, m] of Object.entries(i.media)) {
    fs.writeFileSync(path.join(ws, 'media', `${id}.${m.ext}`), m.bytes);
    fs.writeFileSync(path.join(ws, '.wr', 'media', path.basename(mediaSrc(m))), m.bytes);
  }
  const captures = workspaceCaptures(i);
  if (captures.some((c) => c.html)) fs.mkdirSync(path.join(ws, 'captures'), { recursive: true });
  for (const c of captures) if (c.html) fs.writeFileSync(path.join(ws, c.file), c.html + '\n');
  const data = { version: AUTHORING_VERSION, captures: captures.map(({ html, ...c }) => ({ ...c, ready: !!html })), totalSec: lin.totalSec, beats, captions: (lin as { captions?: unknown }).captions ?? null, facts: i.facts.map((f) => ({ id: f.id, text: f.text })), media, layout: NATIVE_LAYOUT, title: i.bundle.title, hook: i.bundle.hook, cta: i.bundle.cta, brand: i.brand, direction: (i.bundle as { direction?: unknown }).direction ?? null };
  fs.writeFileSync(path.join(ws, 'wr-data.json'), JSON.stringify(data, null, 2) + '\n');
  // what the MCP preview tool assembles with (a COPY: changing it changes only the agent's own previews)
  const compiledLite = { files: i.compiled.files.filter((f) => !(f as { encoding?: string }).encoding), lineage: i.compiled.lineage };
  const mediaMeta = Object.fromEntries(Object.entries(i.media).map(([id, m]) => [id, { ext: m.ext, sha256: m.sha256, kind: m.kind, credit: m.credit, width: m.width, height: m.height }]));
  fs.writeFileSync(path.join(ws, '.wr', 'context.json'), JSON.stringify({ bundle: i.bundle, compiled: compiledLite, media: mediaMeta, facts: i.facts, brand: i.brand, source: i.source, required: i.required, requiredText: requiredCodeProof(i.requiredCode ?? [], captures).expect, forbidden: i.forbidden ?? [] }) + '\n');
  if (i.refsDir && fs.existsSync(i.refsDir)) fs.cpSync(i.refsDir, path.join(ws, 'refs'), { recursive: true });
  if (i.priorDir) {
    const want = priorTree(i.priorDir);
    if (want.problem) throw new Error(want.problem);
    fs.cpSync(i.priorDir, path.join(ws, 'prior'), { recursive: true });
    // the copy must be exactly what the digest pinned
    if (priorTree(path.join(ws, 'prior')).sha256 !== want.sha256) throw new Error('prior: the copy differs from the folder');
  }
  const eng = path.join(ws, 'engine-docs');
  fs.mkdirSync(eng, { recursive: true });
  const authoring = path.join(i.lumreelsDir, 'engine', 'AUTHORING.md');
  if (fs.existsSync(authoring)) fs.copyFileSync(authoring, path.join(eng, 'AUTHORING.md'));
  const guidance = path.join(i.lumreelsDir, 'templates', 'guidance');
  if (fs.existsSync(guidance)) fs.cpSync(guidance, path.join(eng, 'template-guidance'), { recursive: true });
  const catalog = path.join(i.lumreelsDir, 'templates', 'catalog.json');
  if (fs.existsSync(catalog)) fs.copyFileSync(catalog, path.join(eng, 'template-catalog.json'));
  const task = authoringTask(i, data);
  fs.writeFileSync(path.join(ws, 'TASK.md'), task);
  let files = 0;
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : files++; };
  walk(ws);
  return { taskSha256: sha256Hex(task), files };
}

function authoringTask(i: AuthoringInputs, data: { beats: Array<{ id: string; s: number; e: number; narration: string }>; totalSec: number; media: Record<string, { src: string; required: boolean; viewCopy: string; credit: string; w: number; h: number }> }): string {
  const L = NATIVE_LAYOUT;
  const req = Object.entries(data.media).filter(([, m]) => m.required);
  const opt = Object.entries(data.media).filter(([, m]) => !m.required);
  return `# Task: design and build this video's frames (Work Rewired, Professional Mode)

You are the motion designer and editor. The script is approved and the narration is already recorded and MEASURED.
Your job is the picture: a vertical 1080x1920 short that a skilled technology video editor would be proud of, for
${i.audience}. Build it as a native LumReels scene, look at your own rendered frames, and revise until it is strong.

Title: ${i.bundle.title}
Length: ${data.totalSec.toFixed(2)} s (fixed by the measured voice).

## What you have (all inside this folder)
- \`wr-data.json\`: the measured beats (id, s, e in seconds, narration, caption), facts, proof pictures, layout, brand, the script's visual direction. At runtime the same data is \`window.WR\` (read-only).
- \`media/\`: the proof pictures, to LOOK at (Read the files). In the page use \`WR.media[id].src\` (never the media/ path).
- \`refs/\`: executable reference scenes. Each has \`index.html\` (source), \`preview.jpg\` (its real render, 16 frames) and \`README.md\`. Study the ones that fit; adapt ideas, do not copy layouts.
- \`engine-docs/AUTHORING.md\`: the LumReels scene contract (in Vietnamese). \`engine-docs/template-guidance/\` (143 style specs) and \`template-catalog.json\` (technique per template): use Grep to find techniques.
${i.priorDir ? `- \`prior/\`: the PREVIOUS VERSION of this same video: \`prior/scene/\` (its full source), \`prior/frames/\` (frames of its final render) and \`prior/REVIEW.md\` (an independent editor's review: what works and the defects to fix). The script and timings may have changed since: the beats below are the truth.\n` : ''}- Tools: \`mcp__wr__check_page\` (runs WR's checks on scene/) and \`mcp__wr__render_preview\` (renders frames of scene/ with WR's captions and brand on top, and measures whether proof pictures are really visible; returns image paths you then Read). You have no shell and no web.

## The beats (measured)
${data.beats.map((b) => `- ${b.id} ${b.s.toFixed(2)}-${b.e.toFixed(2)} s: "${b.narration}"`).join('\n')}

## Proof pictures
${req.length ? req.map(([id, m]) => `- REQUIRED ${id} (${m.w}x${m.h}, ${m.credit}): view \`${m.viewCopy}\``).join('\n') : '- none required'}
${opt.map(([id, m]) => `- optional ${id} (${m.w}x${m.h}, ${m.credit}): view \`${m.viewCopy}\``).join('\n')}
A REQUIRED picture must really be seen: an \`<img src="\${WR.media[id].src}">\` at least ${PROOF_LIMITS.minWidthPx} px wide on screen, opacity >= ${PROOF_LIMITS.minOpacity}, not covered by opaque layers, for >= ${PROOF_LIMITS.minVisibleSec} s in all and >= ${PROOF_LIMITS.minRunSec} s in one stretch, while the narration talks about it. Pictures drawn into canvas/WebGL or CSS backgrounds are not counted. Every text row of a picture must be shown WHOLE or not at all: a crop, pan or the frame edge that cuts a row for >= ${CUT_LIMITS.minRunSec} s blocks the video (render_preview lists cut rows with their times). A long row cannot be zoomed wider than the frame: frame several whole rows instead of a slice of one. You may crop/zoom/pan it (overflow hidden wrapper, transforms), add highlights, callouts and motion around it; never alter what it says or present invented screens as real.

## Hard rules (WR checks them; a failure blocks the video)
- Deliver \`scene/index.html\`: load \`./lib/fonts/fonts.css\`, \`./lib/vendor/gsap.min.js\`, \`./lib/runtime/scene.js\` in <head> (Three.js: \`import * as THREE from './lib/vendor/three.module.js'\` in a module script); one \`<div id="root">\`; call \`VideoScene.define({ setup, render(t) })\` exactly once, in index.html. Duration/size come from WR.
- Optional own files next to it: \`scene/<name>.js|css|svg|json\` (lowercase, max ${AUTHORED_LIMITS.maxFiles}); reference them as \`./<name>.js\`.
- render(t) draws the whole frame from t alone. No Math.random (use \`VideoScene.rng(seed)\`), no Date/performance.now, no timers/requestAnimationFrame, no CSS animations/transitions; GSAP timelines must be paused and seeked by t.
- Offline: no URLs, fetch, workers, storage, iframes, eval. No ids starting with \`wr-\`; never write to \`WR\`.
- The whole 1080x1920 frame is yours: full-screen visuals, macro and wide shots, split screens, layers, your own palette per scene. There is no fixed brand row, caption band or kicker; a kicker or label is optional, use one only when it helps.
- WR draws three things over your frame from its own reviewed overlay: the spoken captions, the brand mark and the AI-ASSISTED tag. Never draw them yourself. YOU place them per beat in \`scene/${PRESENTATION_FILE}\`: \`{"captions":{"default":{"style":"box","x":${L.zone.x0},"y":1080,"w":${L.zone.x1Low - L.zone.x0},"size":46,"align":"center","emphasis":false},"b2":{"style":"bare","x":${L.zone.x0},"y":${L.zone.y0 + 80},"w":600,"size":56,"align":"left","emphasis":true}},"brand":{"default":"top-left","b1":"none"},"disclosure":"top-right"}\`. Caption style box|plate|bare, size ${PRESENTATION_LIMITS.minSize}-${PRESENTATION_LIMITS.maxSize} px, width >= ${PRESENTATION_LIMITS.minW}, at most ${PRESENTATION_LIMITS.lines} lines; emphasis highlights numbers and words like never/every/only. Each caption block must stay inside the area that no platform's UI covers on Shorts, Reels or TikTok: x ${L.zone.x0}-${L.zone.x1} (x <= ${L.zone.x1Low} below y ${L.zone.lowFromY}), y ${L.zone.y0}-${L.zone.y1}. Put the caption where this beat's composition leaves room, and never under a proof picture or text the viewer must read. A caption never covers the brand mark or the AI-ASSISTED tag of its beat (each about 300 x 50 px in its corner of that area). The brand may be hidden in some beats (it must show in at least one, at top-left, top-right or bottom-left); the AI-ASSISTED tag always shows, never in the brand's corner. Visuals may use the whole frame, but keep text the viewer must read inside that same area.
- Every number you write as on-screen text must appear in a fact, the narration or a caption.
- Code or test output on screen is readable proof: use the ready phone-size captures in \`captures/\` (listed in wr-data.json: one statement each, ${CAPTURE_LIMITS.minFontPx}+ px type, file and line numbers, marks that never clip a glyph); paste the fragment as it is (you may move, scale up or animate its container). Any other code you show must carry \`data-proof-text\` (or be a <pre>/<code>). WR measures every proof line: it must be held still and whole for >= ${PROOF_LIMITS.minRunSec} s; a crop, a scroll or the frame edge must never hide characters of a still line; never put proof text under captions or labels; a scroll or wipe may cut rows only while moving and for < ${CUT_LIMITS.minRunSec} s. Do not flash code nobody can read.
- Text >= 30 px; main text >= 40 px; text the viewer must read stays inside the area above.
- WR measures the page: proof text that is covered, under 30 px on screen (scale included), outside that area, or under a mask or a non-inset clip-path fails; so does hiding, covering or restyling WR's captions, brand or AI-ASSISTED tag. No shadow DOM.
- \`scene/sfx.json\`: \`[{"beatId":"b1","at":0.4,"name":"whoosh","gain":-14}]\`, at = seconds into that beat, tied to real visual events. Names: whoosh swoosh swipe pop bubble water-drop click tick typing ding chime coin notification success error riser impact boom thud punch stamp glitch sparkle paper page-flip heartbeat camera-shutter zap braam hiss beep. Gain -30..-6.

## The quality bar (what "done" means)
Professional editorial quality, not a slide deck. For every beat: show the problem, the action, the transformation, the real result, why it matters. Use the frame: a clear primary subject, intentional scale, depth (foreground/midground/background), a camera that moves with purpose, transitions tied to the story, real interface motion where it helps, a first frame that hooks without sound, a payoff that lands.
Owner direction: the proof pictures are EVIDENCE, not the video. Do not turn the video into an engineering report: show code or test output in short,
purposeful moments (zoomed to the line that matters while the narration says it), never as a long static read. Turn the technical idea into a visual
story a US viewer gets without knowing the code: full-screen visual subjects, meaningful motion graphics, real software where it helps, GSAP and
Three.js where they serve the story (3D is not required in every shot), SFX tied to visual events, a strong visual-first hook, a clear practical
takeaway, a satisfying payoff. Keep every fact exactly as given. Judge from the rendered frames you Read, never from your own code or metadata.
Defects to hunt in your previews and fix: PowerPoint-like layouts, repeated text cards, same composition beat after beat, icon slides, unreadable or tiny screenshots, clipped labels, meaningless empty space, motion that means nothing, weak hook, weak payoff, generic CTA, text under 30 px, content under the captions, the same layout (label + object + caption) beat after beat, empty lower frame.

## How to work
1. Read wr-data.json, TASK.md, look at every media picture, skim refs/*/README.md and open the 2-3 most relevant references (source + preview.jpg).
${i.priorDir ? `   There is a previous version: use it as a starting REFERENCE, not a template. Read prior/REVIEW.md (it may carry the owner's direction), look at prior/frames/, read prior/scene/. Keep what works, fix every defect the review lists, and REDESIGN any weak scene (composition, motion, transitions, structure) instead of patching it, as long as every fact and proof rule holds.\n` : ''}2. Write \`scene/PLAN.md\`: per beat, the shot (what is on screen, camera, motion, transition, proof shown, SFX).
3. Build scene/index.html (+ own files). Run check_page until it passes.
4. render_preview with no arguments (16-frame grid) and Read the image. Critique it honestly against the bar. Then render_preview with \`at\` = specific seconds (shot boundaries, mid-shots, the hook at 0, the payoff) and Read those.
5. Revise and preview again. Do at least two full critique-and-revise rounds; keep going while a round still makes the video clearly better. A passing check_page is not the finish line: if the frames still look like slides, keep revising. Stop when it meets the bar or further rounds no longer help.
   Keep scene/ in a working, check-passing state after every round: if the session ends early (turns, time, quota), the last good version is what WR uses.
   The session has a hard wall-clock limit and a preview render takes minutes: have a complete, check-passing version of EVERY beat within the first third of your time, then spend the rest on critique rounds (fewer, targeted previews beat many full grids). An earlier session ran out of time mid-revision.
6. Finish with \`scene/NOTES.md\`: what each beat shows, your honest 1-10 score with reasons, and anything still weak.
`;
}

/** Reads the agent's deliverable from scene/ (proposal only; production re-checks everything). */
export function readAuthoredComposition(workspace: string): { composition: AuthoredComposition | null; problems: string[]; notes: string | null; plan: string | null } {
  const dir = path.join(workspace, 'scene');
  const problems: string[] = [];
  const idx = path.join(dir, 'index.html');
  const real = (p: string) => fs.lstatSync(p).isFile() && !fs.lstatSync(p).isSymbolicLink();
  if (!fs.existsSync(idx) || !real(idx)) return { composition: null, problems: ['scene/index.html was not written'], notes: null, plan: null };
  const html = fs.readFileSync(idx, 'utf8');
  if (html.length > AUTHORED_LIMITS.maxHtmlChars) problems.push(`scene/index.html is over ${AUTHORED_LIMITS.maxHtmlChars} chars`);
  const files: Array<{ path: string; content: string }> = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['index.html', 'sfx.json', 'PLAN.md', 'NOTES.md'].includes(e.name) || e.name === 'lib' || e.name === '.hyperframes') continue;
    const p = path.join(dir, e.name);
    if (!e.isFile() || !real(p)) {
      problems.push(`scene/${e.name}: only plain files next to index.html`);
      continue;
    }
    if (!AUTHORED_FILE.test(e.name)) {
      problems.push(`scene/${e.name}: not an allowed own file name`);
      continue;
    }
    files.push({ path: e.name, content: fs.readFileSync(p, 'utf8') });
  }
  let sfx: AuthoredComposition['sfx'] = [];
  const sp = path.join(dir, 'sfx.json');
  if (fs.existsSync(sp)) {
    try {
      const raw = JSON.parse(fs.readFileSync(sp, 'utf8')) as unknown;
      if (!Array.isArray(raw)) throw new Error('not an array');
      sfx = raw.slice(0, 80).map((x: { beatId?: unknown; at?: unknown; name?: unknown; gain?: unknown }) => ({ beatId: String(x.beatId), at: Number(x.at), name: x.name as AuthoredComposition['sfx'][number]['name'], ...(x.gain !== undefined ? { gain: Number(x.gain) } : {}) }));
    } catch (e) {
      problems.push(`scene/sfx.json: ${(e as Error).message}`.slice(0, 160));
    }
  }
  const txt = (n: string) => (fs.existsSync(path.join(dir, n)) ? fs.readFileSync(path.join(dir, n), 'utf8').slice(0, 20_000) : null);
  return { composition: { html, sfx, ...(files.length ? { files } : {}) }, problems, notes: txt('NOTES.md'), plan: txt('PLAN.md') };
}

// ---------------------------------------------------------------------------------------------------------------
// The session

export interface AuthorReceipt {
  version: typeof AUTHORING_VERSION;
  digest: string;
  model: string;
  effort: string;
  outcome: 'OK' | 'TIMEOUT' | 'CANCELLED' | 'ERROR' | 'BLOCKED';
  reason: string | null;
  /**
   * A7 CR-10: the session was stopped by the subscription's usage or rate limit (HTTP 429). The quota is shared with
   * every other Claude session of the account, so it can run out mid-session. Never retried, never moved to another
   * provider; a check-passing checkpoint is resumed only by the same approval, otherwise a new approval is needed.
   */
  quota?: boolean;
  exitCode: number | null;
  durationMs: number;
  numTurns: number | null;
  subtype: string | null;
  usage: { inputTokens: number | null; outputTokens: number | null; cacheReadTokens: number | null; cacheCreationTokens: number | null; listPriceUsd: number | null };
  toolUses: Record<string, number>;
  permissionDenials: number;
  taskSha256: string;
  approval: AuthorApproval | null;
}

/** Runs ONE approved authoring session in the workspace (cwd). The stream is written to `streamFile` (outside the workspace). */
export async function runAuthorSession(c: AuthorConfig, key: AuthorRequestKey, approval: AuthorApproval | null, workspace: string, streamFile: string, o: { env?: NodeJS.ProcessEnv; auth: () => { loggedIn?: boolean | null; authMethod?: string | null; apiProvider?: string | null } | null; signal?: AbortSignal; taskSha256: string }): Promise<AuthorReceipt> {
  const env = o.env ?? process.env;
  const digest = authorDigest(c, key);
  const base = { version: AUTHORING_VERSION, digest, model: c.model, effort: c.effort, taskSha256: o.taskSha256, approval } as const;
  const none = { inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheCreationTokens: null, listPriceUsd: null };
  const gate = authorGateProblems(c, key, approval, env, o.auth());
  if (gate.length) return { ...base, outcome: 'BLOCKED', reason: gate.join('; ').slice(0, 500), exitCode: null, durationMs: 0, numTurns: null, subtype: null, usage: none, toolUses: {}, permissionDenials: 0 };
  if (o.signal?.aborted) return { ...base, outcome: 'CANCELLED', reason: 'cancelled before dispatch', exitCode: null, durationMs: 0, numTurns: null, subtype: null, usage: none, toolUses: {}, permissionDenials: 0 };
  // single use: the marker is created exclusively BEFORE the spawn (a crash after this point still spends the approval)
  fs.mkdirSync(c.consumedDir, { recursive: true });
  fs.writeFileSync(authorConsumedMarker(c, approval!.digest), new Date().toISOString(), { flag: 'wx' });
  const t0 = Date.now();
  const out = fs.createWriteStream(streamFile, { flags: 'wx' });
  const tools: Record<string, number> = {};
  let result: Record<string, unknown> | null = null;
  let denials = 0;
  let buf = '';
  const child = spawn(c.exe, [...(c.exeArgs ?? []), ...authorArgv(c, workspace)], { cwd: workspace, env: minimalEnv(env), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.on('error', () => {});
  child.stdin.end('Read TASK.md in this folder and do the task it describes. Work only inside this folder.\n', 'utf8');
  let errTail = '';
  child.stdout.on('data', (d: Buffer) => {
    out.write(d);
    buf += d.toString('utf8');
    let k: number;
    while ((k = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, k);
      buf = buf.slice(k + 1);
      try {
        const ev = JSON.parse(line) as { type?: string; message?: { content?: Array<{ type?: string; name?: string }> }; subtype?: string };
        if (ev.type === 'assistant') for (const x of ev.message?.content ?? []) if (x.type === 'tool_use' && x.name) tools[x.name] = (tools[x.name] ?? 0) + 1;
        if (ev.type === 'result') result = ev as Record<string, unknown>;
        if (ev.type === 'system' && ev.subtype === 'permission_denied') denials++;
      } catch {
        /* not a JSON line */
      }
    }
  });
  child.stderr.on('data', (d: Buffer) => (errTail = (errTail + d.toString('utf8')).slice(-4000)));
  let timedOut = false;
  let cancelled = false;
  const kill = () => {
    try {
      if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      else child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  };
  const timer = setTimeout(() => ((timedOut = true), kill()), c.timeoutMs);
  const onAbort = () => ((cancelled = true), kill());
  o.signal?.addEventListener('abort', onAbort, { once: true });
  const exitCode = await new Promise<number | null>((resolve) => {
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code));
  });
  clearTimeout(timer);
  o.signal?.removeEventListener('abort', onAbort);
  await new Promise<void>((r) => out.end(r));
  const r = result as null | { subtype?: string; num_turns?: number; total_cost_usd?: number; is_error?: boolean; api_error_status?: number; result?: unknown; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }; permission_denials?: unknown[] };
  if (Array.isArray(r?.permission_denials)) denials = Math.max(denials, r!.permission_denials.length);
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const outcome: AuthorReceipt['outcome'] = timedOut ? 'TIMEOUT' : cancelled ? 'CANCELLED' : r && !r.is_error && r.subtype === 'success' ? 'OK' : 'ERROR';
  return {
    ...base,
    outcome,
    reason: outcome === 'OK' ? null : timedOut ? 'wall-clock timeout (process tree killed)' : cancelled ? 'cancelled' : errorReason(r, errTail),
    quota: outcome === 'ERROR' && (r?.api_error_status === 429 || /hit your [\w -]*limit|usage limit|rate.?limit/i.test(`${typeof r?.result === 'string' ? r.result : ''} ${errTail}`)),
    exitCode,
    durationMs: Date.now() - t0,
    numTurns: n(r?.num_turns),
    subtype: r?.subtype ?? null,
    usage: { inputTokens: n(r?.usage?.input_tokens), outputTokens: n(r?.usage?.output_tokens), cacheReadTokens: n(r?.usage?.cache_read_input_tokens), cacheCreationTokens: n(r?.usage?.cache_creation_input_tokens), listPriceUsd: n(r?.total_cost_usd) },
    toolUses: tools,
    permissionDenials: denials,
  };
}

/** A7 V4: an error result can carry subtype "success" (a usage limit ends the session with is_error + HTTP 429), so say what actually happened. */
function errorReason(r: null | { subtype?: string; is_error?: boolean; api_error_status?: number; result?: unknown }, errTail: string): string {
  if (!r) return `no result event ${redact(errTail).slice(-300)}`.trim();
  const status = typeof r.api_error_status === 'number' ? r.api_error_status : null;
  const text = r.is_error && typeof r.result === 'string' ? redact(r.result.replace(/\s+/g, ' ')).slice(0, 160) : '';
  const head = status === 429 ? 'usage or rate limit (HTTP 429)' : status ? `API error HTTP ${status}` : r.is_error && r.subtype === 'success' ? 'error result' : (r.subtype ?? 'error');
  return [head, text, redact(errTail).slice(-300)].filter(Boolean).join(': ').trim();
}

const redact = (s: string) => s.replace(/(sk-[A-Za-z0-9_-]{8,}|[A-Za-z0-9_-]{32,})/g, '<redacted>');

/** A fresh, empty workspace folder name under the system temp dir (outside the repo and the data dir). */
export function newAuthoringWorkspace(root = path.join(os.tmpdir(), 'wr-author')): string {
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, 'ws-'));
}
