/** R1-T08/T09 (fixture part): the LIVE Claude CLI adapter refuses before dispatch unless every gate holds. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { ClaudeCliCreativeAgent, claudeCliArgvPreflight, claudeCliDigest, claudeCliGateProblems, parseClaudeCliEnvelope, type ClaudeCliConfig, type ClaudeAuthStatus } from '../src/agent-claude-cli.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-claude-cli-test-'));
const FAKE = path.join(tmp, 'fake-claude.mjs');
// Fake CLI: records its argv/cwd/env-keys and the stdin it got to a log, then prints a JSON envelope chosen by the MODE_ word in that stdin input.
fs.writeFileSync(
  FAKE,
  `import fs from 'node:fs';
const args = process.argv.slice(2);
let input = '';
try { input = fs.readFileSync(0, 'utf8'); } catch { input = ''; }
fs.appendFileSync(${JSON.stringify(path.join(tmp, 'calls.log'))}, JSON.stringify({ args, stdin: input, cwd: process.cwd(), cwdEntries: fs.readdirSync(process.cwd()), envKeys: Object.keys(process.env) }) + '\\n');
if (input.includes('MODE_BADARG')) { process.stderr.write('Error: --json-schema is not a valid JSON Schema'); process.exit(1); }
else if (input.includes('MODE_NOAUTH')) console.log(JSON.stringify({ type: 'result', is_error: true, total_cost_usd: 0, result: 'Not logged in' }));
else if (input.includes('MODE_SLEEP')) setTimeout(() => {}, 60000);
else if (input.includes('MODE_REFUSE')) console.log(JSON.stringify({ type: 'result', is_error: false, stop_reason: 'refusal', result: '' }));
else if (input.includes('MODE_QUOTA')) console.log(JSON.stringify({ type: 'result', is_error: true, subtype: 'error_during_execution', errors: ['usage limit reached (429)'] }));
else if (input.includes('MODE_BUDGET')) console.log(JSON.stringify({ type: 'result', is_error: true, subtype: 'error_max_budget_usd', errors: ['Reached maximum budget ($0.02)'], total_cost_usd: 0.21, modelUsage: { m: { inputTokens: 1202, outputTokens: 38, cacheCreationInputTokens: 213291, costBasis: 'list' } } }));
else if (input.includes('MODE_PAGE')) console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify({ html: '<p class="x">'.repeat(6000) }), structured_output: { html: '<p class="x">'.repeat(6000) }, total_cost_usd: 0.5, modelUsage: {} }));
else if (input.includes('MODE_BIG')) console.log(JSON.stringify({ type: 'result', is_error: false, structured_output: { blob: 'x'.repeat(30000) } }));
else console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: { ok: true }, total_cost_usd: 0.001, modelUsage: { m: { inputTokens: 900, outputTokens: 20, cacheCreationInputTokens: 0, cacheReadInputTokens: 0, costBasis: 'list' } } }));
`,
);
const cfg = (o: Partial<ClaudeCliConfig> = {}): ClaudeCliConfig => ({
  exe: process.execPath, exeArgs: [FAKE], model: 'claude-haiku-5-5', systemPrompt: 'Return JSON only.', jsonSchema: '{"type":"object"}', timeoutMs: 20_000, maxBudgetUsd: 0.1,
  scratchRoot: path.join(tmp, 'scratch'), consumedDir: path.join(tmp, 'consumed'), ...o,
});
const SUB: ClaudeAuthStatus = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'team' };
const approve = (c: ClaudeCliConfig, input: string) => ({ digest: claudeCliDigest(c, input), approvedBy: 'owner' as const, approvedAt: '2026-12-04T00:00:00Z', note: 'test' });
const calls = () => (fs.existsSync(path.join(tmp, 'calls.log')) ? fs.readFileSync(path.join(tmp, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean).length : 0);
const cleanEnv = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' };

describe('R1-T08 Claude CLI LIVE adapter: approval, billing and tool scope fail closed', () => {
  it('gates: missing/mismatched approval, API key env, non-subscription auth, unknown auth, oversize input, long timeout, option-like input', () => {
    const c = cfg();
    const input = 'Write a JSON storyboard.';
    expect(claudeCliGateProblems(c, input, approve(c, input), 0, SUB, cleanEnv)).toEqual([]);
    expect(claudeCliGateProblems(c, input, null, 0, SUB, cleanEnv).join()).toMatch(/no owner approval/);
    expect(claudeCliGateProblems(c, input, approve(c, 'other input'), 0, SUB, cleanEnv).join()).toMatch(/digest does not match/);
    expect(claudeCliGateProblems(cfg({ model: 'claude-opus-5-5' }), input, approve(c, input), 0, SUB, cleanEnv).join()).toMatch(/digest does not match/);
    expect(claudeCliGateProblems(c, input, approve(c, input), 1, SUB, cleanEnv).join()).toMatch(/single-use/);
    expect(claudeCliGateProblems(c, input, approve(c, input), 0, SUB, { ...cleanEnv, ANTHROPIC_API_KEY: 'sk-x' }).join()).toMatch(/ANTHROPIC_API_KEY/);
    expect(claudeCliGateProblems(c, input, approve(c, input), 0, { ...SUB, authMethod: 'api-key' }, cleanEnv).join()).toMatch(/subscription login/);
    expect(claudeCliGateProblems(c, input, approve(c, input), 0, { ...SUB, apiProvider: 'bedrock' }, cleanEnv).join()).toMatch(/firstParty/);
    expect(claudeCliGateProblems(c, input, approve(c, input), 0, null, cleanEnv).join()).toMatch(/auth status unknown/);
    const big = 'x'.repeat(24_001);
    expect(claudeCliGateProblems(c, big, approve(c, big), 0, SUB, cleanEnv).join()).toMatch(/24000/);
    // A7 step 9: the input is on stdin, so a quote-heavy 23k input no longer counts against the Windows command line
    const quoted = '"'.repeat(23_000);
    expect(claudeCliGateProblems(c, quoted, approve(c, quoted), 0, SUB, cleanEnv)).toEqual([]);
    // ... while an oversized fixed option (here the JSON schema) still trips the command-line check
    const wide = cfg({ jsonSchema: JSON.stringify({ description: '"'.repeat(16_000) }) });
    expect(claudeCliGateProblems(wide, input, approve(wide, input), 0, SUB, cleanEnv).join()).toMatch(/command line ~\d+ chars > 30000/);
    // A7 Professional Mode: up to 10 min, chosen by the owner and bound in the digest
    const ten = cfg({ timeoutMs: 600_000 });
    expect(claudeCliGateProblems(ten, input, approve(ten, input), 0, SUB, cleanEnv)).toEqual([]);
    expect(claudeCliDigest(ten, input)).not.toBe(claudeCliDigest(c, input));
    const cap = cfg({ maxOutputTokens: 64_000 });
    expect(claudeCliGateProblems(cap, input, approve(cap, input), 0, SUB, cleanEnv)).toEqual([]);
    expect(claudeCliGateProblems(cap, input, approve(c, input), 0, SUB, cleanEnv).join()).toMatch(/digest does not match/);
    for (const n of [7_999, 128_001, 1.5]) { const b = cfg({ maxOutputTokens: n }); expect(claudeCliGateProblems(b, input, approve(b, input), 0, SUB, cleanEnv).join()).toMatch(/max output tokens/); }
    const slow = cfg({ timeoutMs: 601_000 });
    expect(claudeCliGateProblems(slow, input, approve(slow, input), 0, SUB, cleanEnv).join()).toMatch(/timeout/);
    expect(claudeCliGateProblems(c, '--tools Bash', approve(c, '--tools Bash'), 0, SUB, cleanEnv).join()).toMatch(/must not start with/);
  });

  it('refused calls never spawn; an approved call runs once in a fresh empty dir with an allowlisted env and empty tools', async () => {
    const before = calls();
    const c = cfg();
    const input = 'Write a JSON storyboard. MODE_OK';
    const denied = new ClaudeCliCreativeAgent(c, approve(c, 'something else'), { authProbe: () => SUB, env: cleanEnv });
    await expect(denied.invoke(input, { maxOutputChars: 24_000 })).rejects.toThrow(/refused before dispatch/);
    expect(denied.receipts[0]!.outcome).toBe('BLOCKED');
    await expect(new ClaudeCliCreativeAgent(c, approve(c, input), { authProbe: () => ({ ...SUB, authMethod: 'api-key' }), env: cleanEnv }).health()).resolves.toMatchObject({ available: false });
    expect(calls()).toBe(before);

    const a = new ClaudeCliCreativeAgent(c, approve(c, input), { authProbe: () => SUB, env: { ...cleanEnv, GITHUB_TOKEN: 'ghp_x', HTTPS_PROXY: 'http://p' } });
    expect((await a.health()).available).toBe(true);
    const out = await a.invoke(input, { maxOutputChars: 24_000 });
    expect(out).toMatchObject({ outcome: 'OK', text: '{"ok":true}', tokensIn: 900, tokensOut: 20 });
    expect(calls()).toBe(before + 1);
    const log = JSON.parse(fs.readFileSync(path.join(tmp, 'calls.log'), 'utf8').trim().split('\n').at(-1)!) as { args: string[]; stdin: string; cwd: string; cwdEntries: string[]; envKeys: string[] };
    // the prompt arrives on stdin, verbatim, and never on the command line
    expect(log.stdin).toBe(input);
    expect(log.args.some((x) => x.includes('storyboard'))).toBe(false);
    expect(log.args[0]).toBe('-p');
    // A7 01b2: room for in-call schema retries (2 turns ended the approved call with error_max_turns)
    expect(log.args[log.args.indexOf('--max-turns') + 1]).toBe('4');
    expect(log.cwdEntries).toEqual([]);
    expect(log.cwd.startsWith(path.join(tmp, 'scratch'))).toBe(true);
    expect(log.envKeys.some((k) => /TOKEN|PROXY/i.test(k))).toBe(false);
    expect(log.args[log.args.indexOf('--tools') + 1]).toBe('');
    expect(log.args).toEqual(expect.arrayContaining(['--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--system-prompt']));
    expect(log.args[log.args.indexOf('--setting-sources') + 1]).toBe('project'); // user/local settings (hooks, env, apiKeyHelper) not loaded
    expect(JSON.parse(log.args[log.args.indexOf('--settings') + 1]!)).toEqual({ disableAllHooks: true });
    expect(a.receipts[0]).toMatchObject({ outcome: 'OK', inputChars: input.length, auth: { authMethod: 'claude.ai', subscriptionType: 'team' } });
    expect(JSON.stringify(a.receipts[0])).not.toContain(input); // the receipt keeps the input hash, not the text
    // single use: a second call is refused before dispatch
    await expect(a.invoke(input, { maxOutputChars: 24_000 })).rejects.toThrow(/single-use/);
    expect(calls()).toBe(before + 1);
    // ... also by a NEW instance / process holding the same approval: the consumed marker is persistent
    expect(fs.existsSync(path.join(tmp, 'consumed', `${claudeCliDigest(c, input)}.consumed`))).toBe(true);
    const again = new ClaudeCliCreativeAgent(c, approve(c, input), { authProbe: () => SUB, env: cleanEnv });
    expect(again.liveApproved()).toBe(false);
    expect((await again.health()).available).toBe(false);
    await expect(again.invoke(input, { maxOutputChars: 24_000 })).rejects.toThrow(/single-use/);
    expect(calls()).toBe(before + 1);
  });

  it('A7 Professional Mode: an owner-set output cap reaches the child as CLAUDE_CODE_MAX_OUTPUT_TOKENS (and nothing else is added)', async () => {
    const c = cfg({ maxOutputTokens: 64_000 });
    const input = 'Write a JSON storyboard with a page. MODE_OK';
    const a = new ClaudeCliCreativeAgent(c, approve(c, input), { authProbe: () => SUB, env: cleanEnv });
    await expect(a.invoke(input, { maxOutputChars: 24_000 })).resolves.toMatchObject({ outcome: 'OK' });
    const log = JSON.parse(fs.readFileSync(path.join(tmp, 'calls.log'), 'utf8').trim().split('\n').at(-1)!) as { envKeys: string[] };
    expect(log.envKeys.filter((k) => /TOKEN/i.test(k))).toEqual(['CLAUDE_CODE_MAX_OUTPUT_TOKENS']);
    // a page-sized envelope (~170k chars: the escaped page twice) is captured whole, not cut to INVALID_OUTPUT
    const page = 'A page. MODE_PAGE';
    const b = new ClaudeCliCreativeAgent(c, approve(c, page), { authProbe: () => SUB, env: cleanEnv });
    const got = await b.invoke(page, { maxOutputChars: 96_000 });
    expect(b.receipts[0]!.outcome).toBe('OK');
    expect(JSON.parse(got.text).html.length).toBe(13 * 6000);
  });

  it('an already-cancelled call never consumes the approval; another executable at the same name needs a new approval', async () => {
    const before = calls();
    const c = cfg();
    const input = 'storyboard MODE_OK cancelled';
    const ac = new AbortController();
    ac.abort();
    const a = new ClaudeCliCreativeAgent(c, approve(c, input), { authProbe: () => SUB, env: cleanEnv });
    await expect(a.invoke(input, { maxOutputChars: 24_000, signal: ac.signal })).rejects.toThrow(/cancelled before dispatch/);
    expect(a.liveApproved()).toBe(true);
    expect(calls()).toBe(before);
    // the digest binds the resolved executable path and its file hash, not just the basename
    const copyDir = path.join(tmp, 'other-bin');
    fs.mkdirSync(copyDir, { recursive: true });
    const other = path.join(copyDir, path.basename(process.execPath));
    fs.writeFileSync(other, 'not the same binary');
    expect(claudeCliDigest(cfg({ exe: other }), input)).not.toBe(claudeCliDigest(c, input));
  });

  it('timeout kills the call (TRANSIENT, approval still consumed); oversize output is INVALID, not accepted', async () => {
    const c = cfg({ timeoutMs: 1_500 });
    const slow = 'storyboard MODE_SLEEP';
    const a = new ClaudeCliCreativeAgent(c, approve(c, slow), { authProbe: () => SUB, env: cleanEnv });
    expect((await a.invoke(slow, { maxOutputChars: 24_000 })).outcome).toBe('TRANSIENT');
    expect(a.receipts[0]!.timedOut).toBe(true);
    expect((await a.health()).available).toBe(false);
    const c2 = cfg();
    const big = 'storyboard MODE_BIG';
    const b = new ClaudeCliCreativeAgent(c2, approve(c2, big), { authProbe: () => SUB, env: cleanEnv });
    const r = await b.invoke(big, { maxOutputChars: 24_000 });
    expect(r.text).toBe('<invalid>');
    expect(b.receipts[0]!.outcome).toBe('INVALID_OUTPUT');
  });

  it('argv preflight (no credentials) accepts a valid argv and reports a CLI option error; a failed call keeps a redacted stderr tail', async () => {
    expect(claudeCliArgvPreflight(cfg(), 'storyboard MODE_NOAUTH')).toMatchObject({ ok: true });
    const bad = claudeCliArgvPreflight(cfg(), 'storyboard MODE_BADARG');
    expect(bad.ok).toBe(false);
    expect(bad.detail).toMatch(/not a valid JSON Schema/);
    const c = cfg();
    const input = 'storyboard MODE_BADARG live';
    const a = new ClaudeCliCreativeAgent(c, approve(c, input), { authProbe: () => SUB, env: cleanEnv });
    await a.invoke(input, { maxOutputChars: 24_000 });
    expect(a.receipts[0]).toMatchObject({ outcome: 'INVALID_OUTPUT', exitCode: 1 });
    expect(a.receipts[0]!.stderrTail).toMatch(/not a valid JSON Schema/);
  });

  it('envelope mapping: refusal sticky, quota fails over, post-hoc budget error is TRANSIENT with usage kept', () => {
    expect(parseClaudeCliEnvelope('{"type":"result","stop_reason":"refusal"}').outcome).toBe('POLICY_REFUSAL');
    expect(parseClaudeCliEnvelope('{"type":"result","is_error":true,"errors":["usage limit reached (429)"]}').outcome).toBe('QUOTA');
    const b = parseClaudeCliEnvelope(JSON.stringify({ type: 'result', is_error: true, subtype: 'error_max_budget_usd', errors: ['Reached maximum budget ($0.02)'], total_cost_usd: 0.213473, modelUsage: { 'claude-haiku-5-5': { inputTokens: 1202, outputTokens: 38, cacheCreationInputTokens: 213291, costBasis: 'list' } } }));
    expect(b).toMatchObject({ outcome: 'TRANSIENT', subtype: 'error_max_budget_usd', usage: { outputTokens: 38, cacheCreationTokens: 213291, listPriceUsd: 0.213473 } });
    expect(b.usage.servedModels).toEqual(['claude-haiku-5-5']); // the model that actually served the call (not only the requested one)
    expect(parseClaudeCliEnvelope('{"type":"result","stop_reason":"refusal"}').usage).toMatchObject({ outputTokens: null });
    expect(parseClaudeCliEnvelope('not json').outcome).toBe('INVALID_OUTPUT');
    expect(parseClaudeCliEnvelope('{"type":"result","is_error":false}').outcome).toBe('INVALID_OUTPUT');
 
  });
  it('A7 recovery: an error envelope keeps the CLI result text and HTTP status in the reason (subtype "success" said nothing)', () => {
    // the a7-05 SCRIPT failure: exit 1, is_error, subtype "success", reason recorded only as "success"
    const lim = parseClaudeCliEnvelope(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, result: "You've hit your 5-hour limit" }));
    expect(lim).toMatchObject({ outcome: 'QUOTA', reason: "success | HTTP 429 | You've hit your 5-hour limit" });
    expect(parseClaudeCliEnvelope(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'API Error: 529 Overloaded' })).outcome).toBe('QUOTA');
    const other = parseClaudeCliEnvelope(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, api_error_status: 400, result: 'API Error: 400 model not available' }));
    expect(other).toMatchObject({ outcome: 'TRANSIENT', reason: 'success | HTTP 400 | API Error: 400 model not available' });
    // the text is redacted and cut
    const sec = parseClaudeCliEnvelope(JSON.stringify({ type: 'result', is_error: true, result: 'bad key sk-ant-api03-' + 'a'.repeat(40) + ' ' + 'x'.repeat(400) }));
    expect(sec.reason).not.toMatch(/sk-ant-api03-a{10}/);
    expect(sec.reason.length).toBeLessThanOrEqual(300);
  });
});
