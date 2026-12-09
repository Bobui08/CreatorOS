import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AppError, toApiError } from '@wr/contracts';
import { OwnerAuthority, importBundle, correlationId, type Clock } from '@wr/core';
import { AppService, LATEST_SCHEMA_VERSION, probeSchemaVersion, runWorker } from '@wr/service';
import { fixturePlan } from '@wr/planner';
import { WORK_REWIRED } from '@wr/testing';
import { RESEARCH_USAGE, researchCmd } from './research-cmd.ts';
import { PLANNER_USAGE, plannerCmd } from './planner-cmd.ts';
import { PRODUCTION_USAGE, productionCmd } from './production-cmd.ts';

/**
 * `wr` — owner CLI over the same AppService the dashboard uses (spec §12.5). The owner principal comes from the local
 * owner key file in the data dir; there is no `--by owner` flag. Exit codes: 0 ok, 1 domain error, 2 usage error,
 * 3 not found, 4 refused by policy/gate.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const EXIT: Record<string, number> = { NOT_FOUND: 3, FORBIDDEN: 4, LIVE_DISABLED: 4, GATE_BLOCKED: 4, APPROVAL_REQUIRED: 4, EMERGENCY_STOP: 4, PAUSED: 4, COST_NOT_AUTHORIZED: 4, SCOPE_VIOLATION: 4, VALIDATION_FAILED: 2, SOURCE_BLOCKED: 4, NETWORK_BLOCKED: 4 };

export interface CliIo {
  out: (s: string) => void;
  err: (s: string) => void;
}

/** Flags that never take a value: `wr --json jobs list x` must not read `jobs` as the value of --json. */
const BOOLEAN_FLAGS = new Set(['json', 'help', 'simulate', 'fixture', 'foreground', 'no-worker', 'no-publish', 'deactivate-source', 'discover', 'reclaim', 'live', 'wait', 'rebuild', 'run', 'yes']);

export function parse(argv: string[]) {
  const pos: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=', 2) as [string, string | undefined];
      if (v !== undefined) flags[k] = v;
      else if (!BOOLEAN_FLAGS.has(k) && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('--')) flags[k] = argv[++i]!;
      else flags[k] = true;
    } else pos.push(a);
  }
  return { pos, flags };
}

const USAGE = `wr — WR Studio (SIMULATION MODE; live publishing and live agents are disabled in A1)

  wr doctor                                   environment + safety checks
  wr start [--port 4410] [--foreground] [--no-worker]   start local server (manual; no OS auto-start)
  wr status | wr stop
  wr worker [--max-jobs N] [--idle-exit-ms N] run a standalone worker in the foreground
  wr channel list | show <ch> | create --file <json> | create-sample | edit <ch> --file <json> | pause <ch> | unpause <ch>
  wr plan propose <ch> <planId> (--file <json> | --fixture --start YYYY-MM-DD --days N)
  wr plan show <ch> <planId> [--version N] | approve <ch> <planId> <version> | revoke <ch> <authId> | export-authorization <ch> <authId> --out <file>
  wr run <ch> <planId> --simulate [--slot <slotId>] [--no-publish]
  wr jobs list <ch> [--state S] | show <ch> <jobId> | pause|resume|retry|cancel|resolve-permission|mark-manual-done <ch> <jobId>
  wr agent status [--discover] | reconnect <provider>
  wr publish preview <ch> <runId> | reconcile <ch> <intentId> | intents <ch>
  A5 publishing core (FIXTURE only; LIVE_PUBLISHING_READY = NO; nothing is ever uploaded or scheduled):
  wr publish capabilities | policy <ch> [set --file <json>] | manifest <ch> --file <wr.metadata-manifest/1>
  wr publish manifests <ch> | diff <ch> <fromDigest> <toDigest> | queue <ch> | dry-run <ch> <approvalId>
  wr publish playback <ch> <masterSha256> --statement "..." | playback-status <ch> <masterSha256>   (owner, exact master)
  wr publish approve <ch> --file <release-approval-scope.json> [--ttl-hours N] | revoke <ch> <approvalId> --reason "..."
  wr publish slot-release <ch> <manifestDigest> --plan-id P --plan-version N --plan-digest D --auth-id A --slot-id S --master <mp4> --inbox <dir>   (A7, untrusted)
  wr publish manual-export <ch> <manifestDigest> --out <dir> | record-manual <ch> <intentId> --url <post url> (OWNER_REPORTED)
  wr pause | resume | emergency-stop [--reason "..."] | emergency-clear
  wr export <outDir> [--deactivate-source] | import <bundleDir> <newDataDir> | activate [--evidence <text>] [--reclaim]
  wr audit [--limit N] | budget
  wr analytics youtube <ch> | import-outbox <ch> --dir <publisher outbox> | import-csv <ch> --channel <UC…> --file <Studio Table data.csv>   (A6, real data only; never invented)
  wr analytics learning <ch> [--slots N]   (A7, read-only: pillar decisions from real per-video values of slot-mapped videos; association only)
  wr db upgrade [--yes]                       upgrade an older database: refuses without --yes; writes a byte-exact backup first

${RESEARCH_USAGE}

${PLANNER_USAGE}

${PRODUCTION_USAGE}

Global: --data <dir> (default .wr-data or $WR_DATA_DIR), --json, --ws <workspaceId>`;

