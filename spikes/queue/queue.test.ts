import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { open, enqueue, claim, complete, upsertIntent } from './queue.ts';
import { tmpDir } from '../lib/util.ts';

function runChild(dbFile: string, owner: string, mode: string, leaseMs = 60_000): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(import.meta.dirname, 'claimer.ts'), dbFile, owner, mode, String(leaseMs)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => resolve({ code, out }));
  });
}

function seed(file: string, n: number, chans = ['work-rewired', 'test-channel']) {
  const db = open(file);
  for (const c of chans) db.prepare('INSERT OR IGNORE INTO channels VALUES (?,?)').run('ws-1', c);
  for (let i = 0; i < n; i++) enqueue(db, 'ws-1', chans[i % chans.length], 'render');
  return db;
}

test('Q-01 60 jobs, 6 concurrent OS processes: every job done exactly once, zero duplicate RECEIPTS (external side effects need intent+reconcile, see F-05)', async () => {
  const file = path.join(tmpDir('q'), 'q.db');
  const db = seed(file, 60);
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => runChild(file, `w${i}`, 'drain')));
  for (const r of results) assert.equal(r.code, 0, r.out);
  const parsed = results.map((r) => JSON.parse(r.out.trim()));
  const totalDone = parsed.reduce((s, x) => s + x.done, 0);
  const receipts = db.prepare('SELECT COUNT(*) n, COUNT(DISTINCT job_id) d FROM receipts').get() as { n: number; d: number };
  const states = db.prepare("SELECT COUNT(*) n FROM jobs WHERE state != 'DONE'").get() as { n: number };
  assert.equal(totalDone, 60); assert.equal(receipts.n, 60); assert.equal(receipts.d, 60); assert.equal(states.n, 0);
  test.diagnostic?.(`per-worker: ${parsed.map((x) => `${x.owner}=${x.done}`).join(' ')}`);
});

test('Q-02 crash after claim: lease expires, another worker reclaims with higher fence; stale owner cannot commit', async () => {
  const file = path.join(tmpDir('q'), 'q.db');
  const db = seed(file, 1, ['work-rewired']);
  const crashed = await runChild(file, 'crasher', 'crash-after-claim', 200);
  assert.notEqual(crashed.code, 0);
  const held = JSON.parse(crashed.out.trim()).crashedHolding;
  assert.equal(claim(db, 'w2', Date.now(), 60_000), null, 'lease still valid: no double ownership');
  await new Promise((r) => setTimeout(r, 300));
  const c2 = claim(db, 'w2', Date.now(), 60_000)!;
  assert.ok(c2 && c2.fence === held.fence + 1);
  assert.equal(complete(db, held, 'crasher', Date.now()), 'STALE_FENCE');
  assert.equal(complete(db, c2, 'w2', Date.now()), 'OK');
  assert.equal((db.prepare('SELECT COUNT(*) n FROM receipts').get() as { n: number }).n, 1);
});

test('Q-03 sequential claims from two connections on one job produce exactly one owner (true concurrency: Q-01)', () => {
  const file = path.join(tmpDir('q'), 'q.db');
  seed(file, 1, ['work-rewired']);
  const a = open(file), b = open(file);
  const now = Date.now();
  const ca = claim(a, 'A', now, 60_000), cb = claim(b, 'B', now, 60_000);
  assert.equal([ca, cb].filter(Boolean).length, 1);
});

test('Q-04 receipts are append-only (update/delete rejected by trigger)', () => {
  const file = path.join(tmpDir('q'), 'q.db');
  const db = seed(file, 1, ['work-rewired']);
  const c = claim(db, 'A', Date.now(), 60_000)!;
  complete(db, c, 'A', Date.now());
  assert.throws(() => db.exec("UPDATE receipts SET owner='x'"), /append-only/);
  assert.throws(() => db.exec('DELETE FROM receipts'), /append-only/);
});

test('Q-04b side-effect key is unique even if a caller bypasses fencing (defense in depth)', () => {
  const db = seed(path.join(tmpDir('q'), 'q.db'), 1, ['work-rewired']);
  const ins = db.prepare('INSERT INTO receipts (job_id, fence, owner, effect_key, created_at) VALUES (1, 1, ?, \'job:1\', 0)');
  ins.run('A');
  assert.throws(() => ins.run('B'), /UNIQUE/);
});

test('Q-05 duplicate publish submission returns same intent; metadata edit keeps identity', () => {
  const db = seed(path.join(tmpDir('q'), 'q.db'), 0, ['work-rewired']);
  const k = { ws: 'ws-1', ch: 'work-rewired', platform: 'youtube', account: 'UC_A', content: 'c-001', slot: '2026-12-07T14:00Z' };
  const a = upsertIntent(db, k, 'hash-v1'), b = upsertIntent(db, k, 'hash-v2-edited-title');
  assert.equal(a.created, true); assert.equal(b.created, false); assert.equal(a.id, b.id);
  const c = upsertIntent(db, { ...k, slot: '2026-12-08T14:00Z' }, 'hash-v1');
  assert.notEqual(c.id, a.id, 'intentional republish needs a new explicit slot');
});

test('Q-06 channel-scoped claim never returns another channel\'s job; FK rejects unknown channel', () => {
  const db = seed(path.join(tmpDir('q'), 'q.db'), 0, ['work-rewired', 'test-channel']);
  enqueue(db, 'ws-1', 'test-channel', 'render');
  assert.equal(claim(db, 'A', Date.now(), 1000, { ws: 'ws-1', ch: 'work-rewired' }), null);
  assert.ok(claim(db, 'A', Date.now(), 1000, { ws: 'ws-1', ch: 'test-channel' }));
  assert.throws(() => enqueue(db, 'ws-1', 'ghost-channel', 'render'), /FOREIGN KEY/);
});

test('Q-07 (F-03) a job that crashes on every claim is parked FAILED_FINAL after max_attempts, not reclaimed forever', async () => {
  const db = seed(path.join(tmpDir('q'), 'q.db'), 1, ['work-rewired']);
  db.exec('UPDATE jobs SET max_attempts = 2');
  let t = Date.now();
  assert.ok(claim(db, 'A', t, 10)); t += 50;   // crash 1 (never completes)
  assert.ok(claim(db, 'B', t, 10)); t += 50;   // crash 2
  assert.equal(claim(db, 'C', t, 10), null);
  assert.equal((db.prepare('SELECT state FROM jobs WHERE id=1').get() as { state: string }).state, 'FAILED_FINAL');
});
