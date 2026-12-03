import fs from 'node:fs';
import path from 'node:path';
import { backup } from 'node:sqlite';
import { AppError, canonicalJson, sha256Hex, TransferManifestSchema, type TransferManifest } from '@wr/contracts';
import { openDb, migrate, currentVersion, assertSafeRelPath, isInsideReal, renameWithRetry, writeFileAtomic, type Db } from '@wr/storage';
import type { Clock } from './clock.ts';
import { newId } from './clock.ts';
import { getHostState } from './host.ts';
import { requireOwner, type Principal } from './auth.ts';

const EXCLUDED_TABLES = new Set(['schema_migrations', 'host_state', 'sqlite_sequence']);

/** Order-independent logical digest of every data table (rows sorted by canonical form). */
export function logicalDigest(db: Db): string {
  const tables = db.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).map((t) => t.name).filter((n) => !EXCLUDED_TABLES.has(n));
  const parts: string[] = [];
  for (const t of tables) {
    // Table identifiers come from sqlite_master (identifiers cannot be bound). wr-lint-allow: no-sql-interp-user
    const rows = db.all(`SELECT * FROM "${t.replace(/"/g, '')}"`).map((r) => canonicalJson({ ...r }));
    rows.sort();
    parts.push(`${t}:${sha256Hex(rows.join('\n'))}:${rows.length}`);
  }
  return sha256Hex(parts.join('\n'));
}

function walk(dir: string, base = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isSymbolicLink()) throw new AppError('TRANSFER_REJECTED', 'symlink/junction inside artifact tree');
    if (e.isDirectory()) out.push(...walk(abs, base));
    else if (e.isFile()) out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out.sort();
}

export interface ExportOpts {
  dataDir: string;
  artifactsRoot: string;
  outDir: string;
  workspaceId: string;
  deactivateSource: boolean;
  evidence?: string;
}

/**
 * Consistent export (CR-03): requires quiescence (paused or emergency-stopped, zero RUNNING jobs), optionally deactivates
 * this host first, takes an online SQLite backup (never copies live WAL files), hashes artifacts, writes a manifest and
 * renames the staging dir atomically. Secrets are never part of the bundle (the owner key lives outside the DB).
 */