/** `opts.clock` is for tests only (a fixed clock instead of the system clock); the CLI binary never sets it and no flag or env var can. */
export async function runCli(argv: string[], io: CliIo = { out: (s) => process.stdout.write(s + '\n'), err: (s) => process.stderr.write(s + '\n') }, opts: { clock?: Clock } = {}): Promise<number> {
  const { pos, flags } = parse(argv);
  const json = flags.json === true;
  const dataDir = path.resolve(String(flags.data ?? process.env.WR_DATA_DIR ?? '.wr-data'));
  const show = (v: unknown, human?: (v: never) => string) => io.out(json || !human ? JSON.stringify(v, null, json ? 0 : 2) : human(v as never));
  const [cmd, sub, ...rest] = pos;
  if (!cmd || cmd === 'help' || flags.help) {
    io.out(USAGE);
    return cmd ? 0 : 2;
  }
  const need = (v: string | undefined, name: string): string => {
    if (!v) throw new AppError('VALIDATION_FAILED', `missing <${name}>\n\n${USAGE}`);
    return v;
  };
  const readJson = (f: string | true | undefined) => {
    if (typeof f !== 'string') throw new AppError('VALIDATION_FAILED', '--file <path.json> required');
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  };
  const runDir = path.join(dataDir, 'run');

  // Commands that do not open the service.
  if (cmd === 'start') return start(dataDir, flags, io);
  if (cmd === 'status' || cmd === 'stop') return statusOrStop(cmd, runDir, io, json);
  if (cmd === 'import') {
    const bundle = path.resolve(need(sub, 'bundleDir'));
    const target = path.resolve(need(rest[0], 'newDataDir'));
    if (fs.existsSync(path.join(target, 'wr.db'))) throw new AppError('TRANSFER_REJECTED', 'target already has a database (import only into a fresh location)');
    // R-01: do not create the target (or owner.key in it) before importBundle; it requires a fresh, empty location.
    const owner = OwnerAuthority.ephemeral().mintOwner('cli-import');
    const r = importBundle({ nowIso: () => new Date().toISOString(), nowMs: () => Date.now() } as never, owner, bundle, target);
    show({ imported: true, dataDir: target, state: 'IMPORTED_PENDING_RECONCILE', paused: true, manifest: { sourceHostId: r.manifest.sourceHostId, sourceDeactivated: r.manifest.sourceDeactivated, artifacts: r.manifest.artifacts.length } });
    return 0;
  }

  if (cmd === 'db') {
    if (sub !== 'upgrade') throw new AppError('VALIDATION_FAILED', 'usage: wr db upgrade --yes [--data <dir>]');
    const file = path.join(dataDir, 'wr.db');
    if (!fs.existsSync(file)) throw new AppError('VALIDATION_FAILED', 'no database in this data dir');
    const from = probeSchemaVersion(file);
    if (from >= LATEST_SCHEMA_VERSION) return show({ upgraded: false, version: from }), 0;
    if (flags.yes !== true) throw new AppError('VALIDATION_FAILED', `wr db upgrade changes this database (v${from} -> v${LATEST_SCHEMA_VERSION}). Stop the server first, then re-run with --yes; a byte-exact backup is written before anything changes.`);
    const backup = path.join(dataDir, `wr.v${from}.backup-${Date.now()}.db`);
    fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
    const up = new AppService({ dataDir, withOwnerAuthority: true, allowSchemaUpgrade: true, ...(opts.clock ? { clock: opts.clock } : {}) });
    const integrity = up.db.get<{ integrity_check: string }>('PRAGMA integrity_check')!.integrity_check;
    const fkViolations = up.db.all('PRAGMA foreign_key_check').length;
    up.close();
    show({ upgraded: true, from, to: LATEST_SCHEMA_VERSION, backup: path.basename(backup), integrity, fkViolations, restore: 'stop the server, delete wr.db-wal and wr.db-shm if present, then copy the backup file back over wr.db' });
    return integrity === 'ok' && fkViolations === 0 ? 0 : 1;
  }

  const svc = new AppService({ dataDir, withOwnerAuthority: true, workspaceId: typeof flags.ws === 'string' ? flags.ws : undefined, ...(opts.clock ? { clock: opts.clock } : {}) });
  const owner = svc.ownerPrincipal(`cli-${process.pid}`);
  const ws = svc.workspaceId;
  try {
    switch (cmd) {
      case 'doctor': {
        const nodeOk = Number(process.versions.node.split('.')[0]) >= 24;
        const h = svc.health();
        const envLeaks = Object.keys(process.env).filter((k) => /^(ANTHROPIC|OPENAI|GEMINI|GOOGLE_API|YOUTUBE|FACEBOOK|TIKTOK)_?.*(KEY|TOKEN|SECRET)/i.test(k));
        const checks = [
          { check: 'node >= 24', ok: nodeOk, detail: process.versions.node },
          { check: 'data dir writable', ok: true, detail: svc.dataDir },
          { check: 'schema migrated', ok: true, detail: 'latest' },
          { check: 'mode', ok: h.mode === 'SIMULATION', detail: h.mode },
          { check: 'live publishing', ok: h.livePublishing === false, detail: 'DISABLED' },
          { check: 'live agents', ok: h.liveAgents === false, detail: 'DISABLED (fixture providers only)' },
          { check: 'host activation', ok: h.host.activationState === 'ACTIVE', detail: h.host.activationState },
          { check: 'emergency stop', ok: true, detail: h.host.emergencyStop ? 'ON' : 'off' },
          { check: 'metered keys in env (never passed to agents)', ok: true, detail: envLeaks.length ? `${envLeaks.length} present, filtered` : 'none' },
          { check: 'OS auto-start / scheduler', ok: true, detail: 'NOT INSTALLED (manual start only)' },
          { check: 'dashboard build', ok: fs.existsSync(path.join(ROOT, 'apps', 'dashboard', 'dist', 'index.html')), detail: 'apps/dashboard/dist' },
        ];
        show(checks, (c: typeof checks) => c.map((x) => `${x.ok ? 'OK  ' : 'WARN'} ${x.check}: ${x.detail}`).join('\n'));
        return checks.every((c) => c.ok) ? 0 : 1;
      }
      case 'worker': {
        const ac = new AbortController();
        process.on('SIGINT', () => ac.abort());
        const r = await runWorker(svc, { workerId: `cli-w-${process.pid}`, signal: ac.signal, maxJobs: flags['max-jobs'] ? Number(flags['max-jobs']) : undefined, idleExitMs: flags['idle-exit-ms'] ? Number(flags['idle-exit-ms']) : undefined, log: (m) => io.out(`[worker] ${m}`) });
        show(r);
        return 0;
      }
      case 'channel': {
        if (sub === 'list') {
          show(svc.listChannels(owner, ws), (cs: Array<{ id: string; name: string; locale: string; timezone: string; paused: boolean; accounts: unknown[] }>) =>
            cs.length ? cs.map((c) => `${c.id}\t${c.name}\t${c.locale}\t${c.timezone}\t${c.paused ? 'PAUSED' : 'active'}\taccounts=${c.accounts.length}`).join('\n') : '(no channels)');
          return 0;
        }
        if (sub === 'show') return show(svc.getChannel(owner, ws, need(rest[0], 'ch'))), 0;
        if (sub === 'create') {
          const b = readJson(flags.file);
          return show(svc.createChannel(owner, ws, b.channel, b.brand, b.accounts ?? [])), 0;
        }
        if (sub === 'create-sample') {
          return show(svc.createChannel(owner, ws, WORK_REWIRED.channel, WORK_REWIRED.brand, [
            { id: 'wr-yt', platform: 'youtube', displayName: '@WorkRewiredMedia (UNVERIFIED)' },
            { id: 'wr-fb', platform: 'facebook', displayName: 'Work Rewired Page (UNVERIFIED)' },
            { id: 'wr-tt', platform: 'tiktok', displayName: 'Work Rewired TikTok (UNVERIFIED)' },
          ])), 0;
        }
        if (sub === 'edit') return show(svc.editChannel(owner, ws, need(rest[0], 'ch'), readJson(flags.file))), 0;
        if (sub === 'pause' || sub === 'unpause') {
          svc.pauseChannel(owner, ws, need(rest[0], 'ch'), sub === 'pause');
          return show({ channel: rest[0], paused: sub === 'pause' }), 0;
        }
        break;
      }
      case 'plan': {
        const ch = need(rest[0], 'ch');
        if (sub === 'propose') {
          const planId = need(rest[1], 'planId');
          let body: unknown;
          if (flags.fixture) {
            const c = svc.getChannel(owner, ws, ch);
            const platforms = [...new Set(c.accounts.map((a) => a.platform))] as Array<'youtube' | 'facebook' | 'tiktok'>;
            body = fixturePlan({ timezone: c.timezone, start: String(flags.start ?? new Date().toISOString().slice(0, 10)), days: Number(flags.days ?? 3), platforms, pillar: c.brand.profile.pillars[0]!, topicPrefix: c.name });
          } else body = readJson(flags.file);
          return show(svc.proposePlan(owner, ws, ch, planId, body)), 0;
        }
        if (sub === 'show') return show(svc.getPlan(owner, ws, ch, need(rest[1], 'planId'), flags.version ? Number(flags.version) : undefined)), 0;
        if (sub === 'approve') return show(svc.approvePlan(owner, ws, ch, need(rest[1], 'planId'), Number(need(rest[2], 'version')))), 0;
        if (sub === 'revoke') return show(svc.revoke(owner, ws, ch, need(rest[1], 'authId'))), 0;
        if (sub === 'export-authorization') {
          // A6 §5: file for the publisher's `import-plan` (untrusted there; the publisher prints the digest to type)
          const out = String(need(flags.out as string | undefined, '--out'));
          const x = svc.exportPlanAuthorization(owner, ws, ch, need(rest[1], 'authId'));
          fs.writeFileSync(out, JSON.stringify(x), { flag: 'wx' });
          return show({ ok: true, file: out, planId: x.plan.planId, version: x.plan.version, planDigest: x.plan.digest, next: `copy the file to <publisher root>\\inbox\\plan-authorization-${x.plan.digest}.json, then in the owner window: Invoke-Pub import-plan ${ws} ${ch} ${x.plan.digest}` }), 0;
        }
        if (sub === 'list') return show(svc.listPlans(owner, ws, ch)), 0;
        break;
      }
      case 'run': {
        const ch = need(sub, 'ch');
        const planId = need(rest[0], 'planId');
        if (flags.live) throw new AppError('LIVE_DISABLED', 'live runs are disabled in A1; use --simulate');
        if (!flags.simulate) throw new AppError('VALIDATION_FAILED', 'A1 requires --simulate');
        return show(svc.startRun(owner, ws, ch, { planId, slotId: typeof flags.slot === 'string' ? flags.slot : undefined, includePublish: !flags['no-publish'] })), 0;
      }
      case 'jobs': {
        const ch = need(rest[0], 'ch');
        if (sub === 'list') {
          show(svc.listJobs(owner, ws, ch, { state: typeof flags.state === 'string' ? flags.state : undefined }), (js: Array<{ id: string; kind: string; state: string; attempts: number }>) =>
            js.length ? js.map((j) => `${j.id}\t${j.kind}\t${j.state}\tattempts=${j.attempts}`).join('\n') : '(no jobs)');
          return 0;
        }
        if (sub === 'show') return show(svc.jobDetail(owner, ws, ch, need(rest[1], 'jobId'))), 0;
        if (sub && ['pause', 'resume', 'retry', 'cancel', 'resolve-permission', 'mark-manual-done'].includes(sub)) return show(svc.jobAction(owner, ws, ch, need(rest[1], 'jobId'), sub as 'pause')), 0;
        break;
      }
      case 'agent': {
        if (sub === 'status') return show(svc.agentStatus(owner, ws, { discover: flags.discover === true })), 0;
        if (sub === 'reconnect') {
          svc.reconnectProvider(owner, need(rest[0], 'provider'));
          return show({ reconnected: rest[0] }), 0;
        }
        break;
      }
      case 'publish': {
        // WR-01.A5 publishing core (FIXTURE only; nothing is ever sent). Read/propose + owner-only gates.
        const PA = svc.publishingA5;
        if (sub === 'capabilities') return show(PA.capabilities(owner)), 0;
        const ch = need(rest[0], 'ch');
        if (sub === 'policy') return show(rest[1] === 'set' ? PA.setPolicy(owner, ws, ch, readJson(flags.file)) : PA.policy(owner, ws, ch)), 0;
        if (sub === 'manifest') return show(PA.proposeManifest(owner, ws, ch, readJson(flags.file))), 0;
        if (sub === 'manifests') return show(PA.listManifests(owner, ws, ch)), 0;
        if (sub === 'diff') return show(PA.diff(owner, ws, ch, need(rest[1], 'fromDigest'), need(rest[2], 'toDigest'))), 0;
        if (sub === 'playback') return show(PA.recordPlayback(owner, ws, ch, need(rest[1], 'masterSha256'), String(need(flags.statement as string | undefined, '--statement')))), 0;
        if (sub === 'playback-status') return show(PA.playbackStatus(owner, ws, ch, need(rest[1], 'masterSha256'))), 0;
        if (sub === 'approve') return show(PA.approve(owner, ws, ch, readJson(flags.file), flags['ttl-hours'] ? Number(flags['ttl-hours']) : undefined)), 0;
        if (sub === 'revoke') return show(PA.revoke(owner, ws, ch, need(rest[1], 'approvalId'), String(flags.reason ?? 'owner revoke'))), 0;
        if (sub === 'queue') return show(PA.queue(owner, ws, ch)), 0;
        if (sub === 'dry-run') return show(PA.dryRun(owner, ws, ch, need(rest[1], 'approvalId'))), 0;
        if (sub === 'manual-export') return show(PA.manualExport(owner, ws, ch, need(rest[1], 'manifestDigest'), String(need(flags.out as string | undefined, '--out')))), 0;
        if (sub === 'slot-release') {
          // A7 S5: UNTRUSTED inbox submission for one plan slot (the publisher verifies; approves nothing)
          const ver = Number(need(flags['plan-version'] as string | undefined, '--plan-version'));
          return show(PA.slotRelease(owner, ws, ch, need(rest[1], 'manifestDigest'), { authorizationId: String(need(flags['auth-id'] as string | undefined, '--auth-id')), planId: String(need(flags['plan-id'] as string | undefined, '--plan-id')), planVersion: ver, planDigest: String(need(flags['plan-digest'] as string | undefined, '--plan-digest')), slotId: String(need(flags['slot-id'] as string | undefined, '--slot-id')) }, String(need(flags.master as string | undefined, '--master')), String(need(flags.inbox as string | undefined, '--inbox')))), 0;
        }
        if (sub === 'record-manual') return show(PA.recordManual(owner, ws, ch, need(rest[1], 'intentId'), { postUrl: flags.url ? String(flags.url) : undefined, remotePostId: flags['post-id'] ? String(flags['post-id']) : undefined, note: flags.note ? String(flags.note) : undefined })), 0;
        if (sub === 'preview') return show(svc.publishPreview(owner, ws, ch, need(rest[1], 'runId'))), 0;
        if (sub === 'reconcile') return show(svc.reconcile(owner, ws, ch, need(rest[1], 'intentId'))), 0;
        if (sub === 'intents') return show(svc.listIntents(owner, ws, ch)), 0;
        break;
      }
      case 'pause':
        return show(svc.setPaused(owner, true)), 0;
      case 'resume':
        return show(svc.setPaused(owner, false)), 0;
      case 'emergency-stop':
        return show(svc.emergencyStop(owner, true, typeof flags.reason === 'string' ? flags.reason : undefined)), 0;
      case 'emergency-clear':
        return show(svc.emergencyStop(owner, false)), 0;
      case 'export': {
        const r = await svc.exportWorkspace(owner, need(sub, 'outDir'), { deactivateSource: flags['deactivate-source'] === true, evidence: typeof flags.evidence === 'string' ? flags.evidence : undefined });
        return show({ dir: r.dir, sourceDeactivated: r.manifest.sourceDeactivated, artifacts: r.manifest.artifacts.length, logicalDigest: r.manifest.logicalDigest }), 0;
      }
      case 'activate':
        return show(svc.activateHost(owner, { evidence: typeof flags.evidence === 'string' ? flags.evidence : undefined, reclaim: flags.reclaim === true })), 0;
      case 'audit':
        return show(svc.auditLog(owner, ws, flags.limit ? Number(flags.limit) : 50)), 0;
      case 'budget':
        return show(svc.budget(owner, ws)), 0;
      case 'analytics': {
        // usage: wr analytics youtube <ch> | wr analytics youtube import-outbox <ch> --dir … | import-csv <ch> --channel … --file …
        // A7-24: wr analytics learning <ch> [--slots N] (read-only; real per-video values mapped to plan slots, association only)
        if (sub === 'learning') {
          if (flags.slots !== undefined && !(/^\d{1,2}$/.test(String(flags.slots)) && Number(flags.slots) <= 60)) throw new AppError('VALIDATION_FAILED', '--slots must be an integer 0..60');
          return show(svc.youtubeLearning(owner, ws, need(rest[0], 'ch'), flags.slots !== undefined ? { nextSlots: Number(flags.slots) } : {})), 0;
        }
        if (sub !== 'youtube') break;
        const verb = rest[0] === 'import-outbox' || rest[0] === 'import-csv' ? rest[0] : null;
        const ch = need(verb ? rest[1] : rest[0], 'ch');
        if (!verb) return show(svc.youtubeAnalytics(owner, ws, ch)), 0;
        if (verb === 'import-outbox') return show(svc.importYoutubeOutbox(owner, ws, ch, String(need(flags.dir as string | undefined, '--dir')))), 0;
        return show(svc.importYoutubeStudioCsv(owner, ws, ch, String(need(flags.channel as string | undefined, '--channel')), fs.readFileSync(String(need(flags.file as string | undefined, '--file')), 'utf8'))), 0;
      }
      case 'research':
        return await researchCmd(svc, owner, ws, [sub, ...rest].filter((x): x is string => x !== undefined), flags, show, readJson);
      case 'planner':
        return await plannerCmd(svc, owner, ws, [sub, ...rest].filter((x): x is string => x !== undefined), flags, show, readJson);
      case 'production':
        return await productionCmd(svc, owner, ws, [sub, ...rest].filter((x): x is string => x !== undefined), flags, show, readJson);
    }
    io.err(`unknown command: ${pos.join(' ')}\n\n${USAGE}`);
    return 2;
  } finally {
    svc.close();
  }
}

