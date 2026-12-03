import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { CapabilitySnapshot, ProviderId } from '@wr/contracts';
import { childEnv } from './proc.ts';

/**
 * Read-only discovery (A1 §5): executable presence and `--version` only. No auth command, no model call, no account
 * data, no credential read. Billing eligibility stays UNKNOWN until an owner-approved verification (A4).
 */
const CANDIDATES: Record<ProviderId, { exe: string[]; extraDirs: string[] }> = {
  claude: { exe: ['claude', 'claude.exe', 'claude.cmd'], extraDirs: [path.join(os.homedir(), '.local', 'bin')] },
  antigravity: { exe: ['agy', 'agy.exe'], extraDirs: [path.join(os.homedir(), '.gemini', 'bin')] },
  codex: { exe: ['codex', 'codex.exe', 'codex.cmd'], extraDirs: [] },
};

function findExe(p: ProviderId): string | null {
  const dirs = [...(process.env.PATH ?? process.env.Path ?? '').split(path.delimiter), ...CANDIDATES[p].extraDirs].filter(Boolean);
  for (const d of dirs) for (const e of CANDIDATES[p].exe) {
    const f = path.join(d, e);
    try {
      if (fs.statSync(f).isFile()) return f;
    } catch {
      /* not here */
    }
  }
  return null;
}

export function discoverProviders(nowIso: string, opts: { runVersion?: boolean } = {}): CapabilitySnapshot[] {
  return (['claude', 'antigravity', 'codex'] as const).map((p) => {
    const exe = findExe(p);
    let version: string | null = null;
    if (exe && opts.runVersion !== false && !exe.endsWith('.cmd')) {
      const r = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 15_000, env: childEnv(), windowsHide: true, shell: false });
      version = (r.stdout || '').trim().split(/\r?\n/)[0]?.slice(0, 60) || null;
    }
    const home = os.homedir();
    return {
      provider: p,
      installed: exe ? 'INSTALLED' : 'NOT_INSTALLED',
      version,
      path: exe ? exe.replace(home, '~') : null,
      roles: exe ? ['research', 'script', 'scene', 'review', 'metadata'] : [],
      structuredOutput: 'UNKNOWN',
      authStatus: 'NOT_CHECKED',
      billingEligibility: 'UNKNOWN',
      circuit: 'CLOSED',
      smoke: 'NOT_RUN',
      liveAdapter: 'DISABLED',
      os: `${process.platform}-${process.arch}`,
      evidenceAt: nowIso,
      evidence: exe ? 'local executable + --version only (read-only discovery)' : 'not found on PATH or known install dirs',
    } satisfies CapabilitySnapshot;
  });
}
