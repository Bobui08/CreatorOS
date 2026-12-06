import type { Db, Scope } from '@wr/storage';

// publisher.db is the publisher's own database, separate from the app database (wr.db). Its schema is the same, so
// receipts reference channels(workspace_id, id): a binding for a scope that has no channel row fails with a raw
// FOREIGN KEY error. The publisher keeps no channel data of its own, so it only needs an anchor row per scope: no
// brand revision, no account, clearly marked by its niche. The real channel record stays in the app database.
export const PUBLISHER_ANCHOR_NICHE = 'publisher-anchor';

export function publisherScopeExists(db: Db, s: Scope): boolean {
  return !!db.get('SELECT 1 AS x FROM channels WHERE workspace_id = ? AND id = ?', [s.ws, s.ch]);
}

/**
 * Creates the workspace and channel anchor rows for a scope in the publisher database, only where they are missing.
 * Existing rows are never changed. Returns what was created (both false when the scope was already present).
 */
export function anchorPublisherScope(db: Db, nowIso: string, s: Scope): { workspace: boolean; channel: boolean } {
  const created = { workspace: false, channel: false };
  db.tx(() => {
    if (!db.get('SELECT 1 AS x FROM workspaces WHERE id = ?', [s.ws])) {
      db.run('INSERT INTO workspaces(id, name, created_at) VALUES (?,?,?)', [s.ws, s.ws, nowIso]);
      created.workspace = true;
    }
    if (!publisherScopeExists(db, s)) {
      db.run(
        `INSERT INTO channels(workspace_id, id, name, handle, locale, target_geo, target_age, niche, timezone, display_zones, status, brand_revision, created_at, updated_at)
         VALUES (?,?,?,NULL,'und','ZZ',NULL,?,'UTC','[]','ACTIVE',0,?,?)`,
        [s.ws, s.ch, s.ch, PUBLISHER_ANCHOR_NICHE, nowIso, nowIso],
      );
      created.channel = true;
    }
  });
  return created;
}