async function start(dataDir: string, flags: Record<string, string | true>, io: CliIo): Promise<number> {
  const port = Number(flags.port ?? 4410);
  const runDir = path.join(dataDir, 'run');
  const existing = readServer(runDir);
  if (existing && alive(existing.pid)) {
    io.out(`already running: http://127.0.0.1:${existing.port} (pid ${existing.pid})`);
    return 0;
  }
  const args = [path.join(ROOT, 'apps', 'server', 'src', 'main.ts'), '--data', dataDir, '--port', String(port)];
  if (flags['no-worker']) args.push('--no-worker');
  if (flags.foreground) {
    const { serve } = await import('@wr/server');
    await serve({ dataDir, port, worker: !flags['no-worker'] });
    io.out(`Open http://127.0.0.1:${port} and sign in with the token in ${path.join(runDir, 'login.token')}`);
    await new Promise(() => {});
  }
  fs.mkdirSync(runDir, { recursive: true });
  const log = fs.openSync(path.join(runDir, 'server.log'), 'a');
  const child = spawn(process.execPath, args, { detached: true, stdio: ['ignore', log, log], windowsHide: true });
  child.unref();
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const s = readServer(runDir);
    if (s && s.pid === child.pid) {
      io.out(`WR Studio (SIMULATION MODE) running: http://127.0.0.1:${port}  pid ${child.pid}\nLogin token: ${path.join(runDir, 'login.token')}`);
      return 0;
    }
  }
  io.err(`server did not report ready; see ${path.join(runDir, 'server.log')}`);
  return 1;
}

