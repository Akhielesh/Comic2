// @vitest-environment node
// PUB-4: the Extras in a published copy. Only studio art that passed the gate is copied (cover-<sha12>, x-<sha12>), a
// blocked sketch is left out, notes ride along only while they are on, and the snapshot's keys stay allow-listed.
import { describe, expect, it } from 'vitest';
import type { ComicDoc } from '../../../../shared/comic/doc.js';
import { extrasDoc, coverAsset, sheetPath } from '../../../../shared/comic/release/__fixtures__/extrasDoc.js';
import { releaseDoc } from '../../../../shared/comic/release/__fixtures__/releaseDoc.js';
import { buildSnapshot, contentFingerprint, leftOutExtrasOf, planSnapshot, snapshotPaths } from './snapshot.js';
import { sanitizeReleaseExtras, sanitizeReleasePrint } from '../sanitize/release.js';

const KEY = 'K'.repeat(22);
const publish = (doc: ComicDoc, cleared?: Set<string>) => {
  const base = planSnapshot(doc, { assetKey: KEY, pageIds: doc.pages.map((p) => p.id), includeCover: true, languages: ['en'], rating: 'PG', ...(cleared ? { extrasCleared: cleared } : {}) });
  const plan = { ...base, publicationId: 'pub-1', publishedAt: 5, rev: 1 };
  return { plan, snap: buildSnapshot(doc, plan) };
};
const all = () => new Set([coverAsset(1).path, coverAsset(2).path, sheetPath(0), sheetPath(1)]);

describe('the published Extras', () => {
  it('copies the cleared pictures under the publication prefix, never a live path', () => {
    const { plan, snap } = publish(extrasDoc(), all());
    expect(plan.extras?.covers.map((c) => c.dst)).toEqual([expect.stringMatching(new RegExp(`^pub/${KEY}/cover-[0-9a-f]{12}`)), expect.stringMatching(new RegExp(`^pub/${KEY}/cover-`))]);
    expect(plan.extras?.sketches.every((c) => c.dst.startsWith(`pub/${KEY}/x-`))).toBe(true);
    expect(Object.keys(snap.extras ?? {}).sort()).toEqual(['covers', 'notes', 'sketches', 'v']);
    expect(snap.extras?.sketches?.map((s) => s.label)).toEqual(['Mira', 'Toma']);
    expect(Object.keys(snap.extras!.covers![0]).sort()).toEqual(['at', 'h', 'path', 'source', 'w']);
    expect(JSON.stringify(snap.extras)).not.toContain('u/user-1');
    for (const p of snapshotPaths(snap)) expect(p.startsWith(`pub/${KEY}/`)).toBe(true);
    expect(snapshotPaths(snap)).toEqual(expect.arrayContaining([...plan.extras!.covers.map((c) => c.dst), ...plan.extras!.sketches.map((c) => c.dst)]));
  });
  it('leaves a picture the gate did not clear out (a blocked sketch), never the publish', () => {
    const cleared = all();
    cleared.delete(sheetPath(1));
    const { snap } = publish(extrasDoc(), cleared);
    expect(snap.extras?.sketches?.map((s) => s.label)).toEqual(['Mira']);
    const blocked = extrasDoc();
    blocked.cast[1].sheet.asset!.safety = { assessed: 'R', by: 'check', at: 1 } as never; // over this comic's rating
    expect(leftOutExtrasOf(blocked, 'PG')).toBe(1);
  });
  it('carries each page note only while the notes are on', () => {
    const on = publish(extrasDoc(), all()).snap;
    expect(on.pages.find((p) => p.n === 2)?.readerNote).toContain('market roofs');
    expect(on.extras?.notes).toBe(true);
    const off = publish(extrasDoc({ notes: false }), all()).snap;
    expect(off.pages.some((p) => 'readerNote' in p)).toBe(false);
    expect(off.extras?.notes).toBeUndefined();
    const extrasOff = extrasDoc();
    extrasOff.release!.extras!.on = false;
    const none = publish(extrasOff).snap;
    expect('extras' in none).toBe(false);
    expect(none.pages.some((p) => 'readerNote' in p)).toBe(false);
  });
  it('a comic without Extras publishes and fingerprints exactly as before', () => {
    const doc = releaseDoc(3);
    expect('extras' in publish(doc).snap).toBe(false);
    const withNote = { ...doc, pages: doc.pages.map((p) => ({ ...p, readerNote: 'a private note' })) };
    expect(contentFingerprint(withNote, ['en'])).toBe(contentFingerprint(doc, ['en']));
    expect(contentFingerprint(extrasDoc(), ['en'])).not.toBe(contentFingerprint(extrasDoc({ notes: false }), ['en']));
  });
});

describe('the Extras sanitizers', () => {
  it('keeps only this comic’s own earlier covers and drawn sheets (anything else is dropped, never stored)', () => {
    const doc = extrasDoc();
    const run = (extras: unknown) => sanitizeReleaseExtras.sanitize(doc, { op: 'release_extras', extras } as never, {} as never);
    expect(run({ on: true, altCovers: [coverAsset(1).path] })).toEqual({ op: 'release_extras', extras: { on: true, altCovers: [coverAsset(1).path] } });
    // The current cover is not an alternate one; a path from another comic is nobody's pick.
    expect(run({ on: true, altCovers: [coverAsset(3).path, coverAsset(2).path] })).toEqual({ op: 'release_extras', extras: { on: true, altCovers: [coverAsset(2).path] } });
    expect(run({ on: true, sketches: ['u/other/p/x/img/a.webp'] })).toEqual({ op: 'release_extras', extras: { on: true } });
    expect(() => run({ on: true, altCovers: Array.from({ length: 9 }, (_, i) => `u/user-1/p/p_release/img/c${i}.webp`) })).toThrow(/up to 8/);
    expect(() => run({ on: 'yes' })).toThrow(/on or off/);
    expect(() => sanitizeReleaseExtras.sanitize({ ...doc, handmade: {} as never }, { op: 'release_extras', extras: { on: true } }, {} as never)).toThrow(/handmade/i);
    expect(sanitizeReleasePrint.sanitize(doc, { op: 'release_print', print: { trim: 'a5', marks: true } }, {} as never)).toEqual({ op: 'release_print', print: { trim: 'a5', marks: true } });
    expect(() => sanitizeReleasePrint.sanitize(doc, { op: 'release_print', print: { trim: 'poster' } as never }, {} as never)).toThrow(/print size/);
  });
});
