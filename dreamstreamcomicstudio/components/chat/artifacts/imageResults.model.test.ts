import { describe, expect, it } from 'vitest';
import type { ImageResultsArtifact } from '../../../apiTypes';
import { boardCopy, imagesToArtifacts, imageSnapshot, inlinePictureSize, justifiedRows, layoutRatio, PIN_INLINE_MAX_CHARS, readPictures, ROW_GAP, safePictureSrc, singleBox, singleRow } from './imageResults.model';

const b64 = (bytes: number[]) => `base64,${btoa(String.fromCharCode(...bytes, ...new Array(64).fill(0)))}`;

describe('justifiedRows', () => {
  const mixes: number[][] = [
    [1.5, 1.33, 0.67, 1, 1.78, 1.5, 0.75, 1.33, 1, 1.5, 1.25, 0.8],
    new Array(12).fill(4 / 3),
    [0.5, 0.5, 3, 3, 0.5],
    [1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5]
  ];
  it('fills the container exactly, in order, with no picture lost', () => {
    for (const ratios of mixes) {
      for (const width of [318, 340, 366, 612, 733, 1001]) {
        const rows = justifiedRows(ratios, width, width < 480 ? 120 : 168);
        expect(rows.flatMap((r) => r.cells.map((c) => c.index))).toEqual(ratios.map((_, i) => i));
        for (const row of rows) {
          const sum = row.cells.reduce((n, c) => n + c.width, 0) + ROW_GAP * (row.cells.length - 1);
          expect(sum).toBe(width);
          for (const c of row.cells) expect(Number.isInteger(c.width)).toBe(true);
        }
      }
    }
  });

  it('keeps rows near the height asked for, and does not leave one picture stretched at the end', () => {
    for (const ratios of mixes) {
      for (const row of justifiedRows(ratios, 700, 168)) {
        expect(row.height).toBeGreaterThan(168 / 2);
        expect(row.height).toBeLessThanOrEqual(Math.round(168 * 1.6));
      }
    }
  });

  it('stops short of the edge rather than blow two small pictures up', () => {
    const [row] = justifiedRows([1, 1], 1200, 168);
    expect(row.height).toBe(Math.round(168 * 1.6));
    expect(row.cells.reduce((n, c) => n + c.width, 0)).toBeLessThan(1200);
  });

  it('has nothing to say about no pictures or no room', () => {
    expect(justifiedRows([], 600, 168)).toEqual([]);
    expect(justifiedRows([1], 0, 168)).toEqual([]);
    expect(singleRow([], 600, 96)).toBeNull();
  });

  it('gives the glance card one full row', () => {
    const row = singleRow(new Array(12).fill(4 / 3), 600, 96)!;
    expect(row.cells.length).toBeGreaterThan(3);
    expect(row.cells.length).toBeLessThan(12);
    expect(row.cells.reduce((n, c) => n + c.width, 0) + ROW_GAP * (row.cells.length - 1)).toBe(600);
  });
});

describe('sizes', () => {
  it('lays a picture of unknown size out at 4:3, trims a found panorama, never a made picture', () => {
    expect(layoutRatio({})).toBeCloseTo(4 / 3);
    const panorama = { size: { width: 5000, height: 1000 } };
    expect(layoutRatio(panorama)).toBe(3);
    expect(layoutRatio(panorama, true)).toBe(5);
  });

  it('gives one picture the full width up to 420 px, and never blows a small one up', () => {
    expect(singleBox({ size: { width: 1600, height: 900 } }, 640, 420)).toEqual({ width: 640, height: 360 });
    expect(singleBox({ size: { width: 1024, height: 1024 } }, 640, 420, true)).toEqual({ width: 420, height: 420 });
    expect(singleBox({ size: { width: 200, height: 100 } }, 640, 420)).toEqual({ width: 200, height: 100 });
    expect(singleBox({}, 640, 420)).toEqual({ width: 360, height: 270 });
  });

  it('reads the size out of an inline PNG, JPEG, GIF and WebP', () => {
    const png = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 0, 0, 0, 3, 0];
    expect(inlinePictureSize(`data:image/png;${b64(png)}`)).toEqual({ width: 1024, height: 768 });
    const jpeg = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 3, 0, 4, 0, 3];
    expect(inlinePictureSize(`data:image/jpeg;${b64(jpeg)}`)).toEqual({ width: 1024, height: 768 });
    const gif = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 1, 0xf0, 0];
    expect(inlinePictureSize(`data:image/gif;${b64(gif)}`)).toEqual({ width: 320, height: 240 });
    const riff = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
    const vp8x = [...riff, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0, 0, 0, 0, 0xff, 3, 0, 0xff, 2, 0];
    expect(inlinePictureSize(`data:image/webp;${b64(vp8x)}`)).toEqual({ width: 1024, height: 768 });
    const vp8 = [...riff, 0x56, 0x50, 0x38, 0x20, 0, 0, 0, 0, 0, 0, 0, 0x9d, 1, 0x2a, 0, 4, 0, 3];
    expect(inlinePictureSize(`data:image/webp;${b64(vp8)}`)).toEqual({ width: 1024, height: 768 });
    const bits = (1023 | (767 << 14)) >>> 0;
    const vp8l = [...riff, 0x56, 0x50, 0x38, 0x4c, 0, 0, 0, 0, 0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255];
    expect(inlinePictureSize(`data:image/webp;${b64(vp8l)}`)).toEqual({ width: 1024, height: 768 });
    expect(inlinePictureSize('data:image/png;base64,%%%')).toBeUndefined();
    expect(inlinePictureSize('https://example.com/a.png')).toBeUndefined();
  });
});

