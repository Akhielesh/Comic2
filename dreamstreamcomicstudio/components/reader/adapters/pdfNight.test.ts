import { describe, expect, it } from 'vitest';
import { picturesIn } from './pdfNight';

/** Three corners of a picture: where it starts, along its foot, up its side. */
const at = (x: number, y: number, w: number, h: number): number[] => [x, y, x, y + h, x + w, y];

describe('the pictures of a page, for a night page', () => {
  it('are where they were drawn, and turn with the page', () => {
    const [plain] = picturesIn(at(0.1, 0.2, 0.3, 0.4));
    expect(plain).toEqual({ x: 0.1, y: 0.2, width: expect.closeTo(0.3, 6), height: expect.closeTo(0.4, 6) });
    const [turned] = picturesIn(at(0.1, 0.2, 0.3, 0.4), 1);
    expect(turned).toEqual({ x: expect.closeTo(0.4, 6), y: expect.closeTo(0.1, 6), width: expect.closeTo(0.4, 6), height: expect.closeTo(0.3, 6) });
  });
  it('are put together again when the file cut them into strips', () => {
    const strips = [0, 1, 2, 3].flatMap((i) => at(0.1, 0.2 + i * 0.1, 0.5, 0.1));
    expect(picturesIn(strips)).toEqual([{ x: 0.1, y: 0.2, width: 0.5, height: expect.closeTo(0.4, 6) }]);
  });
  it('keep their corners when they stand at a slant, and are nothing when they are a speck or no number', () => {
    expect(picturesIn([0.3, 0.3, 0.4, 0.5, 0.5, 0.2])[0].corners).toHaveLength(4);
    expect(picturesIn(at(0.1, 0.1, 0.01, 0.01))).toEqual([]);
    expect(picturesIn([NaN, 0, 0, 1, 1, 0])).toEqual([]);
    expect(picturesIn(null)).toEqual([]);
  });
});
