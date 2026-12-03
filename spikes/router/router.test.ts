import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AgentRouter, CheckpointStore, fakeProvider, type ProviderAdapter } from './router.ts';
import { TASK_SCHEMA, type TaskEnvelope } from './contracts.ts';
import { isAlive } from './proc.ts';
import { isInside, sha256, tmpDir } from '../lib/util.ts';

let n = 0;
function task(over: Partial<TaskEnvelope> = {}): TaskEnvelope {
  return {
    schemaVersion: TASK_SCHEMA, workspaceId: 'ws-1', channelId: 'work-rewired', runId: 'run-1', taskId: `t${++n}`,
    stage: 'script', role: 'script_director', inputs: [{ path: 'brief.json', sha256: sha256('brief') }],
    expectedOutput: { schemaId: 'wr.script/0.1', file: 'script.json' }, permittedTools: ['Read'], network: 'none',
    providerPreferences: ['claude', 'antigravity', 'codex'], deadlineMs: 15_000, maxAttempts: 8,
    budget: { maxIncrementalUsd: 0 }, dependencies: [], ...over,
  };
}
function setup(p: Record<string, ProviderAdapter>) {
  const root = tmpDir('router');
  const store = new CheckpointStore(path.join(root, 'cp'));
  const r = new AgentRouter(new Map(Object.entries(p)), store, path.join(root, 'runs'));
  return { r, store, root };
}

test('C2-01 Claude success, no fallback', async () => {
  const c = fakeProvider('claude', ['success']), a = fakeProvider('antigravity', ['success']);
  const { r } = setup({ claude: c, antigravity: a });
  const res = await r.route(task());
  assert.equal(res.status, 'SUCCEEDED'); assert.equal(res.provider, 'claude'); assert.equal(a.calls, 0);
  assert.match(res.outputs[0].sha256, /^[0-9a-f]{64}$/);
});

test('C2-02 Claude quota -> Antigravity success', async () => {
  const c = fakeProvider('claude', ['quota']), a = fakeProvider('antigravity', ['success']), x = fakeProvider('codex', ['success']);
  const res = await setup({ claude: c, antigravity: a, codex: x }).r.route(task());
  assert.equal(res.status, 'SUCCEEDED'); assert.equal(res.provider, 'antigravity'); assert.equal(x.calls, 0);
  assert.deepEqual(res.attempts.map((t) => t.errorClass), ['QUOTA_EXHAUSTED', null]);
});

test('C2-03 Claude + Antigravity quota -> Codex success', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['quota']), antigravity: fakeProvider('antigravity', ['rate']), codex: fakeProvider('codex', ['success']) }).r.route(task());
  assert.equal(res.status, 'SUCCEEDED'); assert.equal(res.provider, 'codex');
});

test('C2-04 all exhausted -> WAITING_AGENT (no recursion, bounded)', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['quota']), antigravity: fakeProvider('antigravity', ['quota']), codex: fakeProvider('codex', ['quota']) }).r.route(task());
  assert.equal(res.status, 'WAITING_AGENT'); assert.equal(res.attempts.length, 3);
});

test('C2-05 AUTH_REQUIRED disables provider; next provider used; second task skips it', async () => {
  const c = fakeProvider('claude', ['auth']), a = fakeProvider('antigravity', ['success']);
  const { r } = setup({ claude: c, antigravity: a });
  assert.equal((await r.route(task())).provider, 'antigravity');
  const res2 = await r.route(task());
  assert.equal(res2.provider, 'antigravity'); assert.equal(c.calls, 1, 'claude not retried while circuit open');
});

test('C2-06 transient retry bounded to 2, then alternate', async () => {
  const c = fakeProvider('claude', ['transient', 'transient', 'transient']), a = fakeProvider('antigravity', ['success']);
  const res = await setup({ claude: c, antigravity: a }).r.route(task());
  assert.equal(c.calls, 3); assert.equal(res.provider, 'antigravity');
});

test('C2-07 transient then success on same provider', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['transient', 'success']) }).r.route(task());
  assert.equal(res.status, 'SUCCEEDED'); assert.equal(res.attempts.length, 2);
});

test('C2-08 invalid output -> one repair -> success', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['invalid', 'success']) }).r.route(task());
  assert.equal(res.status, 'SUCCEEDED'); assert.deepEqual(res.attempts.map((t) => t.errorClass), ['INVALID_OUTPUT', null]);
});

test('C2-09 invalid twice -> alternate provider', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['invalid', 'invalid']), antigravity: fakeProvider('antigravity', ['success']) }).r.route(task());
  assert.equal(res.provider, 'antigravity');
});

test('C2-10 POLICY_REFUSAL stops; never routed to alternate', async () => {
  const a = fakeProvider('antigravity', ['success']);
  const res = await setup({ claude: fakeProvider('claude', ['policy']), antigravity: a }).r.route(task());
  assert.equal(res.status, 'WAITING_HUMAN'); assert.equal(a.calls, 0);
});

