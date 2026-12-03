/**
 * CR-A2-05: every test harness writes its reports to an isolated, untracked run directory by default
 * (`.tmp/runs/<kind>-<UTC stamp>-<pid>`). Accepted phase evidence is written only when the caller passes an
 * explicit `--out <dir>` (or the documented env var), so a routine run can never overwrite committed evidence.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function runId(kind: string, now = new Date()): string {
  return `${kind}-${now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}-${process.pid}`;
}

/** Resolve the output dir: explicit `--out` (relative to the repo root) wins, else a fresh isolated run dir. */
export function resolveOutDir(kind: string, argv: string[] = process.argv.slice(2), env?: string): string {
  const i = argv.indexOf('--out');
  const explicit = i >= 0 ? argv[i + 1] : env;
  const dir = explicit ? path.resolve(REPO_ROOT, explicit) : path.join(REPO_ROOT, '.tmp', 'runs', runId(kind));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
