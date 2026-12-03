import { DatabaseSync, type StatementSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { AppError } from '@wr/contracts';

export type SqlValue = string | number | null | Uint8Array;
export type Params = Record<string, SqlValue> | SqlValue[];
export type Row = Record<string, SqlValue>;

/**
 * Small Db interface (ADR-A1-01). The only implementation is node:sqlite (Node 24 built-in) because
 * better-sqlite3 13.x ships no Windows prebuilds and a native toolchain would be a global install.
 */
export interface Db {
  readonly file: string;
  run(sql: string, params?: Params): { changes: number; lastInsertRowid: number };
  get<T = Row>(sql: string, params?: Params): T | undefined;
  all<T = Row>(sql: string, params?: Params): T[];
  exec(sql: string): void;
  /** BEGIN IMMEDIATE by default: takes the write lock up front, so concurrent claimers serialize. Nested calls use savepoints. */
  tx<T>(fn: () => T, mode?: 'IMMEDIATE' | 'DEFERRED'): T;
  readonly inTransaction: boolean;
  close(): void;
  raw(): DatabaseSync;
}

const SYNC_DIR_RE = /(^|[\\/])(onedrive[^\\/]*|dropbox|google drive|googledrive|my drive|icloud ?drive|icloud~|box sync|box)([\\/]|$)/i;

/** Block DB locations where SQLite WAL is unsafe: UNC / network shares and cloud-sync folders (spec §2). */
export function assertSafeDbLocation(file: string): void {
  if (file === ':memory:') return;
  const abs = path.resolve(file);
  if (abs.startsWith('\\\\') || abs.startsWith('//')) throw new AppError('UNSAFE_DB_LOCATION', 'Database on a network (UNC) path is not allowed');
  if (SYNC_DIR_RE.test(abs)) throw new AppError('UNSAFE_DB_LOCATION', 'Database inside a cloud-sync folder is not allowed (WAL files must not be synced)');
}

export function openDb(file: string, opts: { busyTimeoutMs?: number; readOnly?: boolean } = {}): Db {
  assertSafeDbLocation(file);
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const d = new DatabaseSync(file, { enableForeignKeyConstraints: true, timeout: opts.busyTimeoutMs ?? 5000, readOnly: opts.readOnly ?? false });
  d.exec('PRAGMA foreign_keys = ON;');
  if (!opts.readOnly && file !== ':memory:') {
    d.exec('PRAGMA journal_mode = WAL;');
    d.exec('PRAGMA synchronous = NORMAL;');
  }
  d.exec('PRAGMA trusted_schema = OFF;');
  const fk = d.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
  if (fk.foreign_keys !== 1) throw new AppError('INTERNAL', 'foreign_keys could not be enabled');
  return new SqliteDb(d, file);
}

class SqliteDb implements Db {
  readonly file: string;
  private readonly d: DatabaseSync;
  private readonly cache = new Map<string, StatementSync>();
  private depth = 0;
  constructor(d: DatabaseSync, file: string) {
    this.d = d;
    this.file = file;
  }
  private stmt(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.d.prepare(sql);
      if (this.cache.size > 500) this.cache.clear();
      this.cache.set(sql, s);
    }
    return s;
  }
  run(sql: string, params?: Params) {
    const s = this.stmt(sql);
    const r = params === undefined ? s.run() : Array.isArray(params) ? s.run(...params) : s.run(params);
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }
  get<T = Row>(sql: string, params?: Params): T | undefined {
    const s = this.stmt(sql);
    return (params === undefined ? s.get() : Array.isArray(params) ? s.get(...params) : s.get(params)) as T | undefined;
  }
  all<T = Row>(sql: string, params?: Params): T[] {
    const s = this.stmt(sql);
    return (params === undefined ? s.all() : Array.isArray(params) ? s.all(...params) : s.all(params)) as T[];
  }
  exec(sql: string) {
    this.d.exec(sql);
  }
  get inTransaction() {
    return this.depth > 0;
  }
  tx<T>(fn: () => T, mode: 'IMMEDIATE' | 'DEFERRED' = 'IMMEDIATE'): T {
    if (this.depth > 0) {
      const sp = `sp${this.depth}`;
      this.d.exec(`SAVEPOINT ${sp}`);
      this.depth++;
      try {
        const r = fn();
        this.d.exec(`RELEASE ${sp}`);
        return r;
      } catch (e) {
        this.d.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`);
        throw e;
      } finally {
        this.depth--;
      }
    }
    // `mode` is the typed union 'IMMEDIATE' | 'DEFERRED', never caller text. wr-lint-allow: no-sql-interp-user
    this.d.exec(`BEGIN ${mode === 'DEFERRED' ? 'DEFERRED' : 'IMMEDIATE'}`);
    this.depth = 1;
    try {
      const r = fn();
      if (r instanceof Promise) throw new Error('Db.tx callback must be synchronous');
      this.d.exec('COMMIT');
      return r;
    } catch (e) {
      try {
        this.d.exec('ROLLBACK');
      } catch {
        /* already rolled back */
      }
      throw e;
    } finally {
      this.depth = 0;
    }
  }
  close() {
    this.cache.clear();
    this.d.close();
  }
  raw() {
    return this.d;
  }
}