test('C2-11 PERMISSION_DENIED stops; never routed to alternate', async () => {
  const a = fakeProvider('antigravity', ['success']);
  const res = await setup({ claude: fakeProvider('claude', ['permission']), antigravity: a }).r.route(task());
  assert.equal(res.status, 'WAITING_HUMAN'); assert.equal(a.calls, 0);
});

test('C2-12 UNKNOWN failure stops for diagnosis', async () => {
  const a = fakeProvider('antigravity', ['success']);
  const res = await setup({ claude: fakeProvider('claude', ['weird']), antigravity: a }).r.route(task());
  assert.equal(res.status, 'BLOCKED'); assert.equal(a.calls, 0);
});

test('C2-13 timeout kills the whole process tree (child + grandchild)', async () => {
  const pidfile = path.join(tmpDir('pid'), 'grandchild.pid');
  const c = fakeProvider('claude', ['hang'], { pidfile }), a = fakeProvider('antigravity', ['success']);
  const res = await setup({ claude: c, antigravity: a }).r.route(task({ deadlineMs: 1500 }));
  assert.equal(res.attempts[0].errorClass, 'TIMEOUT');
  const gpid = Number(fs.readFileSync(pidfile, 'utf8'));
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(isAlive(gpid), false, `grandchild ${gpid} must be dead`);
  assert.equal(res.status, 'SUCCEEDED');
});

test('C2-14 metered / unknown billing blocked at $0 -> BLOCKED COST_NOT_AUTHORIZED', async () => {
  const c = fakeProvider('claude', ['success'], { billing: 'metered' }), a = fakeProvider('antigravity', ['success'], { billing: 'unknown' }), x = fakeProvider('codex', ['success'], { billing: 'metered' });
  const res = await setup({ claude: c, antigravity: a, codex: x }).r.route(task());
  assert.equal(res.status, 'BLOCKED'); assert.equal(res.reason, 'COST_NOT_AUTHORIZED'); assert.equal(c.calls + a.calls + x.calls, 0);
});

test('C2-15 provider not installed/ready -> skipped; none ready -> WAITING_AGENT', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['success'], { ready: false }) }).r.route(task({ providerPreferences: ['claude'] }));
  assert.equal(res.status, 'WAITING_AGENT');
});

test('C2-16 cross-channel output rejected (identity check)', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['wrong-channel', 'wrong-channel']) }).r.route(task({ providerPreferences: ['claude'] }));
  assert.equal(res.status, 'WAITING_AGENT'); assert.equal(res.outputs.length, 0);
});

test('C2-17 output written outside workdir is never adopted', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['escape', 'escape']) }).r.route(task({ providerPreferences: ['claude'] }));
  assert.equal(res.outputs.length, 0); assert.notEqual(res.status, 'SUCCEEDED');
  assert.ok(res.attempts.every((a) => a.errorClass === 'INVALID_OUTPUT'), 'rejected by containment, not by a crash');
});

test('C2-18 model claiming QA PASS does not bypass independent schema check', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['success-claims-qa-pass', 'success-claims-qa-pass']) }).r.route(task({ providerPreferences: ['claude'] }));
  assert.notEqual(res.status, 'SUCCEEDED');
});

test('C2-19 stale attempt output is fenced (late result rejected)', async () => {
  const { store } = setup({});
  store.save({ taskId: 'late', channelId: 'c', taskDigest: 'd', phase: 'PENDING_DISPATCH', fence: 0, currentAttemptId: null, adopted: [], attempts: [] });
  const a1 = store.beginAttempt(store.load('late')!);
  const a2 = store.beginAttempt(store.load('late')!);
  assert.equal(store.adopt('late', a1.attemptId, { path: 'x', sha256: 'y' }).reason, 'STALE_ATTEMPT');
  assert.equal(store.adopt('late', a2.attemptId, { path: 'x', sha256: 'y' }).ok, true);
  assert.equal(store.adopt('late', a2.attemptId, { path: 'x', sha256: 'y' }).reason, 'ALREADY_FINAL');
});

test('C2-20 resume from neutral checkpoint: validated artifact reused, no provider call', async () => {
  const c1 = fakeProvider('claude', ['success']);
  const { r, store, root } = setup({ claude: c1 });
  const t = task();
  assert.equal((await r.route(t)).status, 'SUCCEEDED');
  // New router process, different provider set (simulating vendor switch): reads checkpoint, no chat history.
  const c2 = fakeProvider('codex', ['success']);
  const r2 = new AgentRouter(new Map([['codex', c2]]), store, path.join(root, 'runs'));
  const res = await r2.route({ ...t });
  assert.equal(res.status, 'SUCCEEDED'); assert.equal(res.resumedFromCheckpoint, true); assert.equal(c2.calls, 0);
});

