// publisher.db scope anchors: a fresh publisher database has no channel rows, so a CANARY_BINDING receipt failed with a
// raw FOREIGN KEY error until the scope is anchored (scope-init).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate, openDb, scope, type Db } from '@wr/storage';
import { anchorPublisherScope, PUBLISHER_ANCHOR_NICHE, publisherScopeExists } from '../src/index.ts';

const NOW = '2026-12-06T10:00:00.000Z';
const open: { db: Db; dir: string }[] = [];
const freshPublisherDb = (): Db => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-anchor-'));
  const db = openDb(path.join(dir, 'publisher.db'));
  migrate(db);
  open.push({ db, dir });
  return db;
};
afterEach(() => {
  for (const { db, dir } of open.splice(0)) {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
const insertBindingReceipt = (db: Db, ws: string, ch: string) =>
  db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)', [ws, ch, 'cb-test', `canarybind:${ws}:${ch}:x:k`, 'CANARY_BINDING', '{}', NOW]);

describe('publisher scope anchor', () => {
  it('a fresh publisher.db rejects a binding receipt until the scope is anchored', () => {
    const db = freshPublisherDb();
    const s = scope('wr01', 'yt-canary');
    expect(publisherScopeExists(db, s)).toBe(false);
    expect(() => insertBindingReceipt(db, s.ws, s.ch)).toThrow(/FOREIGN KEY/);
    expect(anchorPublisherScope(db, NOW, s)).toEqual({ workspace: true, channel: true });
    expect(publisherScopeExists(db, s)).toBe(true);
    expect(() => insertBindingReceipt(db, s.ws, s.ch)).not.toThrow();
  });

  it('is idempotent and marks the row as an anchor', () => {
    const db = freshPublisherDb();
    const s = scope('wr01', 'yt-canary');
    anchorPublisherScope(db, NOW, s);
    expect(anchorPublisherScope(db, '2027-01-01T00:00:00.000Z', s)).toEqual({ workspace: false, channel: false });
    const row = db.get<{ niche: string; created_at: string; status: string }>('SELECT niche, created_at, status FROM channels WHERE workspace_id = ? AND id = ?', [s.ws, s.ch]);
    expect(row).toEqual({ niche: PUBLISHER_ANCHOR_NICHE, created_at: NOW, status: 'ACTIVE' });
    expect(db.all('SELECT id FROM workspaces')).toHaveLength(1);
  });

  it('adds a second channel to an existing workspace and never changes an existing channel', () => {
    const db = freshPublisherDb();
    db.run('INSERT INTO workspaces(id, name, created_at) VALUES (?,?,?)', ['wr01', 'Real workspace', NOW]);
    db.run(
      `INSERT INTO channels(workspace_id, id, name, handle, locale, target_geo, target_age, niche, timezone, display_zones, status, brand_revision, created_at, updated_at)
       VALUES ('wr01','yt-main','Main','@main','en-US','US',NULL,'cooking','America/New_York','[]','ACTIVE',3,?,?)`,
      [NOW, NOW],
    );
    expect(anchorPublisherScope(db, NOW, scope('wr01', 'yt-main'))).toEqual({ workspace: false, channel: false });
    expect(db.get('SELECT name, niche, brand_revision FROM channels WHERE id = ?', ['yt-main'])).toEqual({ name: 'Main', niche: 'cooking', brand_revision: 3 });
    expect(db.get('SELECT name FROM workspaces WHERE id = ?', ['wr01'])).toEqual({ name: 'Real workspace' });
    expect(anchorPublisherScope(db, NOW, scope('wr01', 'yt-canary'))).toEqual({ workspace: false, channel: true });
  });
});
