/**
 * WR-01.A7 Track B (R0) - import the converter output through the EXISTING owner CLI (`wr research import preview` ->
 * `wr research import commit --wait`) into the dedicated A7 data dir. No direct DB access, no parallel database.
 *
 *   node scripts/a7/import-via-cli.ts [--commit]
 *
 * Without --commit it only previews (receipts are still recorded by the CLI as PREVIEWED). With --commit it commits each
 * preview whose errors are all explainable (allow-list per file below); anything else is left uncommitted and reported.
 * Data dir is fixed to .tmp/a7-data (never the default .wr-data). Workspace wr01, channel work-rewired.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const DATA = path.join(ROOT, '.tmp', 'a7-data');
const IN = path.join(ROOT, '.tmp', 'a7-research-import');
const WS = 'wr01';
const CH = 'work-rewired';
const COMMIT = process.argv.includes('--commit');
if (path.basename(DATA) !== 'a7-data' || DATA.includes('.wr-data')) throw new Error('refusing: wrong data dir');

// Child env: inherit (PATH etc.) but drop WR_* so nothing can redirect the data dir or outbox. Never printed.
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^WR_/i.test(k)) env[k] = v;

interface CliResult { code: number; json: unknown; stderr: string }
function wr(...args: string[]): CliResult {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'apps', 'cli', 'src', 'main.ts'), '--data', DATA, '--ws', WS, '--json', ...args], { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let json: unknown = null;
  const out = (r.stdout ?? '').trim();
  try {
    json = out ? JSON.parse(out.split(/\r?\n/).filter(Boolean).pop()!) : null;
  } catch {
    json = { unparsed: out.slice(0, 2000) };
  }
  return { code: r.status ?? -1, json, stderr: (r.stderr ?? '').slice(0, 2000) };
}

interface Plan { file: string; schema: string; source: string; policy: 'REJECT_BATCH' | 'VALID_ROWS_ONLY'; allowed: Record<string, number>; extra?: string[]; label: string }
const trends = JSON.parse(fs.readFileSync(path.join(IN, 'trends-manifest.json'), 'utf8')) as { file: string; compatible: boolean; evidenceId: string; retrievedAt: string }[];
const plans: Plan[] = [
  { file: 'youtube-channels.csv', schema: 'wr.youtube-channels/1', source: 'youtube', policy: 'REJECT_BATCH', allowed: {}, label: 'A7 YT-US.02.A2 competitors (reference only)' },
  { file: 'youtube-videos-longform.csv', schema: 'wr.youtube-videos/1', source: 'youtube', policy: 'REJECT_BATCH', allowed: {}, label: 'A7 YT-US.02.A2 long-form refs (no metrics)' },
  // SH-58 / SH-60 belong to channels absent from 01_competitors.csv: the CLI gate rejects them (relevance is never invented).
  { file: 'youtube-videos-shorts.csv', schema: 'wr.youtube-videos/1', source: 'youtube', policy: 'VALID_ROWS_ONLY', allowed: { UNKNOWN_COMPETITOR: 2 }, label: 'A7 YT-US.02.A2 Shorts refs (no metrics)' },
  { file: 'evidence-day2.csv', schema: 'wr.evidence/1', source: 'manual', policy: 'REJECT_BATCH', allowed: {}, label: 'A7 YT-US.02.A2 evidence registry (policy-filtered)' },
  { file: 'evidence-day3.csv', schema: 'wr.evidence/1', source: 'manual', policy: 'REJECT_BATCH', allowed: {}, label: 'A7 YT-US.02.A3 evidence ids (reconstructed)' },
  ...trends.filter((t) => t.compatible).map((t): Plan => ({
    file: `trends/${t.file}`, schema: 'wr.trends-csv/1', source: 'google-trends', policy: 'REJECT_BATCH', allowed: {},
    extra: ['--geo', 'US', '--property', 'youtube', '--retrieved-at', t.retrievedAt], label: `A7 ${t.evidenceId} ${t.file}`.slice(0, 120),
  })),
];

const results: unknown[] = [];
const setup: unknown[] = [];
const chList = wr('channel', 'list');
setup.push({ step: 'channel list', code: chList.code });
if (!Array.isArray(chList.json) || !(chList.json as { id: string }[]).some((c) => c.id === CH)) {
  const c = wr('channel', 'create-sample');
  setup.push({ step: 'channel create-sample', code: c.code, channel: (c.json as { id?: string } | null)?.id ?? null, stderr: c.stderr || undefined });
}

for (const p of plans) {
  const pv = wr('research', 'import', 'preview', CH, '--schema', p.schema, '--source', p.source, '--policy', p.policy, '--class', 'OWNER_IMPORT', '--label', p.label, ...(p.extra ?? []), '--file', path.join(IN, p.file));
  const rec = (pv.json as { receipt?: Record<string, unknown> } | null)?.receipt ?? null;
  const errors = ((rec?.errors as { row: number; column: string | null; code: string; message: string }[]) ?? []);
  const codes: Record<string, number> = {};
  for (const e of errors) codes[e.code] = (codes[e.code] ?? 0) + 1;
  const explainable = Object.entries(codes).every(([k, n]) => p.allowed[k] === n) && Object.keys(p.allowed).every((k) => codes[k] === p.allowed[k]);
  const entry: Record<string, unknown> = {
    file: p.file, schema: p.schema, policy: p.policy, previewExit: pv.code, importId: rec?.importId ?? null, status: rec?.status ?? null, rowsTotal: rec?.rowsTotal ?? null, rowsValid: rec?.rowsValid ?? null,
    rowsRejected: rec?.rowsRejected ?? null, errorCodes: codes, errors: errors.slice(0, 10), duplicateOf: rec?.duplicateOf ?? null, sha256: rec?.contentSha256 ?? null, explainable, previewStderr: pv.stderr || undefined,
  };
  if (COMMIT && rec?.importId && explainable) {
    const cm = wr('research', 'import', 'commit', CH, String(rec.importId), '--wait');
    const j = cm.json as Record<string, unknown> | null;
    const after = wr('research', 'import', 'show', CH, String(rec.importId));
    const ar = after.json as Record<string, unknown> | null;
    entry.commit = { exit: cm.code, jobState: (j as { state?: string } | null)?.state ?? null, note: (j as { note?: string } | null)?.note ?? null, stderr: cm.stderr || undefined };
    entry.final = { status: ar?.status ?? null, observationsAdded: ar?.observationsAdded ?? null, reason: ar?.reason ?? null, duplicateOf: ar?.duplicateOf ?? null };
  } else if (COMMIT) entry.commit = { skipped: rec?.importId ? 'errors not in the explainable allow-list' : 'no import id (preview failed)' };
  results.push(entry);
  process.stdout.write(`${p.file}: preview exit ${pv.code} valid ${String(rec?.rowsValid)}/${String(rec?.rowsTotal)} codes ${JSON.stringify(codes)}${entry.final ? ` -> ${JSON.stringify(entry.final)}` : ''}\n`);
}

const counts = {
  status: wr('research', 'status', CH).json,
  competitors: (() => { const j = wr('research', 'competitors', 'list', CH).json; return Array.isArray(j) ? j.length : (j as { items?: unknown[] } | null)?.items?.length ?? j; })(),
  videos: (() => { const j = wr('research', 'videos', 'list', CH).json; return Array.isArray(j) ? j.length : (j as { items?: unknown[] } | null)?.items?.length ?? j; })(),
  evidence: (() => { const j = wr('research', 'evidence', 'list', CH).json; return Array.isArray(j) ? j.length : (j as { items?: unknown[] } | null)?.items?.length ?? j; })(),
  imports: wr('research', 'import', 'list', CH).json,
};
const out = { dataDir: path.relative(ROOT, DATA), workspace: WS, channel: CH, commitMode: COMMIT, setup, results, counts };
fs.writeFileSync(path.join(IN, COMMIT ? 'import-results-commit.json' : 'import-results-preview.json'), `${JSON.stringify(out, null, 2)}\n`);
process.stdout.write(`written ${COMMIT ? 'import-results-commit.json' : 'import-results-preview.json'}\n`);