describe('readPictures', () => {
  it('lets only picture addresses through, and asks for plain http over https', () => {
    expect(safePictureSrc('javascript:alert(1)')).toBeUndefined();
    expect(safePictureSrc('data:text/html,x')).toBeUndefined();
    expect(safePictureSrc('http://a.example/x.jpg')).toBe('https://a.example/x.jpg');
    expect(safePictureSrc('//a.example/x.jpg')).toBe('https://a.example/x.jpg');
    expect(safePictureSrc('/assets/x.webp')).toBe('/assets/x.webp');
  });

  it('survives malformed data and lists a picture once', () => {
    expect(readPictures(undefined)).toEqual([]);
    expect(readPictures({ images: 'x' } as unknown as ImageResultsArtifact)).toEqual([]);
    const out = readPictures({ images: [null, { url: 5 }, { url: 'https://a.example/1.jpg' }, { url: 'https://a.example/1.jpg' }] } as unknown as ImageResultsArtifact);
    expect(out).toHaveLength(1);
    expect(out[0].size).toBeUndefined();
  });

  it('turns the page link an older turn kept in `source` into a host and a link', () => {
    const [p] = readPictures({ images: [{ url: 'https://cdn.example/1.jpg', source: 'https://www.nature.example/fox?x=1' }] });
    expect(p).toMatchObject({ source: 'nature.example', pageUrl: 'https://www.nature.example/fox?x=1' });
  });
});

describe('imagesToArtifacts', () => {
  const found = { url: 'https://cdn.example/1.jpg', title: 'Fox', source: 'https://www.nature.example/fox' };
  const made = { url: 'data:image/png;base64,AAAA', title: 'A fox', source: 'x' };

  it('draws an older turn as a card, made pictures apart from found ones', () => {
    expect(imagesToArtifacts([found, made])).toEqual([
      { type: 'image_results', data: { generated: true, images: [made] } },
      { type: 'image_results', data: { images: [found] } }
    ]);
  });

  it('never draws a picture the turn’s own card already shows', () => {
    const card = { type: 'image_results', data: { query: 'fox', images: [{ url: found.url }] } };
    expect(imagesToArtifacts([found], [card])).toEqual([]);
    expect(imagesToArtifacts([found, made], [card])).toHaveLength(1);
  });

  it('is empty for a turn without pictures', () => {
    expect(imagesToArtifacts(undefined)).toEqual([]);
    expect(imagesToArtifacts([], [])).toEqual([]);
  });
});

describe('the copy a board keeps', () => {
  const big = `data:image/png;base64,${'A'.repeat(PIN_INLINE_MAX_CHARS)}`;

  it('leaves links and small pictures alone and stores a large one smaller', () => {
    const small = 'data:image/png;base64,AAAA';
    const kept = boardCopy({ query: 'fox', images: [{ url: 'https://a.example/1.jpg' }, { url: small }, { url: big, width: 2000, height: 1000 }] }, () => 'data:image/webp;base64,BBBB');
    expect(kept.title).toBe('Pictures of fox');
    expect(kept.images.map((i) => i.url)).toEqual(['https://a.example/1.jpg', small, 'data:image/webp;base64,BBBB']);
    expect(kept.images[2].width).toBeUndefined();
  });

  it('leaves a picture out rather than fill the store when no smaller copy can be made', () => {
    expect(boardCopy({ images: [{ url: big, title: 'A fox at dawn' }] }, () => null)).toMatchObject({ title: 'A fox at dawn', images: [] });
  });

  it('does the work only when the snapshot is read, and once', () => {
    let reads = 0;
    const data = { get images() { reads += 1; return []; } } as unknown as ImageResultsArtifact;
    const snap = imageSnapshot(data);
    expect(reads).toBe(0);
    const first = snap.data;
    const after = reads;
    expect(snap.data).toBe(first);
    expect(reads).toBe(after);
    expect(JSON.parse(JSON.stringify(snap)).type).toBe('image_results');
  });
});
