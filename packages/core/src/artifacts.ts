import fs from 'node:fs';
import path from 'node:path';
import { AppError, Id, sha256Hex, type ArtifactRef } from '@wr/contracts';
import { ensureDirInside, isInsideReal, resolveForRead, resolveForWrite, writeFileAtomic, type Db, type Scope } from '@wr/storage';
import type { Clock } from './clock.ts';
import { newId } from './clock.ts';

type R = Record<string, string | number | null>;

/**
 * Channel-scoped artifact store: <root>/<ws>/<ch>/<contentId>/v<version>/<file>. Paths are built from validated IDs,
 * never from request strings. Agent attempts get <root>/<ws>/<ch>/_attempts/<taskId>/a<fence>/ (F-02).
 */
export class ArtifactStore {
  readonly root: string;
  constructor(root: string) {
    fs.mkdirSync(root, { recursive: true });
    this.root = fs.realpathSync.native(root);
  }
  channelRoot(s: Scope): string {
    const d = path.join(this.root, s.ws, s.ch);
    ensureDirInside(this.root, d);
    return d;
  }
  write(db: Db, clock: Clock, s: Scope, a: { contentId: string; version: number; kind: ArtifactRef['kind']; file: string; data: string | Uint8Array; label: ArtifactRef['label'] }): ArtifactRef {
    Id.parse(a.contentId);
    if (!/^[a-z0-9][a-z0-9._-]{0,80}$/.test(a.file)) throw new AppError('PATH_ESCAPE', 'artifact file name not allowed');
    const rel = `${a.contentId}/v${a.version}/${a.file}`;
    const croot = this.channelRoot(s);
    const abs = resolveForWrite(croot, rel);
    if (fs.existsSync(abs)) {
      // A registered artifact is immutable. A file with no DB row is an orphan from a transaction that never committed
      // (process killed between the file write and COMMIT): it was never trusted, so move it aside, never adopt it.
      if (db.get('SELECT 1 AS x FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND rel_path = ?', [s.ws, s.ch, rel])) {
        throw new AppError('CONFLICT', 'artifact version already exists (verified artifacts are never overwritten)');
      }
      const q = path.join(croot, '_quarantine', '_orphans');
      ensureDirInside(this.root, q);
      fs.renameSync(abs, path.join(q, `${a.contentId}-v${a.version}-${a.file}-${Date.now()}`));
    }
    writeFileAtomic(abs, a.data);
    const buf = fs.readFileSync(abs);
    const ref: ArtifactRef = { workspaceId: s.ws, channelId: s.ch, id: newId('art'), contentId: a.contentId, version: a.version, kind: a.kind, relPath: rel, sha256: sha256Hex(buf), bytes: buf.length, label: a.label, createdAt: clock.nowIso() };
    db.run('INSERT INTO artifacts(workspace_id, channel_id, id, content_id, version, kind, rel_path, sha256, bytes, label, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
      s.ws, s.ch, ref.id, ref.contentId, ref.version, ref.kind, ref.relPath, ref.sha256, ref.bytes, ref.label, ref.createdAt,
    ]);
    return ref;
  }
  /** Adopt an already-validated file (e.g. agent output) by copying it into the store; hash re-verified after copy. */
  adoptFile(db: Db, clock: Clock, s: Scope, a: { contentId: string; version: number; kind: ArtifactRef['kind']; file: string; sourceAbs: string; expectedSha256: string; label: ArtifactRef['label'] }): ArtifactRef {
    const data = fs.readFileSync(a.sourceAbs);
    if (sha256Hex(data) !== a.expectedSha256) throw new AppError('VALIDATION_FAILED', 'source changed between validation and adoption');
    return this.write(db, clock, s, { ...a, data });
  }
  get(db: Db, s: Scope, id: string): ArtifactRef {
    const r = db.get<R>('SELECT * FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);
    if (!r) throw new AppError('NOT_FOUND', 'artifact not found in this channel');
    return { workspaceId: s.ws, channelId: s.ch, id: String(r.id), contentId: String(r.content_id), version: Number(r.version), kind: r.kind as ArtifactRef['kind'], relPath: String(r.rel_path), sha256: String(r.sha256), bytes: Number(r.bytes), label: r.label as ArtifactRef['label'], createdAt: String(r.created_at) };
  }
  list(db: Db, s: Scope, contentId?: string): ArtifactRef[] {
    return db
      .all<R>('SELECT id FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND (? IS NULL OR content_id = ?) ORDER BY created_at, id', [s.ws, s.ch, contentId ?? null, contentId ?? null])
      .map((r) => this.get(db, s, String(r.id)));
  }
  /** Read with containment + hash verification. */
  read(db: Db, s: Scope, id: string): Buffer {
    const ref = this.get(db, s, id);
    const abs = resolveForRead(this.channelRoot(s), ref.relPath);
    const buf = fs.readFileSync(abs);
    if (sha256Hex(buf) !== ref.sha256) throw new AppError('VALIDATION_FAILED', 'artifact hash mismatch (tampered or corrupted)');
    return buf;
  }
  attemptDir(s: Scope, taskId: string, fence: number): string {
    Id.parse(taskId);
    const d = path.join(this.channelRoot(s), '_attempts', taskId, `a${fence}`);
    ensureDirInside(this.root, d);
    return d;
  }
  /** Move superseded attempt dirs aside so a late writer cannot feed a current attempt (F-02); best effort read-only. */
  quarantineAttempts(s: Scope, taskId: string, keepFence: number): string[] {
    const base = path.join(this.channelRoot(s), '_attempts', taskId);
    if (!fs.existsSync(base)) return [];
    const moved: string[] = [];
    for (const d of fs.readdirSync(base)) {
      const m = /^a(\d+)$/.exec(d);
      if (!m || Number(m[1]) === keepFence) continue;
      const q = path.join(this.channelRoot(s), '_quarantine', taskId);
      ensureDirInside(this.root, q);
      const target = path.join(q, `${d}-${Date.now()}`);
      try {
        fs.renameSync(path.join(base, d), target);
        moved.push(target);
      } catch {
        /* a live late writer may hold a handle on Windows; fencing still rejects its output */
      }
    }
    return moved;
  }
  isInside(abs: string): boolean {
    return isInsideReal(this.root, abs);
  }
}
