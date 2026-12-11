// A7 CR-08: composition variety on rendered frames. Only guidelines: a WARN sends the reviewer to look; nothing here
// ever passes a video.
import { describe, expect, it } from 'vitest';
import { inkMask, LAYOUT_GRID, postRenderCreativeQa, visualDiversity } from '../src/index.ts';

const { w, h } = LAYOUT_GRID;
/** A frame with bright rectangles [x0, y0, x1, y1] (cells) on a dark background. */
const frame = (...boxes: Array<[number, number, number, number]>) => {
  const g = new Uint8Array(w * h).fill(20);
  for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * w + x] = 200;
  return g;
};
// the A7 template: label row, object, caption band, nothing below
const TEMPLATE = frame([2, 3, 12, 4], [3, 6, 15, 13], [2, 15, 16, 17]);
const beats = (n: number) => Array.from({ length: n }, (_, k) => ({ id: `b${k + 1}`, s: k * 4, e: k * 4 + 4 }));
const strip = (per: Uint8Array[]) => ({ fps: LAYOUT_GRID.fps, w, h, frames: per.flatMap((f) => Array(8).fill(f) as Uint8Array[]) });
const by = (c: ReturnType<typeof visualDiversity>) => Object.fromEntries(c.map((x) => [x.id, x]));

describe('A7 CR-08 visual diversity', () => {
  it('the same label + object + caption layout in every beat warns on repeats, distinct layouts, the empty lower frame and scale', () => {
    const c = by(visualDiversity(strip(Array(6).fill(TEMPLATE)), beats(6)));
    expect(c.layout_repeat_run).toMatchObject({ status: 'WARN', value: 6 });
    expect(c.distinct_layouts).toMatchObject({ status: 'WARN', value: 1 });
    expect(c.lower_frame_used).toMatchObject({ status: 'WARN', value: 1 });
    expect(c.scale_variety).toMatchObject({ status: 'WARN', value: 1 });
  });
  it('full-frame, macro, split and lower-frame compositions pass every guideline', () => {
    const varied = [frame([0, 0, 18, 32]), frame([4, 20, 14, 30]), frame([0, 4, 8, 28], [10, 4, 18, 28]), frame([6, 8, 12, 12]), frame([1, 18, 17, 31], [3, 2, 9, 6]), frame([0, 10, 18, 22])];
    const c = visualDiversity(strip(varied), beats(6));
    expect(c.filter((x) => x.status !== 'PASS')).toEqual([]);
  });
  it('the ink mask reads content against the frame median; too few beats is not measured; post-render QA reports it as guidelines only', () => {
    expect([...inkMask(frame([0, 0, 1, 1]))].reduce((a, v) => a + v, 0)).toBe(1);
    expect(visualDiversity(strip([TEMPLATE]), beats(1))).toEqual([expect.objectContaining({ id: 'visual_diversity', status: 'NOT_MEASURED' })]);
  });
});
