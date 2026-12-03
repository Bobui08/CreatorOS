import { describe, it, expect } from 'vitest';
import { runCli } from '@wr/cli';
import { parse } from '../../apps/cli/src/main.ts';
import { tmpDir } from '@wr/testing';

describe('A1-T16 CLI argument parsing (A1-BUG-06)', () => {
  it('boolean flags never consume the next positional argument', () => {
    expect(parse(['--json', 'jobs', 'list', 'work-rewired'])).toEqual({ pos: ['jobs', 'list', 'work-rewired'], flags: { json: true } });
    expect(parse(['run', 'ch', 'plan', '--simulate', '--no-publish', 'x'])).toEqual({ pos: ['run', 'ch', 'plan', 'x'], flags: { simulate: true, 'no-publish': true } });
    expect(parse(['--data', 'D:/d', 'status'])).toEqual({ pos: ['status'], flags: { data: 'D:/d' } });
    expect(parse(['export', 'out', '--deactivate-source'])).toEqual({ pos: ['export', 'out'], flags: { 'deactivate-source': true } });
  });

  it('`wr --json channel list` runs the command and prints JSON', async () => {
    const out: string[] = [];
    const code = await runCli(['--json', 'channel', 'list', '--data', tmpDir('wr-cli-')], { out: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`) });
    expect(code).toBe(0);
    expect(Array.isArray(JSON.parse(out.join('\n')))).toBe(true);
  });
});
