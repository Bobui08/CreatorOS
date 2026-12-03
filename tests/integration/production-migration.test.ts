/**
 * WR-01.A4 migration v5 (production_tables) on ISOLATED copies only. The owner database (.wr-data) is never opened:
 * only its size/mtime are compared before and after (stat, not open).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';
import { openDb, migrate, MIGRATIONS, currentVersion } from '@wr/storage';
import { tmpDir } from '@wr/testing';
import { AppService } from '@wr/service';
import { REPO_ROOT } from '../run-dir.ts';

const sha = (f: string) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const OWNER_DB = path.join(REPO_ROOT, '.wr-data', 'wr.db');
const ownerStat = () => (fs.existsSync(OWNER_DB) ? (({ size, mtimeMs }) => ({ size, mtimeMs }))(fs.statSync(OWNER_DB)) : null);

function seedV3(file: string) {
  const db = openDb(file);
  migrate(db, MIGRATIONS.slice(0, 3));
  db.run(`INSERT INTO workspaces(id, name, created_at) VALUES ('ws-main', 'Main', '2026-12-01T00:00:00.000Z')`);
  db.run(`INSERT INTO channels(workspace_id, id, name, handle, locale, target_geo, target_age, niche, timezone, display_zones, status, brand_revision, created_at, updated_at) VALUES ('ws-main', 'ch-a', 'A', NULL, 'en-US', 'US', NULL, 'n', 'UTC', '[]', 'ACTIVE', 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
}

describe('WR-01.A4 migration v5', () => {
  it('A4-M01 v3 -> v4 -> v5 on an isolated copy with a byte-exact backup; integrity + FK checks; v5 constraints hold; restore equals original bytes', () => {
    const before = ownerStat();
    const d = tmpDir('wr-a4-mig-');
    const file = path.join(d, 'wr.db');
    seedV3(file);
    const backup = path.join(d, 'wr.v3.backup.db');
    fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
    const original = sha(file);
    expect(sha(backup)).toBe(original);

    const db = openDb(file);
    expect(currentVersion(db)).toBe(3);
    expect(migrate(db, MIGRATIONS.slice(0, 4))).toMatchObject({ from: 3, to: 4, applied: [4] });
    expect(migrate(db)).toMatchObject({ from: 4, to: 5, applied: [5] });
    expect(MIGRATIONS.at(-1)).toMatchObject({ version: 5, name: 'production_tables' });
    expect(db.get<{ integrity_check: string }>('PRAGMA integrity_check')!.integrity_check).toBe('ok');
    expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
    for (const t of ['production_requests', 'production_stage_receipts', 'production_asset_receipts']) {
      expect(db.get<{ sql: string }>(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`, [t])!.sql).toMatch(/STRICT$/);
    }
    expect(db.get<{ n: number }>(`SELECT count(*) AS n FROM channels`)!.n).toBe(1); // existing data untouched
    // v5 constraints: FK to channels, append-only asset receipts, immutable request identity, one accepted receipt per stage
    expect(() => db.run(`INSERT INTO production_asset_receipts(workspace_id, channel_id, id, kind, source, license, license_url, attribution, restrictions, file_sha256, verified_by, status, created_by, created_at) VALUES ('ws-main','nope','r','MUSIC','s','l',NULL,'','',NULL,'GENERATED_ORIGINAL','CLEARED','owner','t')`)).toThrow(/FOREIGN KEY/);
    db.run(`INSERT INTO production_asset_receipts(workspace_id, channel_id, id, kind, source, license, license_url, attribution, restrictions, file_sha256, verified_by, status, created_by, created_at) VALUES ('ws-main','ch-a','r','MUSIC','s','l',NULL,'','',NULL,'GENERATED_ORIGINAL','UNKNOWN','owner','t')`);
    expect(() => db.run(`UPDATE production_asset_receipts SET status = 'CLEARED'`)).toThrow(/append-only/);
    db.run(`INSERT INTO production_requests(workspace_id, channel_id, id, mode, content_key, request_json, digest, status, created_by, created_at, updated_at) VALUES ('ws-main','ch-a','q','ISOLATED_PILOT','pilot:q','{}', ?, 'CREATED','owner','t','t')`, ['a'.repeat(64)]);
    expect(() => db.run(`UPDATE production_requests SET request_json = '{"x":1}'`)).toThrow(/immutable/);
    expect(() => db.run(`DELETE FROM production_requests`)).toThrow(/append-only/);
    db.close();

    // restore = copy the backup back; bytes equal the original v3 database
    const restored = path.join(d, 'restored.db');
    fs.copyFileSync(backup, restored);
    expect(sha(restored)).toBe(original);
    const r = openDb(restored, { readOnly: true });
    expect(r.get<{ v: number }>('SELECT max(version) AS v FROM schema_migrations')!.v).toBe(3);
    r.close();
    expect(ownerStat()).toEqual(before);
  });

  it('A4-M02 a real crash (process killed mid-migration) leaves the previous version intact and the database consistent', async () => {
    const before = ownerStat();
    const d = tmpDir('wr-a4-crash-');
    const file = path.join(d, 'wr.db');
    seedV3(file);
    const db0 = openDb(file);
    migrate(db0);
    db0.close();
    const child = path.join(d, 'slow-migrate.ts');
    const storage = path.join(REPO_ROOT, 'packages', 'storage', 'src', 'index.ts').split(path.sep).join('/');
    fs.writeFileSync(child, `import { openDb, migrate, MIGRATIONS } from 'file:///${storage.replace(/^\/+/, '')}';
const db = openDb(process.argv[2]);
const slow = { version: MIGRATIONS.at(-1).version + 1, name: 'slow_for_crash_test', sql: "CREATE TABLE slow_t AS WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 400000000) SELECT sum(x) AS s FROM c;" };
process.stdout.write('MIGRATING\\n');
migrate(db, [...MIGRATIONS, slow]);
process.stdout.write('DONE\\n');
`);
    const p = spawn(process.execPath, [child, file], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    p.stdout.on('data', (x) => (out += x));
    p.stderr.on('data', (x) => (err += x));
    for (let i = 0; i < 200 && !out.includes('MIGRATING'); i++) await new Promise((r) => setTimeout(r, 25));
    expect(out, err).toContain('MIGRATING');
    await new Promise((r) => setTimeout(r, 400)); // inside the slow migration transaction
    p.kill('SIGKILL');
    const code = await new Promise<number | null>((r) => p.on('close', (c) => r(c)));
    expect(out).not.toContain('DONE');
    expect(code).not.toBe(0);
    const db = openDb(file);
    expect(currentVersion(db)).toBe(5);
    expect(db.get(`SELECT name FROM sqlite_master WHERE name = 'slow_t'`)).toBeUndefined();
    expect(db.get<{ integrity_check: string }>('PRAGMA integrity_check')!.integrity_check).toBe('ok');
    expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
    expect(migrate(db)).toMatchObject({ from: 5, to: 5, applied: [] }); // checksums still match this build
    db.close();
    expect(ownerStat()).toEqual(before);
  });

  it('A4-M03 an existing older database is never migrated implicitly; `wr db upgrade` needs --yes and writes a byte-exact backup first (review I3)', () => {
    const before = ownerStat();
    const d = tmpDir('wr-a4-upgrade-');
    const file = path.join(d, 'wr.db');
    seedV3(file);
    const original = sha(file);
    let code = 'NO_ERROR';
    try {
      new AppService({ dataDir: d, withOwnerAuthority: true }).close();
    } catch (e) {
      code = (e as { code?: string }).code ?? String(e);
    }
    expect(code).toBe('SCHEMA_UPGRADE_REQUIRED');
    expect(sha(file)).toBe(original);
    const cli = (...a: string[]) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'apps', 'cli', 'src', 'main.ts'), ...a, '--data', d, '--json'], { encoding: 'utf8', cwd: REPO_ROOT, timeout: 60_000 });
    expect(cli('production', 'status', 'x').status).not.toBe(0); // any normal command refuses the old schema
    expect(cli('db', 'upgrade').status).not.toBe(0); // no --yes: nothing changes
    expect(sha(file)).toBe(original);
    // another process (e.g. a running old-build server) holds the database: refused before any backup is written
    const holder = openDb(file);
    holder.exec('BEGIN IMMEDIATE');
    holder.run(`INSERT INTO workspaces(id, name, created_at) VALUES ('ws-held', 'Held', '2026-12-01T00:00:00.000Z')`);
    const busy = cli('db', 'upgrade', '--yes');
    holder.exec('ROLLBACK');
    holder.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    holder.close();
    expect(busy.status).not.toBe(0);
    expect(fs.readdirSync(d).filter((f) => f.includes('backup'))).toEqual([]);
    expect(sha(file)).toBe(original);
    const up = cli('db', 'upgrade', '--yes');
    expect(up.status, up.stderr + up.stdout).toBe(0);
    const res = JSON.parse(up.stdout.trim().split(/\r?\n/).at(-1)!);
    expect(res).toMatchObject({ upgraded: true, from: 3, to: 5, integrity: 'ok', fkViolations: 0 });
    expect(sha(path.join(d, res.backup))).toBe(original); // restore = copy this file back over wr.db
    const db = openDb(file, { readOnly: true });
    expect(currentVersion(db)).toBe(5);
    db.close();
    expect(ownerStat()).toEqual(before);
  });
});
