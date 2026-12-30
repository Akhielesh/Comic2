// @vitest-environment node
// The owner's reading (server comic/publication/ownReading.ts, docs/ios/README.md) against the owner's own web reader: a
// reader given only that answer has the same cover, pages, order and Meet the cast, and `webOnly` says when it cannot.
// Invented comics only.
import { describe, expect, it } from 'vitest';
import { emptyRender, type Character, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory';
import { buildSource } from '../../../shared/comic/handmade/source';
import { buildOwnReading } from '../../../server/src/comic/publication/ownReading';
import { FIXTURE_PROJECT, FIXTURE_USER, fxAsset, legacyPublishedDoc } from '../../../server/src/comic/publication/__fixtures__/ship2Books';
import { theirPagesMap } from '../handmade/theirPages';
import { plateLayout } from '../timeline/plates';
import { readerItems } from './readerModel';

const read = (doc: ComicDoc) => buildOwnReading(doc, FIXTURE_PROJECT);
const itemsOf = (doc: ComicDoc) => readerItems(doc).map((i) => [i.key, i.kind, i.label, !!i.withheld]);
const page = (base: ComicDoc, n: number, render: Page['render']): Page => ({ ...base.pages[0], id: `pg_${n}`, n, render });

/** A cover, Meet the cast, a drawn page, one being redrawn, one never drawn, one failed with a picture, one withheld. */
const inTheMaking = (): ComicDoc => {
  const doc = legacyPublishedDoc();
  const sheet: Character['sheet'] = { status: 'stale', history: [], asset: { path: `u/${FIXTURE_USER}/p/${FIXTURE_PROJECT}/img/maya.webp`, source: 'generated', at: 1, w: 1536, h: 1024 } };
  return {
    ...doc,
    book: { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true, castPage: true },
    cast: doc.cast.map((c) => ({ ...c, sheet })),
    pages: [
      page(doc, 1, doc.pages[0].render),
      page(doc, 2, { status: 'rendering', history: [], asset: fxAsset('p2') }),
      page(doc, 3, emptyRender()),
      page(doc, 4, { status: 'failed', history: [], asset: fxAsset('p4') }),
      page(doc, 5, { status: 'none', history: [], withheld: 'safety' })
    ]
  };
};

describe('the owner’s reading and the owner’s web reader', () => {
  it('have the same cover, Meet the cast and pages, in the same order, under the same numbers', () => {
    const doc = inTheMaking();
    const { answer } = read(doc);
    expect(itemsOf(doc)).toEqual([
      ['cover', 'cover', 'Cover', false],
      ['cast', 'plate', 'Meet the cast', false],
      ['pg_1', 'page', 'Page 1', false],
      ['pg_2', 'page', 'Page 2', false],
      ['pg_4', 'page', 'Page 4', false],
      ['pg_5', 'page', 'Page 5', true]
    ]);
    expect(itemsOf(answer.doc)).toEqual(itemsOf(doc));
    expect(answer.comic.webOnly).toBe(false);
  });

  it('draw the same figures on Meet the cast, from the whole sheet', () => {
    const doc = inTheMaking();
    const { answer, livePathOf } = read(doc);
    const plate = plateLayout(answer.doc, 'cast');
    expect(plate.figures).toHaveLength(1);
    expect({ ...plate, figures: plate.figures!.map((f) => ({ ...f, path: livePathOf[f.path] })) }).toEqual(plateLayout(doc, 'cast'));
  });

  it('webOnly is true exactly where the web reader offers “Their page” of a handmade book', () => {
    const base = legacyPublishedDoc();
    const handmade = goldenBook();
    const segment = buildSource(handmade).scenes[0].segments[0];
    const lettered: Page = { ...base.pages[0], panels: [{ ...base.pages[0].panels[0], lines: [{ id: 'l1', kind: 'caption', text: 'They play.', src: { segmentId: segment.id, from: segment.from, to: segment.to } }] }] };
    const book: ComicDoc = { ...base, handmade, pages: [lettered, base.pages[1]] };
    const removed: ComicDoc = { ...book, handmade: { ...handmade, photos: handmade.photos.map((p) => ({ ...p, flat: undefined })) } };
    const cases = [book, removed, { ...book, pages: [base.pages[1]] }, base];
    expect(cases.map((d) => Object.keys(theirPagesMap(d)).length > 0)).toEqual([true, false, false, false]);
    expect(cases.map((d) => read(d).answer.comic.webOnly)).toEqual([true, false, false, false]);
    expect(itemsOf(read(book).answer.doc)).toEqual(itemsOf(book));
  });

  it('webOnly is true for a page the web reader composes from its frames’ own pictures without a drawing', () => {
    const doc = legacyPublishedDoc();
    const [first, second] = doc.pages;
    const composed: Page = { ...first, artMode: 'panels', render: emptyRender(), panels: first.panels.map((p, i) => ({ ...p, frame: { box: { x: 0, y: i / 3, w: 1, h: 1 / 3 }, src: { path: fxAsset(`take-${i}`).path } } })) };
    const book: ComicDoc = { ...doc, pages: [composed, second] };
    expect(itemsOf(book).map(([key]) => key)).toEqual(['cover', 'pg_1', 'pg_2']);
    const { answer } = read(book);
    expect(itemsOf(answer.doc).map(([key]) => key)).toEqual(['cover', 'pg_2']);
    expect(answer.comic.webOnly).toBe(true);
  });
});
