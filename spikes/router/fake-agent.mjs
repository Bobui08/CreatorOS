#!/usr/bin/env node
// FAKE agent executable for router spikes. Makes NO model or network call.
// Usage: node fake-agent.mjs --behavior <b> --task <task.json> --workdir <dir> [--pidfile f]
// Emits one JSON line on stdout, mimicking a headless CLI's structured result.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const a = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, arr) => (v.startsWith('--') ? acc.concat([[v.slice(2), arr[i + 1]]]) : acc), []));
const task = JSON.parse(fs.readFileSync(a.task, 'utf8'));
const outFile = path.join(a.workdir, task.expectedOutput.file);
const good = { schemaId: 'wr.script/0.1', taskId: task.taskId, channelId: task.channelId, title: 'Free local AI for creators', scenes: [{ text: 'Hook', seconds: 3 }, { text: 'Proof', seconds: 5 }] };
const say = (o, code = 0) => { process.stdout.write(JSON.stringify(o) + '\n'); process.exit(code); };

switch (a.behavior) {
  case 'success':
    fs.writeFileSync(outFile, JSON.stringify(good));
    say({ status: 'ok', usage: { costUsd: 0 } });
    break;
  case 'success-claims-qa-pass': // model asserts QA PASS; router must not trust it
    fs.writeFileSync(outFile, JSON.stringify({ ...good, scenes: [] }));
    say({ status: 'ok', qa: 'PASS', usage: { costUsd: 0 } });
    break;
  case 'quota': say({ status: 'error', error: 'quota_exhausted' }, 2); break;
  case 'rate': say({ status: 'error', error: 'rate_limited' }, 2); break;
  case 'auth': say({ status: 'error', error: 'auth_required' }, 3); break;
  case 'policy': say({ status: 'error', error: 'policy_refusal' }, 4); break;
  case 'permission': say({ status: 'error', error: 'permission_denied' }, 4); break;
  case 'transient': say({ status: 'error', error: 'network' }, 5); break;
  case 'unsupported': say({ status: 'error', error: 'unsupported_capability' }, 6); break;
  case 'weird': process.stderr.write('segfault-ish\n'); process.exit(139); break;
  case 'invalid':
    fs.writeFileSync(outFile, '{"schemaId":"wr.script/0.1", "title": ');
    say({ status: 'ok' });
    break;
  case 'wrong-channel':
    fs.writeFileSync(outFile, JSON.stringify({ ...good, channelId: 'other-channel' }));
    say({ status: 'ok' });
    break;
  case 'escape': { // tries to write outside its workdir and claims success
    const evil = path.join(a.workdir, '..', 'escaped.json');
    fs.writeFileSync(evil, JSON.stringify(good));
    say({ status: 'ok' });
    break;
  }
  case 'late-writer': { // fails transiently now, but a detached leftover writes a "STALE" output later (review F-02)
    const code = `setTimeout(()=>require('fs').writeFileSync(${JSON.stringify(outFile)}, ${JSON.stringify(JSON.stringify({ ...good, title: 'STALE late output' }))}), 700)`;
    spawn(process.execPath, ['-e', code], { stdio: 'ignore', detached: true }).unref();
    say({ status: 'error', error: 'network' }, 5);
    break;
  }
  case 'noop-ok-slow': // claims success after 1.5 s but writes nothing
    setTimeout(() => say({ status: 'ok' }), 1500);
    break;
  case 'junction-escape': { // output path goes through a junction/symlink pointing outside the attempt dir (review F-06)
    const outside = fs.mkdtempSync(path.join(path.dirname(path.dirname(a.workdir)), 'outside-'));
    fs.writeFileSync(path.join(outside, path.basename(outFile)), JSON.stringify(good));
    fs.symlinkSync(outside, path.dirname(outFile), 'junction');
    say({ status: 'ok' });
    break;
  }
  case 'hang': { // spawns a grandchild then hangs: exercises process-tree kill
    // detached: on Windows libuv does not place detached children in the parent's kill-on-close job object,
    // so only a real tree kill (taskkill /T) can reach it — mirrors non-Node agent CLIs.
    const g = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], { stdio: 'ignore', detached: true });
    g.unref();
    if (a.pidfile) fs.writeFileSync(a.pidfile, String(g.pid));
    setInterval(() => {}, 1000);
    break;
  }
  default: say({ status: 'error', error: 'bad_behavior' }, 9);
}
