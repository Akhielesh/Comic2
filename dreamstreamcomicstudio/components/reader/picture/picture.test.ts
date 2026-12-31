// @vitest-environment node
// The sums behind a picture that is moved about, and the few things a photo says of itself.
import { describe, expect, it } from 'vitest';
import { movesIn } from './pictureFile';
import { fitAcross, fitWhole, holdIn, isStrip, resize, scaleLimits, turned } from './pictureSums';
import { photoFacts } from './photoFacts';

const stage = { width: 800, height: 600 };

describe('a picture on its stage', () => {
  it('is shown whole, and a small one not blown up', () => {
    expect(fitWhole(stage, { width: 4000, height: 2000 })).toBe(0.2);
    expect(fitWhole(stage, { width: 40, height: 40 })).toBe(2);
    expect(fitWhole(stage, { width: 40, height: 40 }, true)).toBe(15);
    expect(fitWhole({ width: 0, height: 0 }, { width: 40, height: 40 })).toBe(1);
    expect(fitAcross(stage, { width: 1600, height: 9000 })).toBe(0.5);
  });

  it('is never pulled away from the edge, and stands in the middle when it is smaller', () => {
    expect(holdIn({ scale: 1, x: 900, y: 900 }, stage, { width: 1000, height: 500 })).toEqual({ scale: 1, x: 100, y: 0 });
  });

  it('keeps what is under the finger under the finger', () => {
    const spot = resize({ scale: 1, x: 10, y: 20 }, 2, { x: 50, y: 60 });
    // The point of the picture that was at 50, 60 is there still.
    expect([(50 - spot.x) / spot.scale, (60 - spot.y) / spot.scale]).toEqual([40, 40]);
  });

  it('can be made no smaller than whole and is read down when it is a strip', () => {
    const [low, high] = scaleLimits(stage, { width: 4000, height: 2000 });
    expect([low, high]).toEqual([0.2, 8]);
    expect(isStrip(stage, { width: 400, height: 4000 })).toBe(true);
    expect(isStrip(stage, { width: 400, height: 500 })).toBe(false);
    expect(turned({ width: 3, height: 5 }, 1)).toEqual({ width: 5, height: 3 });
  });
});

/** A photo with a camera's list, and a place in it that must stay unsaid. */
const photo = (): Uint8Array => {
  const list = new DataView(new ArrayBuffer(400));
  const put = (at: number, words: string) => [...words].forEach((c, i) => list.setUint8(at + i, c.charCodeAt(0)));
  put(0, 'II');
  list.setUint16(2, 42, true);
  list.setUint32(4, 8, true);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    list.setUint16(at, tag, true);
    list.setUint16(at + 2, type, true);
    list.setUint32(at + 4, count, true);
    list.setUint32(at + 8, value, true);
  };
  list.setUint16(8, 4, true);
  entry(10, 0x010f, 2, 6, 200);
  entry(22, 0x0110, 2, 9, 210);
  entry(34, 0x8769, 4, 1, 100);
  entry(46, 0x8825, 4, 1, 300);
  put(200, 'Acorn\0');
  put(210, 'Pocket 3\0');
  list.setUint16(100, 4, true);
  entry(102, 0x9003, 2, 20, 230);
  entry(114, 0x829a, 5, 1, 260);
  entry(126, 0x829d, 5, 1, 270);
  entry(138, 0x8827, 3, 1, 200);
  put(230, '2031:04:02 18:20:11\0');
  list.setUint32(260, 1, true);
  list.setUint32(264, 250, true);
  list.setUint32(270, 28, true);
  list.setUint32(274, 10, true);
  const exif = new Uint8Array(list.buffer);
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, (exif.length + 8) >> 8, (exif.length + 8) & 255, 0x45, 0x78, 0x69, 0x66, 0, 0, ...exif, 0xff, 0xda]);
};

describe('what a photo says of itself', () => {
  it('reads when, with what and how', () => {
    expect(photoFacts(photo())).toEqual({ taken: '2031-04-02 18:20', camera: 'Acorn Pocket 3', how: '1/250 s, f/2.8, ISO 200' });
  });

  it('says nothing about a picture that says nothing, whole or broken', () => {
    expect(photoFacts(new Uint8Array(0))).toEqual({});
    expect(photoFacts(Uint8Array.from([0xff, 0xd8, 0xff, 0xda]))).toEqual({});
    for (let cut = 1; cut < 420; cut += 7) expect(() => photoFacts(photo().subarray(0, cut))).not.toThrow();
  });

  it('knows a picture that moves', () => {
    const frame = [0x21, 0xf9, 4, 0, 10, 0, 0, 0];
    const gif = (n: number) => Uint8Array.from([...'GIF89a'].map((c) => c.charCodeAt(0)).concat(Array(7).fill(0), ...Array(n).fill(frame), [0x3b, 0, 0, 0, 0, 0, 0, 0, 0]));
    expect(movesIn(gif(2))).toBe(true);
    expect(movesIn(gif(1))).toBe(false);
  });
});