export async function exportBundle(db: Db, clock: Clock, principal: Principal, o: ExportOpts): Promise<{ dir: string; manifest: TransferManifest }> {
  requireOwner(principal, 'export');
  const host = getHostState(db);
  if (!host.globalPause && !host.emergencyStop) throw new AppError('TRANSFER_REJECTED', 'source not quiescent: pause the system (wr pause) before export');
  const running = db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE state = 'RUNNING'`)!;
  if (Number(running.n) > 0) throw new AppError('TRANSFER_REJECTED', `source not quiescent: ${running.n} job(s) still RUNNING`);
  // A2-F03: research jobs write staged/export files too; a RUNNING one makes the source non-quiescent.
  const rRunning = db.get<{ n: number }>(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'research_jobs'`)!.n
    ? db.get<{ n: number }>(`SELECT count(*) AS n FROM research_jobs WHERE state = 'RUNNING'`)!
    : { n: 0 };
  if (Number(rRunning.n) > 0) throw new AppError('TRANSFER_REJECTED', `source not quiescent: ${rRunning.n} research job(s) still RUNNING`);
  if (fs.existsSync(o.outDir)) throw new AppError('TRANSFER_REJECTED', 'export destination already exists');
  const before = getHostState(db);
  let deactivated = false;
  const staging = `${o.outDir}.staging-${newId('x')}`;
  try {
    // Deactivate FIRST (re-review N-1): a DEACTIVATED host never claims side-effect jobs, so nothing can publish on the
    // source while the async backup runs, even if the owner resumes mid-export. R-11: if anything below fails, the
    // previous activation state is restored, so a failed export never leaves the source deactivated.
    if (o.deactivateSource) {
      db.run(`UPDATE host_state SET activation_state = 'DEACTIVATED', deactivated_at = ?, deactivation_evidence = ?, updated_at = ? WHERE id = 1`, [clock.nowIso(), o.evidence ?? 'exported with --deactivate-source', clock.nowIso()]);
      deactivated = true;
    }
    fs.mkdirSync(path.join(staging, 'artifacts'), { recursive: true });
    db.exec('PRAGMA wal_checkpoint(PASSIVE)');
    const dbFile = path.join(staging, 'wr.db');
    await backup(db.raw(), dbFile);
    const dbBuf = fs.readFileSync(dbFile);
    const snap = openDb(dbFile, { readOnly: true });
    let ld: string;
    try {
      ld = logicalDigest(snap);
    } finally {
      snap.close();
    }
    for (const ext of ['-wal', '-shm']) if (fs.existsSync(dbFile + ext)) fs.rmSync(dbFile + ext);
    const artifacts: TransferManifest['artifacts'] = [];
    const wsRoot = path.join(o.artifactsRoot, o.workspaceId);
    for (const rel of walk(wsRoot)) {
      if (rel.split('/').includes('_attempts') || rel.split('/').includes('_quarantine')) continue;
      const src = path.join(wsRoot, ...rel.split('/'));
      const dst = path.join(staging, 'artifacts', ...rel.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      const b = fs.readFileSync(dst);
      artifacts.push({ file: `artifacts/${rel}`, sha256: sha256Hex(b), bytes: b.length });
    }
    const unresolved = db.all<{ workspace_id: string; channel_id: string; id: string; state: string }>(
      `SELECT workspace_id, channel_id, id, state FROM publish_intents WHERE state IN ('UPLOAD_STARTED','UPLOAD_ACCEPTED','PROCESSING','RECONCILE_REQUIRED')`,
    );
    const remote = db.all<{ channel_id: string; id: string; destination: string; remote_scheduled_for: string | null }>(`SELECT channel_id, id, destination, remote_scheduled_for FROM publish_intents WHERE state = 'REMOTE_SCHEDULED'`);
    const after = getHostState(db);
    const manifest = TransferManifestSchema.parse({
      schemaVersion: 'wr.transfer/1.0',
      dbSchemaVersion: currentVersion(db),
      workspaceId: o.workspaceId,
      sourceHostId: after.hostId,
      createdAt: clock.nowIso(),
      sourceDeactivated: after.activationState === 'DEACTIVATED',
      sourceDeactivatedAt: after.deactivatedAt,
      db: { file: 'wr.db', sha256: sha256Hex(dbBuf), bytes: dbBuf.length },
      logicalDigest: ld,
      artifacts,
      unresolvedIntents: unresolved.map((u) => ({ channelId: u.channel_id, intentId: u.id, state: u.state })),
      remoteSchedules: remote.map((r) => ({ channelId: r.channel_id, intentId: r.id, destination: r.destination, scheduledFor: r.remote_scheduled_for })),
      secretsIncluded: false,
    });
    writeFileAtomic(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2));
    renameWithRetry(staging, o.outDir);
    return { dir: o.outDir, manifest };
  } catch (e) {
    // Restore first (re-review D-3): a cleanup failure (e.g. EBUSY on Windows) must never leave the source deactivated.
    if (deactivated) {
      db.run(`UPDATE host_state SET activation_state = ?, deactivated_at = ?, deactivation_evidence = ?, updated_at = ? WHERE id = 1`, [before.activationState, before.deactivatedAt, before.deactivationEvidence, clock.nowIso()]);
    }
    try {
      fs.rmSync(staging, { recursive: true, force: true });
    } catch {
      /* best effort: a leftover *.staging-* dir is never treated as a bundle (no manifest rename happened) */
    }
    throw e;
  }
}

/**
 * Import into a FRESH data dir. Every file is validated (relative path, containment, size, SHA-256); unexpected files,
 * traversal, links, corrupt DB or newer schema are rejected. The imported host starts IMPORTED_PENDING_RECONCILE with
 * global pause on: publishing stays disabled until the owner activates after reconciling (activateImportedHost).
 */
