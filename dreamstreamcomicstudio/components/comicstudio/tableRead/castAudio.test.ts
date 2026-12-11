// Readers hear the cast (TR-1 item 7): a published comic's recordings as Read to me's clip source in shared and public
// readers. Finding a line's recording fetches nothing; asking for it fetches it once into a blob (pending until it
// arrives); one that cannot be fetched is no recording (the device reads that line); the edition read picks its own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../../../shared/comic/doc';
import { normalizePublishedCastAudio } from '../../../shared/comic/tableReadState';
import { resetSpeechForTests } from '../../../services/speech';
import type { NarrationLine } from '../immersive/narration';
import { publishedClipSource, publishedEdition } from './castAudio';

const KEY = 'AbCdEfGhIjKlMnOpQrStUv';
const clip = (n: string) => ({ path: `pub/${KEY}/audio-${n.padStart(12, '0')}.wav`, ms: 900 });
const snapshot = (): ComicDoc => {
  const doc = createEmptyDoc('pub-1', 'Pond Days');
  doc.format = { ...doc.format, language: 'en' };
  doc.castAudio = { editions: { en: { l1: clip('1'), title: clip('2') }, te: { l1: clip('3') } } };
  return doc;
};
const line = (lineId: string): NarrationLine => ({ id: `1:${lineId}`, itemIndex: 1, lineId, kind: 'speech', text: 'Wait for me!' });
const title: NarrationLine = { id: '0:title', itemIndex: 0, kind: 'title', text: 'Pond Days' };

let fetched: string[] = [];
let fail = false;
beforeEach(() => {
  fetched = [];
  fail = false;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (fetched.push(url), fail ? new Response('', { status: 404 }) : new Response(new Blob(['RIFF']), { status: 200 }))));
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:clip/${(n += 1)}`) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  resetSpeechForTests();
});
afterEach(() => vi.unstubAllGlobals());

const urlFor = (a?: unknown) => (typeof a === 'string' ? `https://cdn.test/${a}` : undefined);

describe('publishedClipSource', () => {
  it('finds a line’s recording without fetching; asking for it fetches it once (pending), then plays the blob', async () => {
    const ready = vi.fn();
    const state = { asked: new Set<string>(), failed: new Set<string>() };
    const src = publishedClipSource(snapshot(), 'en', urlFor, state, ready)!;
    expect(src.has(line('l1'))).toBe(true);
    expect(src.has(title)).toBe(true);
    expect(src.has(line('l2'))).toBe(false);
    expect(fetched).toEqual([]);
    expect(src.clipFor(line('l1'))).toEqual({ key: clip('1').path, pending: true });
    expect(src.clipFor(line('l1'))).toEqual({ key: clip('1').path, pending: true });
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    expect(fetched).toEqual([`https://cdn.test/${clip('1').path}`]);
    expect(src.clipFor(line('l1'))).toEqual({ key: clip('1').path, url: 'blob:clip/1' });
  });

  it('a recording that cannot be fetched is no recording: the device reads that line', async () => {
    fail = true;
    const ready = vi.fn();
    const state = { asked: new Set<string>(), failed: new Set<string>() };
    const src = publishedClipSource(snapshot(), 'en', urlFor, state, ready)!;
    expect(src.clipFor(line('l1'))?.pending).toBe(true);
    await vi.waitFor(() => expect(ready).toHaveBeenCalled());
    expect(src.clipFor(line('l1'))).toBeUndefined();
    expect(src.has(line('l1'))).toBe(false);
  });

  it('the edition read picks its own recordings (the comic’s own language however it is written); none: no source', () => {
    expect(publishedEdition(snapshot(), 'te')?.l1).toEqual(clip('3'));
    expect(publishedEdition(snapshot(), 'en-US')?.l1).toEqual(clip('1'));
    expect(publishedEdition(snapshot(), 'hi')).toBeUndefined();
    expect(publishedClipSource(snapshot(), 'hi', urlFor, { asked: new Set(), failed: new Set() }, () => undefined)).toBeUndefined();
    expect(publishedClipSource(createEmptyDoc('x', 'No cast'), 'en', urlFor, { asked: new Set(), failed: new Set() }, () => undefined)).toBeUndefined();
  });
});

describe('ComicDoc.castAudio (a publication snapshot’s copies only)', () => {
  it('keeps only pub/ recordings with a length; anything else (the owner’s private audio, a stray path) is dropped', () => {
    expect(normalizePublishedCastAudio({ editions: { en: { l1: clip('1') } } })).toEqual({ editions: { en: { l1: clip('1') } } });
    expect(normalizePublishedCastAudio({ editions: { en: { l1: { path: 'u/u1/p/p1/audio/a.wav', ms: 900 } } } })).toBeUndefined();
    expect(normalizePublishedCastAudio({ editions: { en: { l1: { path: `pub/${KEY}/page-0123456789ab.webp`, ms: 900 } } } })).toBeUndefined();
    expect(normalizePublishedCastAudio({ editions: { en: { l1: { path: clip('1').path, ms: 0 } } } })).toBeUndefined();
    // Older docs and snapshots: absent stays absent.
    expect(normalizeDoc({ ...createEmptyDoc('x', 'Old'), castAudio: undefined }).castAudio).toBeUndefined();
    expect(normalizeDoc({ ...snapshot() }).castAudio?.editions.te.l1).toEqual(clip('3'));
  });
});
