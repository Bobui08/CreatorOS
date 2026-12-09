// A7 step 8: the frame-capture helpers accept only local pages, real PNG headers and a bounded crop.
import { describe, expect, it } from 'vitest';
import { makePng } from '@wr/testing';
import { isLocalUrl, parseCrop, pngSize } from '../../scripts/a7-frame-capture.ts';

describe('A7 frame capture helpers', () => {
  it('only local pages may be captured', () => {
    for (const u of ['http://localhost:5173/x', 'http://127.0.0.1:8080/', 'https://[::1]/a', 'file:///E:/demo/index.html']) expect(isLocalUrl(u), u).toBe(true);
    for (const u of ['https://example.org/', 'http://localhost.evil.com/', 'http://user:pw@localhost/', 'ftp://localhost/', 'not a url']) expect(isLocalUrl(u), u).toBe(false);
  });
  it('reads the size of a real PNG and refuses anything else', () => {
    expect(pngSize(makePng(64, 36))).toEqual({ width: 64, height: 36 });
    expect(() => pngSize(Buffer.from('ffd8ffe000104a464946', 'hex'))).toThrow('not a PNG');
  });
  it('a crop is W:H:X:Y in pixels within bounds; anything else (including shell text) is refused', () => {
    expect(parseCrop('1080:1080:0:420')).toEqual({ w: 1080, h: 1080, x: 0, y: 420 });
    for (const s of ['1080:1080:0', '8:8:0:0', '10:10:0:0', '9000:100:0:0', '1080:1080:0:420;rm', '-1:10:0:0', 'iw:ih:0:0', '']) expect(parseCrop(s), s).toBeNull();
  });
});
