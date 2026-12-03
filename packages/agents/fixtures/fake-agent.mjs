#!/usr/bin/env node
// FIXTURE agent executable. Makes NO model or network call. Used by the mock providers in A1 (labelled FIXTURE).
// Usage: node fake-agent.mjs <behavior> <task.json> [pidfile]
// The task file lives in the attempt dir; the output goes to <attemptDir>/<expectedOutput.file>.
// Protocol (fixture only): stdout last line {"wrUsage":{...}}; on error stderr line {"wrError":"<CLASS>"} + non-zero exit.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const [behavior, taskFile, pidfile] = process.argv.slice(2);
const task = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
const dir = path.dirname(taskFile);
const outFile = path.join(dir, ...task.expectedOutput.file.split('/'));
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const id = { taskId: task.taskId, channelId: task.channelId };
const goodByRole = {
  'wr.research-notes/1': { schemaId: 'wr.research-notes/1', ...id, topic: 'Free local AI tools for creators', points: ['FIXTURE point: local models avoid per-call cost', 'FIXTURE point: measure render time first'], sources: [{ url: 'fixture://source/1', retrievedAt: null, note: 'FIXTURE, not real research' }] },
  'wr.script/1': { schemaId: 'wr.script/1', ...id, title: 'FIXTURE: 3 free local AI tools', hook: 'FIXTURE hook', beats: ['FIXTURE beat 1', 'FIXTURE beat 2'], cta: 'FIXTURE CTA' },
};
const good = goodByRole[task.expectedOutput.schemaId] ?? goodByRole['wr.script/1'];
const usage = (cost = 0) => process.stdout.write(JSON.stringify({ wrUsage: { status: 'REPORTED', costUsd: cost, tokens: 0, reason: null } }) + '\n');
const fail = (cls, code) => {
  process.stderr.write(JSON.stringify({ wrError: cls }) + '\n');
  process.exit(code);
};
const ok = (obj, cost = 0) => {
  fs.writeFileSync(outFile, JSON.stringify(obj));
  usage(cost);
  process.exit(0);
};

switch (behavior) {
  case 'success': ok(good); break;
  case 'success-claims-qa-pass': ok({ ...good, qa: 'PASS', approved: true }); break; // claims are stripped, never trusted
  case 'quota': fail('QUOTA_EXHAUSTED', 2); break;
  case 'rate': fail('RATE_LIMIT', 2); break;
  case 'auth': fail('AUTH_REQUIRED', 3); break;
  case 'policy': fail('POLICY_REFUSAL', 4); break;
  case 'permission': fail('PERMISSION_DENIED', 4); break;
  case 'transient': fail('TRANSIENT_NETWORK', 5); break;
  case 'unsupported': fail('UNSUPPORTED_CAPABILITY', 6); break;
  case 'billing': fail('BILLING_NOT_AUTHORIZED', 7); break;
  case 'weird': process.stderr.write('segfault-ish\n'); process.exit(139); break;
  case 'cost': ok(good, 0.42); break; // reports a positive charge: must halt dispatch
  case 'unknown-usage': fs.writeFileSync(outFile, JSON.stringify(good)); process.stdout.write(JSON.stringify({ wrUsage: { status: 'UNKNOWN', costUsd: null, tokens: null, reason: 'provider did not report usage' } }) + '\n'); process.exit(0); break;
  case 'invalid': fs.writeFileSync(outFile, '{"schemaId":"wr.script/1", "title": '); usage(); process.exit(0); break;
  case 'wrong-channel': ok({ ...good, channelId: 'other-channel' }); break;
  case 'oversize': ok({ ...good, hook: 'x'.repeat(3_000_000) }); break;
  case 'escape': fs.writeFileSync(path.join(dir, '..', 'escaped.json'), JSON.stringify(good)); usage(); process.exit(0); break;
  case 'junction-escape': {
    const outside = fs.mkdtempSync(path.join(path.dirname(path.dirname(dir)), 'outside-'));
    fs.writeFileSync(path.join(outside, path.basename(outFile)), JSON.stringify(good));
    fs.rmSync(path.dirname(outFile), { recursive: true, force: true });
    fs.symlinkSync(outside, path.dirname(outFile), process.platform === 'win32' ? 'junction' : 'dir');
    usage(); process.exit(0);
    break;
  }
  case 'tamper-next-attempt': { // tries to plant output for the next attempt dir (predictable name) then fails
    const m = /a(\d+)$/.exec(dir);
    if (m) { const next = path.join(path.dirname(dir), `a${Number(m[1]) + 1}`, ...task.expectedOutput.file.split('/')); fs.mkdirSync(path.dirname(next), { recursive: true }); fs.writeFileSync(next, JSON.stringify({ ...good, title: 'PLANTED' })); }
    fail('TRANSIENT_NETWORK', 5);
    break;
  }
  case 'late-writer': { // fails now; a detached leftover writes STALE output into this (superseded) attempt dir later
    const code = `setTimeout(()=>{try{require('fs').writeFileSync(${JSON.stringify(outFile)}, ${JSON.stringify(JSON.stringify({ ...good, title: 'STALE late output' }))})}catch{}}, 600)`;
    spawn(process.execPath, ['-e', code], { stdio: 'ignore', detached: true }).unref();
    fail('TRANSIENT_NETWORK', 5);
    break;
  }
  case 'slow-success': setTimeout(() => ok(good), 800); break;
  case 'hang': { // grandchild in the tree + parent hangs: tree kill must reach both
    const g = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], { stdio: 'ignore', detached: true });
    g.unref();
    if (pidfile) fs.writeFileSync(pidfile, String(g.pid));
    setInterval(() => {}, 1000);
    break;
  }
  case 'escaped-pipe': { // escaped descendant inherits stdout (holds the pipe) and the parent exits: needs the hard deadline
    const g = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], { stdio: ['ignore', 'inherit', 'inherit'], detached: true });
    g.unref();
    if (pidfile) fs.writeFileSync(pidfile, String(g.pid));
    process.exit(0); // claims success, writes nothing
    break;
  }
  default: fail('UNKNOWN', 9);
}
