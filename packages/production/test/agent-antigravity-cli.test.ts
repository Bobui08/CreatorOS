import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AGY_TOOL_ACTIONS, AntigravityCliCreativeAgent, agyCliArgv, agyCliDigest, agyCliGateProblems, agySettingsProblems, parseAgyEnvelope, type AgyCliConfig } from '../src/agent-antigravity-cli.ts';

const GOOD_SETTINGS = JSON.stringify({ useG1Credits: false, toolPermission: 'strict', permissions: { deny: AGY_TOOL_ACTIONS.map((a) => `${a}(*)`) } });
// a stand-in for agy (run by node): behaviour chosen by a MODE tag in the prompt; it also records its argv and cwd
const FAKE = `
const fs = require('fs'); const a = process.argv.slice(2); const p = a[a.indexOf('-p') + 1] || '';
fs.writeFileSync(process.env.TEMP + '/agy-fake-last.json', JSON.stringify({ argv: a, cwd: process.cwd(), files: fs.readdirSync('.'), keys: Object.keys(process.env) }));
if (p.includes('MODE:quota')) { console.log(JSON.stringify({ status: 'ERROR', error: 'RESOURCE_EXHAUSTED: weekly quota reached' })); process.exit(1); }
if (p.includes('MODE:hang')) { setTimeout(() => {}, 60000); return; }
if (p.includes('MODE:tool')) { process.stderr.write('permission request soft-denied: run_command'); console.log(JSON.stringify({ status: 'SUCCESS', structured_output: { ok: true } })); process.exit(0); }
console.log(JSON.stringify({ status: 'SUCCESS', response: '{"ok":true}', structured_output: { ok: true, echo: p.length }, usage: { input_tokens: 10, output_tokens: 5, thinking_tokens: 3, cache_read_tokens: 0 } }));
`;
function rig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-agy-'));
  const script = path.join(dir, 'fake-agy.cjs');
  fs.writeFileSync(script, FAKE);
  const settingsPath = path.join(dir, 'settings.json');
  fs.writeFileSync(settingsPath, GOOD_SETTINGS);
  const c: AgyCliConfig = { exe: process.execPath, exeArgs: [script], model: null, jsonSchema: '{"type":"object"}', timeoutMs: 175_000, scratchRoot: path.join(dir, 'scratch'), consumedDir: path.join(dir, 'consumed'), settingsPath };
  const approve = (input: string) => ({ digest: agyCliDigest(c, input, fs.readFileSync(settingsPath, 'utf8')), approvedBy: 'owner' as const, approvedAt: '2026-12-07T00:00:00Z', note: 'test' });
  return { dir, c, settingsPath, approve };
}

