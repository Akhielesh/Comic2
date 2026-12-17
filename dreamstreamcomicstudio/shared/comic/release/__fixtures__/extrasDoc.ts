// A synthetic comic with an Extras section (PUB-4): two earlier covers, two drawn character sheets, notes under pages 2
// and 5, and the Extras on. No real person, no real art.

import type { ComicDoc } from '../../doc.js';
import { releaseDoc } from './releaseDoc.js';

export const coverAsset = (n: number) => ({ path: `u/user-1/p/p_release/img/cover-${n}.webp`, source: 'generated' as const, at: n, w: 1600, h: 2400 });
export const sheetPath = (i: number) => `u/user-1/p/p_release/img/sheet-${i}.webp`;

export const extrasDoc = (opts: { notes?: boolean } = {}): ComicDoc => {
  const doc = releaseDoc(6);
  doc.cover = { ...doc.cover, render: { status: 'ready', asset: coverAsset(3), history: [coverAsset(1), coverAsset(2)] } };
  doc.cast = doc.cast.map((c, i) => ({ ...c, sheet: { status: 'ready', history: [], asset: { path: sheetPath(i), source: 'generated', at: 1, w: 2400, h: 1600 } } }));
  doc.pages = doc.pages.map((p) =>
    p.n === 2 ? { ...p, readerNote: 'I redrew the market roofs three times before the lanterns felt stolen.' } : p.n === 5 ? { ...p, readerNote: 'The moon was a late idea: the thief was a crow in the first draft.' } : p
  );
  doc.release = { v: 1, extras: { on: true, altCovers: [coverAsset(1).path, coverAsset(2).path], ...(opts.notes === false ? {} : { notes: true }), sketches: [sheetPath(0), sheetPath(1)] } };
  return doc;
};
