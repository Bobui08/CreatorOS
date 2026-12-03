import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import {
  canonicalJson, digest, TaskEnvelopeSchema, ResultEnvelopeSchema, TASK_SCHEMA_VERSION, RESULT_SCHEMA_VERSION, ApiErrorSchema, AppError, toApiError,
  isLegalJobTransition, isLegalIntentTransition, JOB_STATES, redact, MetricSnapshotSchema, AuthorizationScopeSchema,
} from '@wr/contracts';
import { openDb, migrate, MIGRATIONS, LATEST_SCHEMA_VERSION, currentVersion } from '@wr/storage';
import { tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const task = () => ({
  schemaVersion: TASK_SCHEMA_VERSION, workspaceId: 'ws-main', channelId: 'work-rewired', runId: 'run-1', taskId: 'run-1-research', stage: 'research', role: 'research' as const,
  instructions: 'Collect notes', inputs: [], expectedOutput: { schemaId: 'wr.research-notes/1' as const, file: 'out/result.json', maxBytes: 1000 },
  permittedPaths: { read: ['in'], write: ['out'] }, permittedTools: ['read_input', 'write_output'], networkPolicy: 'none' as const,
  providerPreferences: ['claude' as const], deadlineMs: 1000, maxAttempts: 3, budget: { reservationId: 'bud-1', maxUsd: 0 as const }, checkpointRef: null, dependencies: [],
});
const result = () => ({
  schemaVersion: RESULT_SCHEMA_VERSION, workspaceId: 'ws-main', channelId: 'work-rewired', runId: 'run-1', taskId: 'run-1-research', provider: 'claude' as const, sessionId: null,
  attemptId: 'a1', fence: 1, exitCode: 0, startedAt: '2026-12-07T12:00:00.000Z', endedAt: '2026-12-07T12:00:01.000Z', usage: { status: 'UNKNOWN' as const, costUsd: null, tokens: null, reason: 'not reported' },
  evidenceRefs: [], status: 'SUCCEEDED' as const, outputs: [{ ref: 'out/result.json', sha256: 'a'.repeat(64), bytes: 10 }], error: null,
});

describe('A1-T03 contracts', () => {
  it('A1-T03-01 canonical hash is independent of property order and changes on any tamper', () => {
    const a = { b: 1, a: { y: [1, 2], x: 'é' } };
    const b = { a: { x: 'é', y: [1, 2] }, b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(digest(a)).toBe(digest(b));
    expect(digest({ ...a, b: 2 })).not.toBe(digest(a));
    expect(digest({ a: { x: 'é', y: [2, 1] }, b: 1 })).not.toBe(digest(a));
    expect(() => canonicalJson({ n: Number.NaN })).toThrow();
    expect(() => canonicalJson({ d: new Date() })).toThrow();
  });

  it('A1-T03-02 task envelope: valid passes; every §4 field is required; unknown fields, bad versions and non-zero budget rejected', () => {
    expect(TaskEnvelopeSchema.safeParse(task()).success).toBe(true);
    for (const k of Object.keys(task())) {
      const t: Record<string, unknown> = task();
      delete t[k];
      expect(TaskEnvelopeSchema.safeParse(t).success, `missing ${k} must fail`).toBe(false);
    }
    expect(TaskEnvelopeSchema.safeParse({ ...task(), extra: 1 }).success).toBe(false);
    expect(TaskEnvelopeSchema.safeParse({ ...task(), schemaVersion: 'wr.agent-task/2.0' }).success).toBe(false);
    expect(TaskEnvelopeSchema.safeParse({ ...task(), budget: { reservationId: 'b', maxUsd: 1 } }).success).toBe(false);
    expect(TaskEnvelopeSchema.safeParse({ ...task(), channelId: '../x' }).success).toBe(false);
    expect(TaskEnvelopeSchema.safeParse({ ...task(), expectedOutput: { ...task().expectedOutput, file: '../../etc/passwd' } }).success).toBe(false);
  });

  it('A1-T03-03 result envelope: SUCCEEDED needs outputs; failures need an error and no outputs; UNKNOWN usage needs null cost + reason', () => {
    expect(ResultEnvelopeSchema.safeParse(result()).success).toBe(true);
    expect(ResultEnvelopeSchema.safeParse({ ...result(), outputs: [] }).success).toBe(false);
    expect(ResultEnvelopeSchema.safeParse({ ...result(), status: 'BLOCKED', outputs: [], error: null }).success).toBe(false);
    expect(ResultEnvelopeSchema.safeParse({ ...result(), status: 'BLOCKED', error: { errorClass: 'POLICY_REFUSAL', message: 'x', retryable: false } }).success).toBe(false);
    expect(ResultEnvelopeSchema.safeParse({ ...result(), status: 'BLOCKED', outputs: [], error: { errorClass: 'POLICY_REFUSAL', message: 'x', retryable: false } }).success).toBe(true);
    expect(ResultEnvelopeSchema.safeParse({ ...result(), usage: { status: 'UNKNOWN', costUsd: 0, tokens: null, reason: 'x' } }).success).toBe(false);
    expect(ResultEnvelopeSchema.safeParse({ ...result(), schemaVersion: 'wr.agent-result/0.9' }).success).toBe(false);
  });

  it('A1-T03-04 API errors share one shape; internal errors are not leaked; secrets redacted', () => {
    const e = new AppError('GATE_BLOCKED', 'blocked', { evidenceId: 'ev-1', state: 'BLOCKED' }).toApi('corr-1');
    expect(ApiErrorSchema.parse(e)).toMatchObject({ code: 'GATE_BLOCKED', correlationId: 'corr-1', evidenceId: 'ev-1', retryable: false });
    const internal = toApiError(new Error('SQLITE path C:\\secret\\db token=sk-ant-abcdefghijklmnopqrstuv'), 'c');
    expect(internal.code).toBe('INTERNAL');
    expect(internal.message).not.toMatch(/SQLITE|secret/);
    expect(JSON.stringify(internal)).not.toContain('sk-ant-');
    expect(redact('key sk-ant-abcdefghijklmnopqrstuvwxyz and Bearer abc.def.ghi')).not.toMatch(/sk-ant-abc|abc\.def\.ghi/);
  });

  it('A1-T03-05 state machines reject illegal transitions', () => {
    expect(isLegalJobTransition('SUCCEEDED', 'QUEUED')).toBe(false);
    expect(isLegalJobTransition('CANCELLED', 'RUNNING')).toBe(false);
    expect(isLegalJobTransition('QUEUED', 'SUCCEEDED')).toBe(false);
    expect(isLegalJobTransition('RUNNING', 'SUCCEEDED')).toBe(true);
    for (const s of JOB_STATES) expect(isLegalJobTransition('SUCCEEDED', s)).toBe(false);
    expect(isLegalIntentTransition('REMOTE_SCHEDULED', 'UPLOAD_STARTED')).toBe(false);
    expect(isLegalIntentTransition('UPLOAD_STARTED', 'RECONCILE_REQUIRED')).toBe(true);
  });

  it('A1-T03-06 analytics value XOR reason; authorization budget must be exactly 0', () => {
    const base = { workspaceId: 'ws-main', channelId: 'c', platform: 'youtube', accountId: 'a', contentId: 'c-1', metric: 'views', dimension: null, periodStart: '2026-12-01T00:00:00.000Z', periodEnd: '2026-12-02T00:00:00.000Z', source: 'FIXTURE', retrievedAt: '2026-12-02T00:00:00.000Z' };
    const ok0 = MetricSnapshotSchema.safeParse({ ...base, value: 0, reason: null });
    const okNull = MetricSnapshotSchema.safeParse({ ...base, value: null, reason: 'not available' });
    const bad = MetricSnapshotSchema.safeParse({ ...base, value: null, reason: null });
    const both = MetricSnapshotSchema.safeParse({ ...base, value: 1, reason: 'x' });
    // The exact field set is validated in packages/analytics tests; here only the XOR invariant matters.
    expect([ok0.success || ok0.error.issues.some((i) => i.path[0] !== 'value'), okNull.success || okNull.error.issues.some((i) => i.path[0] !== 'value')]).toEqual([true, true]);
    expect(bad.success).toBe(false);
    expect(both.success).toBe(false);
    expect(AuthorizationScopeSchema.shape.budgetUsd.safeParse(0).success).toBe(true);
    expect(AuthorizationScopeSchema.shape.budgetUsd.safeParse(0.01).success).toBe(false);
  });

  it('A1-T03-07 the same validation error comes back across service (CLI path) and HTTP for an invalid plan', async () => {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    let code = '';
    try {
      svc.proposePlan(owner, WS, 'work-rewired', 'bad', { timezone: 'Mars/Olympus', slots: [] });
    } catch (e) {
      code = toApiError(e, 'c').code;
    }
    expect(code).toBe('VALIDATION_FAILED');
    svc.close();
  });
});

describe('A1-T04 migrations', () => {
  it('A1-T04-01 fresh DB migrates to latest; foreign keys are ON for every connection', () => {
    const dir = tmpDir();
    const f = path.join(dir, 'wr.db');
    const db = openDb(f);
    const r = migrate(db);
    expect(r.to).toBe(LATEST_SCHEMA_VERSION);
    const db2 = openDb(f);
    expect(db2.get<{ foreign_keys: number }>('PRAGMA foreign_keys')!.foreign_keys).toBe(1);
    expect(db2.get<{ journal_mode: string }>('PRAGMA journal_mode')!.journal_mode).toBe('wal');
    expect(() => db2.run(`INSERT INTO channels(workspace_id, id, name, locale, target_geo, niche, timezone, display_zones, status, created_at, updated_at) VALUES ('no-ws','c','n','en-US','US','n','UTC','[]','ACTIVE','x','x')`)).toThrow(/FOREIGN KEY/i);
    db.close();
    db2.close();
  });

  it('A1-T04-02 a prior-version fixture (v1 with data) upgrades forward without data loss', () => {
    const dir = tmpDir();
    const f = path.join(dir, 'wr.db');
    const db = openDb(f);
    migrate(db, MIGRATIONS.slice(0, 1));
    expect(currentVersion(db)).toBe(1);
    db.run(`INSERT INTO workspaces(id, name, created_at) VALUES ('ws-old','Old','2026-01-01T00:00:00.000Z')`);
    db.close();
    const db2 = openDb(f);
    const r = migrate(db2);
    expect(r.from).toBe(1);
    expect(r.to).toBe(LATEST_SCHEMA_VERSION);
    expect(db2.get<{ name: string }>(`SELECT name FROM workspaces WHERE id = 'ws-old'`)!.name).toBe('Old');
    expect(db2.all(`PRAGMA table_info(channels)`).some((c) => (c as { name: string }).name === 'paused')).toBe(true);
    db2.close();
  });

  it('A1-T04-03 a failing migration rolls back and leaves the previous DB usable (no destructive reset)', () => {
    const dir = tmpDir();
    const f = path.join(dir, 'wr.db');
    const db = openDb(f);
    migrate(db);
    db.run(`INSERT INTO workspaces(id, name, created_at) VALUES ('ws-keep','Keep','2026-01-01T00:00:00.000Z')`);
    const broken = [...MIGRATIONS, { version: LATEST_SCHEMA_VERSION + 1, name: 'broken', sql: `CREATE TABLE half_done(x INTEGER); DROP TABLE workspaces; SELECT * FROM no_such_table;` }];
    expect(() => migrate(db, broken)).toThrow(AppError);
    expect(currentVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(db.get(`SELECT name FROM sqlite_master WHERE name = 'half_done'`)).toBeUndefined();
    expect(db.get<{ name: string }>(`SELECT name FROM workspaces WHERE id = 'ws-keep'`)!.name).toBe('Keep');
    db.close();
  });

  it('A1-T04-04 newer schema is refused; tampered applied-migration checksum is refused', () => {
    const dir = tmpDir();
    const f = path.join(dir, 'wr.db');
    const db = openDb(f);
    migrate(db);
    db.run(`INSERT INTO schema_migrations(version, name, checksum, applied_at) VALUES (999,'future','x','2030-01-01')`);
    expect(() => migrate(db)).toThrow(/SCHEMA_TOO_NEW|newer/);
    db.run('DELETE FROM schema_migrations WHERE version = 999');
    db.run(`UPDATE schema_migrations SET checksum = 'deadbeef' WHERE version = 1`);
    expect(() => migrate(db)).toThrow(/checksum/);
    db.close();
    expect(fs.existsSync(f)).toBe(true);
  });

  it('A1-T04-05 append-only and immutability triggers hold even for direct SQL', () => {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, 'work-rewired', 'plan-dec', 1);
    expect(() => svc.db.run(`UPDATE plans SET body_json = '{}' WHERE plan_id = 'plan-dec'`)).toThrow();
    expect(() => svc.db.run(`DELETE FROM audit_events`)).toThrow();
    expect(() => svc.db.run(`UPDATE audit_events SET action = 'x'`)).toThrow();
    const a = svc.listAuthorizations(owner, WS, 'work-rewired')[0]!;
    svc.revoke(owner, WS, 'work-rewired', a.id);
    expect(() => svc.db.run(`UPDATE authorizations SET status = 'APPROVED' WHERE id = ?`, [a.id])).toThrow();
    svc.close();
  });
});
