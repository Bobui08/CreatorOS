import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readRegularFileBounded } from '../src/index.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-core-read-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('readRegularFileBounded (closeout: outbox replacement race)', () => {
  it('reads a small regular file; refuses missing, directory, oversize', () => {
    const f = path.join(dir, 'a.json');
    fs.writeFileSync(f, '{"ok":true}');
    expect(readRegularFileBounded(f, 64)).toEqual({ ok: true, text: '{"ok":true}' });
    expect(readRegularFileBounded(path.join(dir, 'none.json'), 64)).toEqual({ ok: false, code: 'MISSING' });
    expect(readRegularFileBounded(dir, 64)).toEqual({ ok: false, code: 'NOT_A_REGULAR_FILE' });
    expect(readRegularFileBounded(f, 4)).toEqual({ ok: false, code: 'TOO_LARGE' });
  });
  it('a file replaced between the check and the read is refused, never followed', () => {
    const f = path.join(dir, 'b.json');
    fs.writeFileSync(f, '{"v":1}');
    const other = path.join(dir, 'b.other');
    fs.writeFileSync(other, '{"v":"swapped"}');
    // another file renamed over the checked one: a different inode
    expect(readRegularFileBounded(f, 64, { afterCheck: () => fs.renameSync(other, f) })).toEqual({ ok: false, code: 'NOT_A_REGULAR_FILE' });
    // the same file grown past the cap after the size check: the bounded read stops
    fs.writeFileSync(f, '{"v":1}');
    expect(readRegularFileBounded(f, 16, { afterCheck: () => fs.appendFileSync(f, 'x'.repeat(100)) })).toEqual({ ok: false, code: 'TOO_LARGE' });
    // removed after the check
    expect(readRegularFileBounded(f, 1024, { afterCheck: () => fs.rmSync(f) })).toEqual({ ok: false, code: 'MISSING' });
  });
});
