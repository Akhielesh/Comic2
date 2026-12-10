// @vitest-environment node
// LAY-4 (page-compositions.md § Page designs): the published copy carries the page design readers draw around each
// page, allow-listed to catalog ids and known words, with the frame look resolved (a public copy has no style read).
// A comic without a design publishes and fingerprints exactly as before.

import { describe, expect, it } from 'vitest';
import type { ComicDoc, StyleTrait } from '../../../../shared/comic/doc.js';
import { p2ShapedDoc } from '../../../../shared/comic/lettering/__fixtures__/letterFit.js';
import { buildSnapshot, contentFingerprint, planSnapshot } from './snapshot.js';

const publish = (doc: ComicDoc): ComicDoc => {
  const plan = { ...planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds: doc.pages.map((p) => p.id), includeCover: false, languages: ['en'] }), publicationId: 'pub-1', publishedAt: 5, rev: 1 };
  return buildSnapshot(doc, plan);
};

const roughBorders: StyleTrait = { id: 't_b', axis: 'borders', value: 'loose hand-drawn borders', alts: [], conf: 0.9 };

describe('the published page design', () => {
  it('a comic without a design publishes no design and keeps its fingerprint', () => {
    const { doc } = p2ShapedDoc();
    const snap = publish(doc);
    expect('pageDesign' in snap).toBe(false);
    const classic = { ...doc, pageDesign: { id: 'classic' as const } };
    expect('pageDesign' in publish(classic)).toBe(false);
    expect(contentFingerprint(classic, ['en'])).toBe(contentFingerprint(doc, ['en']));
  });

  it('carries only the id and known words, with the frame look the drawings chose written down', () => {
    const { doc } = p2ShapedDoc();
    doc.pageDesign = { id: 'story_under', paper: 'kraft' };
    doc.style = { ...doc.style, lead: 'samples', profile: { traits: [roughBorders] } as never };
    const snap = publish(doc);
    expect(snap.pageDesign).toEqual({ id: 'story_under', paper: 'kraft', frames: 'rough' });
    // Nothing of the style read rides along with it.
    expect(JSON.stringify(snap.pageDesign)).not.toContain('hand-drawn');
  });

  it('a design is a change since publishing, and taking it off puts the old fingerprint back', () => {
    const { doc } = p2ShapedDoc();
    const before = contentFingerprint(doc, ['en']);
    const designed = { ...doc, pageDesign: { id: 'picturebook' as const } };
    expect(contentFingerprint(designed, ['en'])).not.toBe(before);
    const { pageDesign: _drop, ...without } = designed;
    expect(contentFingerprint(without as ComicDoc, ['en'])).toBe(before);
  });

  it('a handmade book publishes without a design even if one was stored', () => {
    const { doc } = p2ShapedDoc();
    const handmade = { ...doc, pageDesign: { id: 'studio' as const }, handmade: { v: 1 as const, status: 'collecting' as const, photos: [], order: [], share: { hideByline: true } } };
    expect(publish(handmade).pageDesign).toBeUndefined();
  });
});
