// SQLite durable queue spike (spec §5, §12.3, §12.5): transactional claim, lease, fencing token,
// unique publish identity, append-only receipts. Uses built-in node:sqlite (no native build).
import { DatabaseSync } from 'node:sqlite';

export const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS channels (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id)
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY,
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('QUEUED','CLAIMED','DONE','FAILED_FINAL')),
  lease_owner TEXT, lease_expires_at INTEGER,
  fence INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, channel_id)
);
CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  fence INTEGER NOT NULL,
  owner TEXT NOT NULL,
  effect_key TEXT NOT NULL UNIQUE,      -- one side effect per job: duplicates violate this
  created_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS receipts_no_update BEFORE UPDATE ON receipts BEGIN SELECT RAISE(ABORT, 'receipts are append-only'); END;
CREATE TRIGGER IF NOT EXISTS receipts_no_delete BEFORE DELETE ON receipts BEGIN SELECT RAISE(ABORT, 'receipts are append-only'); END;
CREATE TABLE IF NOT EXISTS publish_intents (
  id INTEGER PRIMARY KEY,
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, platform TEXT NOT NULL, account_id TEXT NOT NULL,
  logical_content_id TEXT NOT NULL, slot TEXT NOT NULL,
  version_hash TEXT NOT NULL,             -- stored separately; edits do not change identity
  state TEXT NOT NULL, remote_id TEXT,
  UNIQUE (workspace_id, channel_id, platform, account_id, logical_content_id, slot),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, channel_id)
);
`;

export function open(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 10000;');
  db.exec(SCHEMA);
  return db;
}

function tx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function enqueue(db: DatabaseSync, ws: string, ch: string, kind: string): number {
  const r = db.prepare('INSERT INTO jobs (workspace_id, channel_id, kind, state) VALUES (?,?,?,\'QUEUED\')').run(ws, ch, kind);
  return Number(r.lastInsertRowid);
}

export interface Claim { id: number; fence: number; channel_id: string }

/** Claim one job for (ws, channel scope). Expired leases are reclaimable; fence increments every claim. */
export function claim(db: DatabaseSync, owner: string, now: number, leaseMs: number, scope?: { ws: string; ch: string }): Claim | null {
  return tx(db, () => {
    // Durable retry bound (review F-03): an expired lease on a job that used up its attempts is parked, never reclaimed.
    db.prepare(`UPDATE jobs SET state='FAILED_FINAL', lease_owner=NULL WHERE state='CLAIMED' AND lease_expires_at < ? AND attempts >= max_attempts`).run(now);
    const row = db.prepare(`SELECT id FROM jobs WHERE (state='QUEUED' OR (state='CLAIMED' AND lease_expires_at < ?))
      ${scope ? 'AND workspace_id = ? AND channel_id = ?' : ''} ORDER BY id LIMIT 1`).get(...(scope ? [now, scope.ws, scope.ch] : [now])) as { id: number } | undefined;
    if (!row) return null;
    db.prepare(`UPDATE jobs SET state='CLAIMED', lease_owner=?, lease_expires_at=?, fence=fence+1, attempts=attempts+1 WHERE id=?`).run(owner, now + leaseMs, row.id);
    return db.prepare('SELECT id, fence, channel_id FROM jobs WHERE id=?').get(row.id) as unknown as Claim;
  });
}

/** Complete with fencing: only the current fence holder can commit the side-effect receipt. */
export function complete(db: DatabaseSync, c: Claim, owner: string, now: number): 'OK' | 'STALE_FENCE' {
  return tx(db, () => {
    const u = db.prepare(`UPDATE jobs SET state='DONE', lease_owner=NULL, lease_expires_at=NULL WHERE id=? AND fence=? AND state='CLAIMED' AND lease_owner=?`).run(c.id, c.fence, owner);
    if (Number(u.changes) !== 1) return 'STALE_FENCE';
    db.prepare('INSERT INTO receipts (job_id, fence, owner, effect_key, created_at) VALUES (?,?,?,?,?)').run(c.id, c.fence, owner, `job:${c.id}`, now);
    return 'OK';
  });
}

export interface PublishKey { ws: string; ch: string; platform: string; account: string; content: string; slot: string }

/** Persist publish intent BEFORE any remote call. Duplicate submissions return the existing intent. */
export function upsertIntent(db: DatabaseSync, k: PublishKey, versionHash: string): { id: number; created: boolean; state: string } {
  return tx(db, () => {
    const existing = db.prepare('SELECT id, state FROM publish_intents WHERE workspace_id=? AND channel_id=? AND platform=? AND account_id=? AND logical_content_id=? AND slot=?')
      .get(k.ws, k.ch, k.platform, k.account, k.content, k.slot) as { id: number; state: string } | undefined;
    if (existing) return { ...existing, created: false };
    const r = db.prepare('INSERT INTO publish_intents (workspace_id, channel_id, platform, account_id, logical_content_id, slot, version_hash, state) VALUES (?,?,?,?,?,?,?,\'READY\')')
      .run(k.ws, k.ch, k.platform, k.account, k.content, k.slot, versionHash);
    return { id: Number(r.lastInsertRowid), created: true, state: 'READY' };
  });
}