function readServer(runDir: string): { pid: number; port: number } | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(runDir, 'server.json'), 'utf8'));
  } catch {
    return null;
  }
}
function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function statusOrStop(cmd: 'status' | 'stop', runDir: string, io: CliIo, json: boolean): Promise<number> {
  const s = readServer(runDir);
  const running = !!s && alive(s.pid);
  if (cmd === 'status') {
    let health: unknown = null;
    if (running) {
      try {
        health = await (await fetch(`http://127.0.0.1:${s!.port}/api/health`, { headers: { host: `127.0.0.1:${s!.port}` } })).json();
      } catch {
        health = null;
      }
    }
    const v = { running, pid: running ? s!.pid : null, url: running ? `http://127.0.0.1:${s!.port}` : null, health };
    io.out(json ? JSON.stringify(v) : running ? `running ${v.url} pid ${v.pid}` : 'not running');
    return running ? 0 : 1;
  }
  if (!running) {
    io.out('not running');
    for (const f of ['server.json', 'server.pid', 'login.token', 'control.token']) fs.rmSync(path.join(runDir, f), { force: true });
    return 0;
  }
  const tok = fs.readFileSync(path.join(runDir, 'control.token'), 'utf8');
  await fetch(`http://127.0.0.1:${s!.port}/api/control/shutdown`, { method: 'POST', headers: { 'x-wr-control': tok } });
  for (let i = 0; i < 200 && alive(s!.pid); i++) await new Promise((r) => setTimeout(r, 100));
  io.out(alive(s!.pid) ? 'stop requested; still shutting down' : 'stopped');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await runCli(process.argv.slice(2));
  } catch (e) {
    const api = e instanceof AppError ? e.toApi(correlationId()) : toApiError(e, correlationId());
    process.stderr.write(`error ${api.code}: ${api.message}\n`);
    process.exitCode = EXIT[api.code] ?? 1;
  }
}