export function importBundle(clock: Clock, principal: Principal, bundleDir: string, targetDataDir: string): { manifest: TransferManifest; dbFile: string } {
  requireOwner(principal, 'import');
  const mf = path.join(bundleDir, 'manifest.json');
  if (!fs.existsSync(mf)) throw new AppError('TRANSFER_REJECTED', 'manifest.json missing');
  let manifest: TransferManifest;
  try {
    manifest = TransferManifestSchema.parse(JSON.parse(fs.readFileSync(mf, 'utf8')));
  } catch {
    throw new AppError('TRANSFER_REJECTED', 'manifest invalid or wrong schema version');
  }
  const listed = new Set<string>(['manifest.json', manifest.db.file, ...manifest.artifacts.map((a) => a.file)]);
  for (const f of walk(bundleDir)) if (!listed.has(f)) throw new AppError('TRANSFER_REJECTED', `unexpected file in bundle: ${f}`);
  for (const f of [manifest.db, ...manifest.artifacts]) {
    assertSafeRelPath(f.file);
    const abs = path.join(bundleDir, ...f.file.split('/'));
    if (!fs.existsSync(abs) || !isInsideReal(bundleDir, abs)) throw new AppError('TRANSFER_REJECTED', `missing or escaping file: ${f.file}`);
    const b = fs.readFileSync(abs);
    if (b.length !== f.bytes || sha256Hex(b) !== f.sha256) throw new AppError('TRANSFER_REJECTED', `hash/size mismatch: ${f.file}`);
  }
  if (fs.existsSync(path.join(targetDataDir, 'wr.db'))) throw new AppError('TRANSFER_REJECTED', 'target already has a database (import only into a fresh location)');
  const staging = `${targetDataDir}.import-${newId('x')}`;
  fs.mkdirSync(staging, { recursive: true });
  try {
    const dbFile = path.join(staging, 'wr.db');
    fs.copyFileSync(path.join(bundleDir, manifest.db.file), dbFile);
    const db = openDb(dbFile);
    try {
      const v = currentVersion(db);
      if (v !== manifest.dbSchemaVersion) throw new AppError('TRANSFER_REJECTED', 'DB schema version differs from manifest');
      if (logicalDigest(db) !== manifest.logicalDigest) throw new AppError('TRANSFER_REJECTED', 'logical DB digest mismatch');
      migrate(db);
      db.run(
        `UPDATE host_state SET host_id = ?, activation_state = 'IMPORTED_PENDING_RECONCILE', global_pause = 1, emergency_stop = 0, deactivated_at = NULL, deactivation_evidence = ?, updated_at = ? WHERE id = 1`,
        [`host-${newId('h').slice(2)}`, `imported from ${manifest.sourceHostId}; source deactivated in bundle: ${manifest.sourceDeactivated}`, clock.nowIso()],
      );
    } finally {
      db.close();
    }
    for (const a of manifest.artifacts) {
      const dst = path.join(staging, ...a.file.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.join(bundleDir, ...a.file.split('/')), dst);
      if (sha256Hex(fs.readFileSync(dst)) !== a.sha256) throw new AppError('TRANSFER_REJECTED', `copy verification failed: ${a.file}`);
    }
    fs.mkdirSync(path.dirname(path.resolve(targetDataDir)), { recursive: true });
    if (fs.existsSync(targetDataDir)) {
      if (fs.readdirSync(targetDataDir).length) throw new AppError('TRANSFER_REJECTED', 'target directory is not empty');
      fs.rmdirSync(targetDataDir);
    }
    renameWithRetry(staging, targetDataDir);
    return { manifest, dbFile: path.join(targetDataDir, 'wr.db') };
  } catch (e) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw e;
  }
}

/**
 * Owner activation of an imported host. Refused while any publish intent is unresolved, and refused when the bundle did
 * not prove source deactivation unless the owner supplies explicit evidence text. This is an operational safety check,
 * not a distributed lock: an offline copy cannot prove the old host is really off.
 */
export function activateHost(db: Db, clock: Clock, principal: Principal, opts: { evidence?: string; reclaim?: boolean }): void {
  requireOwner(principal, 'host activation');
  const h = getHostState(db);
  if (h.activationState === 'ACTIVE') return;
  if (h.activationState === 'DEACTIVATED' && !opts.reclaim) throw new AppError('TRANSFER_REJECTED', 'this host was deactivated by a transfer; reactivation needs --reclaim plus evidence that the other host is deactivated');
  const unresolved = db.get<{ n: number }>(`SELECT count(*) AS n FROM publish_intents WHERE state IN ('UPLOAD_STARTED','UPLOAD_ACCEPTED','PROCESSING','RECONCILE_REQUIRED')`)!;
  if (Number(unresolved.n) > 0) throw new AppError('RECONCILE_REQUIRED', `${unresolved.n} publish intent(s) unresolved; reconcile before activation`);
  const sourceProven = /source deactivated in bundle: true/.test(h.deactivationEvidence ?? '');
  if (!sourceProven && !(opts.evidence && opts.evidence.trim().length >= 10)) throw new AppError('TRANSFER_REJECTED', 'source deactivation not proven; provide owner evidence (>= 10 chars) or keep this host inactive');
  if (opts.reclaim && !(opts.evidence && opts.evidence.trim().length >= 10)) throw new AppError('TRANSFER_REJECTED', 'reclaim requires owner evidence');
  db.run(`UPDATE host_state SET activation_state = 'ACTIVE', deactivation_evidence = ?, updated_at = ? WHERE id = 1`, [`${h.deactivationEvidence ?? ''} | activated: ${opts.evidence ?? 'source proven'}`.slice(0, 1000), clock.nowIso()]);
}
