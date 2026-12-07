import { describe, it, expect } from 'vitest';
import { PassThrough } from 'node:stream';
import { createLineReader } from '../../apps/cli/src/line-reader.ts';

describe('A6 S0 publisher line reader (pump-hang fix)', () => {
  it('returns lines in order and truncates long input', async () => {
    const s = new PassThrough();
    const read = createLineReader(s, 1000, 5);
    s.write('hello world\nsecond\n');
    expect(await read()).toBe('hello');
    expect(await read()).toBe('secon');
  });

  it('a timed-out read returns "" and the late line goes to the NEXT read (not lost)', async () => {
    const s = new PassThrough();
    const read = createLineReader(s, 30);
    expect(await read()).toBe('');
    s.write('late phrase\n');
    expect(await read()).toBe('late phrase');
  });

  it('end of input returns ""', async () => {
    const s = new PassThrough();
    const read = createLineReader(s, 1000);
    s.end();
    expect(await read()).toBe('');
  });
});