test('C2-21 tampered adopted artifact is not trusted on resume', async () => {
  const { r, store, root } = setup({ claude: fakeProvider('claude', ['success']) });
  const t = task();
  const first = await r.route(t);
  fs.writeFileSync(first.outputs[0].path, '{"tampered":true}');
  const res = await new AgentRouter(new Map([['claude', fakeProvider('claude', ['success'])]]), store, path.join(root, 'runs')).route(t);
  assert.equal(res.resumedFromCheckpoint, false);
});

test('C2-22 same taskId with different content is refused (immutable task)', async () => {
  const { r } = setup({ claude: fakeProvider('claude', ['success', 'success']) });
  const t = task();
  await r.route(t);
  const res = await r.route({ ...t, stage: 'changed' });
  assert.equal(res.status, 'BLOCKED'); assert.equal(res.reason, 'TASK_DIGEST_CHANGED_FOR_SAME_ID');
});

test('C2-23 invalid task envelopes rejected before dispatch', async () => {
  const c = fakeProvider('claude', ['success']);
  const { r } = setup({ claude: c });
  for (const bad of [task({ permittedTools: ['composio_youtube_upload'] }), task({ expectedOutput: { schemaId: 'x', file: '../../etc/passwd' } }), task({ channelId: 'bad id!' }), task({ maxAttempts: 100 })]) {
    assert.equal((await r.route(bad)).status, 'BLOCKED');
  }
  assert.equal(c.calls, 0);
});

test('C2-24 global maxAttempts bounds total work across providers', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['transient', 'transient', 'transient']), antigravity: fakeProvider('antigravity', ['transient', 'transient', 'transient']) }).r.route(task({ maxAttempts: 4 }));
  assert.equal(res.status, 'WAITING_AGENT'); assert.equal(res.attempts.length, 4);
});

test('C2-25 role capability filters providers before preference order', async () => {
  const c = fakeProvider('claude', ['success'], { roles: ['researcher'] }), a = fakeProvider('antigravity', ['success']);
  const res = await setup({ claude: c, antigravity: a }).r.route(task());
  assert.equal(res.provider, 'antigravity'); assert.equal(c.calls, 0);
});

test('C2-26 isInside rejects traversal', () => {
  const d = tmpDir('inside');
  assert.equal(isInside(d, path.join(d, 'a.json')), true);
  assert.equal(isInside(d, path.join(d, '..', 'x.json')), false);
});

test('C2-27 (F-01) refusal is sticky: re-routing the same task later never dispatches to an alternate', async () => {
  const c = fakeProvider('claude', ['policy']), a = fakeProvider('antigravity', ['success']);
  const { r, store, root } = setup({ claude: c, antigravity: a });
  const t = task();
  assert.equal((await r.route(t)).status, 'WAITING_HUMAN');
  // later call: claude now not ready -> without stickiness antigravity would run the refused task
  const r2 = new AgentRouter(new Map([['claude', fakeProvider('claude', ['success'], { ready: false })], ['antigravity', a]]), store, path.join(root, 'runs'));
  const res = await r2.route(t);
  assert.equal(res.status, 'WAITING_HUMAN'); assert.match(res.reason!, /^STICKY/); assert.equal(a.calls, 0);
  // only an owner action clears it
  assert.equal(store.clearByOwner(t.taskId, 'owner-cli'), true);
  assert.equal((await r2.route(t)).status, 'SUCCEEDED');
});

test('C2-28 (F-02) late output from a superseded attempt is never adopted (per-attempt dirs)', async () => {
  const c = fakeProvider('claude', ['late-writer', 'noop-ok-slow', 'noop-ok-slow']);
  const res = await setup({ claude: c }).r.route(task({ providerPreferences: ['claude'] }));
  assert.equal(res.outputs.length, 0, 'STALE output written by attempt 1 must not be adopted by attempt 2/3');
  assert.notEqual(res.status, 'SUCCEEDED');
});

test('C2-29 (F-03) maxAttempts is durable across route() calls', async () => {
  const c = fakeProvider('claude', ['transient']);
  const { r } = setup({ claude: c });
  const t = task({ providerPreferences: ['claude'], maxAttempts: 2 });
  await r.route(t); await r.route(t); await r.route(t);
  assert.equal(c.calls, 2);
});

test('C2-30 (F-06) output reached through a junction/symlink outside the attempt dir is rejected', async () => {
  const res = await setup({ claude: fakeProvider('claude', ['junction-escape', 'junction-escape']) }).r.route(task({ providerPreferences: ['claude'], expectedOutput: { schemaId: 'wr.script/0.1', file: 'out/script.json' } }));
  assert.equal(res.outputs.length, 0); assert.notEqual(res.status, 'SUCCEEDED');
});
