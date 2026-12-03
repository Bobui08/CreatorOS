import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '@wr/contracts';
import { ArtifactStore, FakeClock } from '@wr/core';
import { migrate, openDb, scope } from '@wr/storage';
import { createWorkspace, createChannel } from '@wr/core';
import { WORK_REWIRED, tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, drain, WS } from './helpers.ts';

describe('A1 regressions found by the stress harness', () => {
  it('A1-BUG-03 two runs of the same slot (shared logical job) both adopt their own research/script artifacts', async () => {
    const { svc, clock } = newService();
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, 'work-rewired', 'plan-dec', pa.version);
    const ok = { providers: { claude: ['success' as const] }, faults: {} };
    const slotId = pa.body.slots[0]!.slotId;
    const r1 = svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', slotId, scenario: ok });
    const r2 = svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', slotId, scenario: ok });
    await drain(svc, clock, { maxSteps: 400 });
    for (const runId of [r1.runId, r2.runId]) {
      const st = Object.fromEntries(svc.listJobs(owner, WS, 'work-rewired', { runId }).map((j) => [j.id.replace(`${runId}-`, ''), j.state]));
      expect(st.research).toBe('SUCCEEDED');
      expect(st.script).toBe('SUCCEEDED');
      // No stage fails: the second run is either completed or held by the gate (never FAILED_FINAL / INTERNAL).
      expect(Object.values(st).filter((x) => x === 'FAILED_FINAL')).toEqual([]);
    }
    expect(svc.db.get<{ n: number }>(`SELECT count(*) - count(DISTINCT effect_key) AS n FROM receipts`)!.n).toBe(0);
    const files = svc.db.all<{ rel_path: string }>(`SELECT rel_path FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND kind IN ('research','script')`, [WS, 'work-rewired']).map((r) => r.rel_path);
    expect(new Set(files).size).toBe(files.length);
    expect(files.some((f) => f.includes(r1.runId)) && files.some((f) => f.includes(r2.runId))).toBe(true);
    svc.close();
  });

  it('A1-BUG-04 an orphan file left by an uncommitted write is quarantined, never adopted; a registered artifact stays immutable', () => {
    const dir = tmpDir();
    const clock = new FakeClock();
    const db = openDb(path.join(dir, 'wr.db'));
    migrate(db);
    createWorkspace(db, clock, WS, 'Main');
    createChannel(db, clock, WS, WORK_REWIRED.channel, WORK_REWIRED.brand);
    const s = scope(WS, WORK_REWIRED.channel.id);
    const store = new ArtifactStore(path.join(dir, 'artifacts'));
    const rel = path.join(store.channelRoot(s), 'c-x', 'v1', 'script-t1.json');
    fs.mkdirSync(path.dirname(rel), { recursive: true });
    fs.writeFileSync(rel, '{"planted":"orphan from a crashed transaction"}');

    const ref = store.write(db, clock, s, { contentId: 'c-x', version: 1, kind: 'script', file: 'script-t1.json', data: '{"ok":true}', label: 'FIXTURE' });
    expect(store.read(db, s, ref.id).toString()).toBe('{"ok":true}');
    const orphans = fs.readdirSync(path.join(store.channelRoot(s), '_quarantine', '_orphans'));
    expect(orphans.length).toBe(1);

    let err: unknown;
    try {
      store.write(db, clock, s, { contentId: 'c-x', version: 1, kind: 'script', file: 'script-t1.json', data: '{"ok":false}', label: 'FIXTURE' });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('CONFLICT');
    expect(store.read(db, s, ref.id).toString()).toBe('{"ok":true}');
    db.close();
  });
});
