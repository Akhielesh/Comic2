// The links and pictures a page already has (live/pictureLinks.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropFile, fileOf, forgetLinks, loadedPicture, noteLoaded, recallLinks, rememberLinks } from './pictureLinks';

const T = 1_800_000_000_000;
const image = (width: number) => ({ naturalWidth: width }) as HTMLImageElement;

beforeEach(() => {
  forgetLinks('me', 'comic');
  dropFile('https://cdn.test/a.webp');
});
afterEach(() => vi.restoreAllMocks());

describe('the link book', () => {
  it('gives back only the links that still work for a moment, to the account they were signed for', () => {
    rememberLinks('me', 'comic', { live: { url: 'https://cdn.test/live?t=1', expiresAt: T + 60_000 }, going: { url: 'https://cdn.test/going?t=1', expiresAt: T + 5_000 } });
    expect(Object.keys(recallLinks('me', 'comic', T))).toEqual(['live']);
    expect(recallLinks('someone-else', 'comic', T)).toEqual({});
    expect(recallLinks('', 'comic', T)).toEqual({});
    forgetLinks('me', 'comic');
    expect(recallLinks('me', 'comic', T)).toEqual({});
  });

  it('keeps the last eight comics', () => {
    for (let i = 0; i < 9; i += 1) rememberLinks('me', `c${i}`, { p: { url: 'https://cdn.test/p?t=1', expiresAt: T + 60_000 } });
    expect(recallLinks('me', 'c0', T)).toEqual({});
    expect(Object.keys(recallLinks('me', 'c8', T))).toEqual(['p']);
    for (let i = 0; i < 9; i += 1) forgetLinks('me', `c${i}`);
  });
});

describe('pictures that have loaded', () => {
  it('are found again by their file, whatever its signature', () => {
    noteLoaded('a.png', image(480), 'https://cdn.test/a.webp?token=1');
    expect(loadedPicture('a.png', 'https://cdn.test/a.webp?token=2')?.url).toBe('https://cdn.test/a.webp?token=1');
    // Without a link: the last one shown for that picture.
    expect(loadedPicture('a.png')?.width).toBe(480);
    // Another place for the same name (art that moved to the private store) is another file.
    expect(loadedPicture('a.png', 'https://private.test/a.webp?token=2')).toBeUndefined();
  });

  it('a full-size original or a picture held in the page itself is not kept', () => {
    noteLoaded('big.png', image(2400), 'https://cdn.test/big.png?token=1');
    expect(loadedPicture('big.png')).toBeUndefined();
    noteLoaded('blob.png', image(300), 'blob:https://app.test/1');
    expect(loadedPicture('blob.png')).toBeUndefined();
    expect(fileOf('blob:https://app.test/1')).toBe('blob:https://app.test/1');
  });
});