describe('A6 Antigravity CLI fallback adapter', () => {
  it('requires settings that keep paid credits off and deny every tool action', () => {
    expect(agySettingsProblems(null).join()).toMatch(/missing/);
    expect(agySettingsProblems('{').join()).toMatch(/not valid JSON/);
    expect(agySettingsProblems(GOOD_SETTINGS)).toEqual([]);
    const p = agySettingsProblems(JSON.stringify({ useG1Credits: true, modelProvider: 'gemini', gcp: {}, toolPermission: 'always-proceed', permissions: { deny: ['command(*)'] } })).join(' | ');
    for (const m of [/useG1Credits/, /modelProvider/, /gcp/, /always-proceed/, /write_file\(\*\)/, /mcp\(\*\)/]) expect(p).toMatch(m);
    expect(agySettingsProblems(JSON.stringify({ permissions: { deny: AGY_TOOL_ACTIONS.map((a) => `${a}(*)`) } })).join()).toMatch(/useG1Credits must be false/);
  });

  it('gates on the exact digest (settings included), single use, env, size and option-looking input', () => {
    const { c, settingsPath, approve } = rig();
    const s = fs.readFileSync(settingsPath, 'utf8');
    expect(agyCliGateProblems(c, 'hello', approve('hello'), 0, s, {})).toEqual([]);
    expect(agyCliGateProblems(c, 'hello', null, 0, s, {}).join()).toMatch(/no owner approval/);
    expect(agyCliGateProblems(c, 'hello', approve('hello'), 1, s, {}).join()).toMatch(/single-use/);
    expect(agyCliGateProblems(c, 'hello', approve('hello'), 0, s + ' ', {}).join()).toMatch(/digest does not match/); // a settings edit voids the approval
    expect(agyCliGateProblems(c, 'hello', approve('hello'), 0, s, { GEMINI_API_KEY: 'x' }).join()).toMatch(/GEMINI_API_KEY/);
    expect(agyCliGateProblems(c, '--yolo', approve('--yolo'), 0, s, {}).join()).toMatch(/must not start with/);
    expect(agyCliGateProblems(c, 'x'.repeat(20_001), approve('x'.repeat(20_001)), 0, s, {}).join()).toMatch(/20000/);
    expect(agyCliGateProblems({ ...c, timeoutMs: 100_000 }, 'hello', approve('hello'), 0, s, {}).join()).toMatch(/after --print-timeout/);
    expect(agyCliArgv(c, 'hello')).toEqual(['-p', 'hello', '--output-format', 'json', '--json-schema', 'schema.json', '--print-timeout', '170s', '--disable-slash-commands', '--sandbox']);
  });

  it('parses the print-mode envelope: structured output, quota, refusal, tool activity rejected', () => {
    expect(parseAgyEnvelope(JSON.stringify({ status: 'SUCCESS', structured_output: { a: 1 }, usage: { output_tokens: 7 } }), '')).toMatchObject({ outcome: 'OK', text: '{"a":1}', usage: { outputTokens: 7 } });
    expect(parseAgyEnvelope(JSON.stringify({ status: 'ERROR', error: 'RESOURCE_EXHAUSTED quota' }), '').outcome).toBe('QUOTA');
    expect(parseAgyEnvelope('You have reached your usage limit', '').outcome).toBe('QUOTA');
    expect(parseAgyEnvelope(JSON.stringify({ status: 'ERROR', error: 'blocked by safety policy' }), '').outcome).toBe('POLICY_REFUSAL');
    expect(parseAgyEnvelope(JSON.stringify({ status: 'SUCCESS', response: 'x' }), '').outcome).toBe('INVALID_OUTPUT');
    expect(parseAgyEnvelope(JSON.stringify({ status: 'SUCCESS', structured_output: { a: 1 } }), 'permission request soft-denied: run_command').outcome).toBe('POLICY_VIOLATION');
  });

  it('runs once in a fresh dir with the schema file and a minimal env, then refuses a second call; quota and tool use are reported', async () => {
    const { c, approve } = rig();
    const a = new AntigravityCliCreativeAgent(c, approve('write it'), { PATH: process.env.PATH, TEMP: process.env.TEMP, SystemRoot: process.env.SystemRoot, SECRET_TOKEN: 'x' });
    expect((await a.health()).available).toBe(true);
    const r = await a.invoke('write it', { maxOutputChars: 24_000 });
    expect(r).toMatchObject({ outcome: 'OK', text: '{"ok":true,"echo":8}', tokensOut: 5 });
    const seen = JSON.parse(fs.readFileSync(path.join(process.env.TEMP!, 'agy-fake-last.json'), 'utf8'));
    expect(seen.files).toEqual(['schema.json']);
    expect(seen.keys).not.toContain('SECRET_TOKEN');
    expect(fs.existsSync(seen.cwd)).toBe(false); // scratch removed
    await expect(a.invoke('write it', { maxOutputChars: 24_000 })).rejects.toThrow(/single-use/);
    expect(a.receipts.map((x) => x.outcome)).toEqual(['OK', 'BLOCKED']);
    const q = rig();
    const qa = new AntigravityCliCreativeAgent(q.c, q.approve('MODE:quota'), { PATH: process.env.PATH, TEMP: process.env.TEMP, SystemRoot: process.env.SystemRoot });
    expect((await qa.invoke('MODE:quota', { maxOutputChars: 24_000 })).outcome).toBe('QUOTA');
    const t = rig();
    const ta = new AntigravityCliCreativeAgent(t.c, t.approve('MODE:tool'), { PATH: process.env.PATH, TEMP: process.env.TEMP, SystemRoot: process.env.SystemRoot });
    expect(await ta.invoke('MODE:tool', { maxOutputChars: 24_000 })).toMatchObject({ outcome: 'OK', text: '<invalid>' });
    expect(ta.receipts[0]!.outcome).toBe('POLICY_VIOLATION');
  });

  it('A7 S4: cancellation kills the owned process tree mid-call: TRANSIENT, approval consumed, never re-run', async () => {
    const h = rig();
    const ha = new AntigravityCliCreativeAgent(h.c, h.approve('MODE:hang'), { PATH: process.env.PATH, TEMP: process.env.TEMP, SystemRoot: process.env.SystemRoot });
    const ac = new AbortController();
    const t0 = Date.now();
    setTimeout(() => ac.abort(), 400);
    const r = await ha.invoke('MODE:hang', { maxOutputChars: 24_000, signal: ac.signal });
    expect(r.outcome).toBe('TRANSIENT');
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(ha.receipts[0]).toMatchObject({ outcome: 'TRANSIENT', timedOut: false, reason: 'cancelled' });
    await expect(ha.invoke('MODE:hang', { maxOutputChars: 24_000 })).rejects.toThrow(/single-use/);
  });
});
