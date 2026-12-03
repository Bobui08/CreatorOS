import { AppError, digest, ChannelInputSchema, ChannelEditSchema, BrandProfileSchema, Id, Platform, type Channel, type ChannelInput, type BrandProfile, type Account, type BrandRevision } from '@wr/contracts';
import { scope, type Db, type Scope } from '@wr/storage';
import type { Clock } from './clock.ts';

type R = Record<string, string | number | null>;

export function createWorkspace(db: Db, clock: Clock, id: string, name: string): void {
  Id.parse(id);
  db.run('INSERT INTO workspaces(id, name, created_at) VALUES (?,?,?)', [id, name, clock.nowIso()]);
}
export function workspaceExists(db: Db, ws: string): boolean {
  return !!db.get('SELECT 1 AS x FROM workspaces WHERE id = ?', [ws]);
}

function rowToChannel(r: R): Channel {
  return {
    workspaceId: String(r.workspace_id),
    id: String(r.id),
    name: String(r.name),
    handle: (r.handle as string) ?? null,
    locale: String(r.locale),
    targetGeo: String(r.target_geo),
    targetAge: (r.target_age as string) ?? null,
    niche: String(r.niche),
    timezone: String(r.timezone),
    displayZones: JSON.parse(String(r.display_zones)),
    status: r.status as Channel['status'],
    brandRevision: Number(r.brand_revision),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

/** Create a channel plus its first immutable brand revision. Data-only: no code change needed for new channels. */
export function createChannel(db: Db, clock: Clock, ws: string, input: ChannelInput, brand: BrandProfile): Channel {
  const c = ChannelInputSchema.parse(input);
  const b = BrandProfileSchema.parse(brand);
  if (!db.get('SELECT 1 AS x FROM workspaces WHERE id = ?', [ws])) throw new AppError('NOT_FOUND', 'workspace not found');
  const now = clock.nowIso();
  db.tx(() => {
    if (db.get('SELECT 1 AS x FROM channels WHERE workspace_id = ? AND id = ?', [ws, c.id])) throw new AppError('CONFLICT', `channel ${c.id} already exists in this workspace`);
    db.run(
      `INSERT INTO channels(workspace_id, id, name, handle, locale, target_geo, target_age, niche, timezone, display_zones, status, brand_revision, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?, 'ACTIVE', 0, ?, ?)`,
      [ws, c.id, c.name, c.handle, c.locale, c.targetGeo, c.targetAge, c.niche, c.timezone, JSON.stringify(c.displayZones), now, now],
    );
    addBrandRevision(db, clock, scope(ws, c.id), b);
  });
  return getChannel(db, scope(ws, c.id));
}

export function getChannel(db: Db, s: Scope): Channel {
  const r = db.get<R>('SELECT * FROM channels WHERE workspace_id = :ws AND id = :ch', { ws: s.ws, ch: s.ch });
  if (!r) throw new AppError('NOT_FOUND', 'channel not found in this workspace');
  return rowToChannel(r);
}
export function listChannels(db: Db, ws: string): Channel[] {
  return db.all<R>('SELECT * FROM channels WHERE workspace_id = ? ORDER BY created_at, id', [ws]).map(rowToChannel);
}

export function editChannel(db: Db, clock: Clock, s: Scope, patch: unknown): Channel {
  const p = ChannelEditSchema.parse(patch);
  const cur = getChannel(db, s);
  const next = { ...cur, ...p };
  ChannelInputSchema.parse({ id: cur.id, name: next.name, handle: next.handle, locale: next.locale, targetGeo: next.targetGeo, targetAge: next.targetAge, niche: next.niche, timezone: next.timezone, displayZones: next.displayZones });
  db.run(
    `UPDATE channels SET name=?, handle=?, locale=?, target_geo=?, target_age=?, niche=?, timezone=?, display_zones=?, updated_at=? WHERE workspace_id=? AND id=?`,
    [next.name, next.handle, next.locale, next.targetGeo, next.targetAge, next.niche, next.timezone, JSON.stringify(next.displayZones), clock.nowIso(), s.ws, s.ch],
  );
  return getChannel(db, s);
}

export function setChannelPaused(db: Db, clock: Clock, s: Scope, paused: boolean): void {
  const r = db.run('UPDATE channels SET paused = ?, updated_at = ? WHERE workspace_id = ? AND id = ?', [paused ? 1 : 0, clock.nowIso(), s.ws, s.ch]);
  if (r.changes !== 1) throw new AppError('NOT_FOUND', 'channel not found');
}

/** Immutable brand revisions: a change always appends revision N+1; old revisions stay referenced by old approvals. */
export function addBrandRevision(db: Db, clock: Clock, s: Scope, profile: BrandProfile): BrandRevision {
  const p = BrandProfileSchema.parse(profile);
  return db.tx(() => {
    const cur = db.get<{ r: number | null }>('SELECT max(revision) AS r FROM brand_revisions WHERE workspace_id = ? AND channel_id = ?', [s.ws, s.ch]);
    const rev = (cur?.r ?? 0) + 1;
    const d = digest(p);
    const now = clock.nowIso();
    db.run('INSERT INTO brand_revisions(workspace_id, channel_id, revision, profile_json, digest, created_at) VALUES (?,?,?,?,?,?)', [s.ws, s.ch, rev, JSON.stringify(p), d, now]);
    db.run('UPDATE channels SET brand_revision = ?, updated_at = ? WHERE workspace_id = ? AND id = ?', [rev, now, s.ws, s.ch]);
    return { workspaceId: s.ws, channelId: s.ch, revision: rev, profile: p, digest: d, createdAt: now };
  });
}
export function getBrandRevision(db: Db, s: Scope, revision?: number): BrandRevision {
  const r = revision
    ? db.get<R>('SELECT * FROM brand_revisions WHERE workspace_id = ? AND channel_id = ? AND revision = ?', [s.ws, s.ch, revision])
    : db.get<R>('SELECT * FROM brand_revisions WHERE workspace_id = ? AND channel_id = ? ORDER BY revision DESC LIMIT 1', [s.ws, s.ch]);
  if (!r) throw new AppError('NOT_FOUND', 'brand revision not found');
  return { workspaceId: s.ws, channelId: s.ch, revision: Number(r.revision), profile: JSON.parse(String(r.profile_json)), digest: String(r.digest), createdAt: String(r.created_at) };
}

/** Accounts are references only. A1 never binds a real account: verification is UNVERIFIED or FIXTURE. */
export function addAccount(db: Db, clock: Clock, s: Scope, a: { id: string; platform: string; displayName: string; externalId: string | null; verification: 'UNVERIFIED' | 'FIXTURE' }): Account {
  Id.parse(a.id);
  const platform = Platform.parse(a.platform);
  getChannel(db, s);
  db.run('INSERT INTO accounts(workspace_id, channel_id, id, platform, display_name, external_id, verification, created_at) VALUES (?,?,?,?,?,?,?,?)', [
    s.ws, s.ch, a.id, platform, a.displayName, a.externalId, a.verification, clock.nowIso(),
  ]);
  return getAccount(db, s, a.id);
}
export function getAccount(db: Db, s: Scope, id: string): Account {
  const r = db.get<R>('SELECT * FROM accounts WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);
  if (!r) throw new AppError('SCOPE_VIOLATION', 'account not found in this channel');
  return { workspaceId: s.ws, channelId: s.ch, id: String(r.id), platform: r.platform as Account['platform'], displayName: String(r.display_name), externalId: (r.external_id as string) ?? null, verification: r.verification as Account['verification'], createdAt: String(r.created_at) };
}
export function listAccounts(db: Db, s: Scope): Account[] {
  return db.all<R>('SELECT id FROM accounts WHERE workspace_id = ? AND channel_id = ? ORDER BY platform, id', [s.ws, s.ch]).map((r) => getAccount(db, s, String(r.id)));
}
