// A collection printed whole (PUB-3): setSequence's order and true page numbers, and the collection plates laid out on
// the wrapper's paper, never overflowing the plate. Synthetic set and stories.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc';
import { setSequence } from '../../../shared/comic/book';
import { WRAPPERS } from '../../../shared/comic/release/collection';
import { setPlateLayout } from './plates';

const setDoc = (extra: Record<string, unknown> = {}): ComicDoc => ({
  ...createEmptyDoc('mag', 'Room 4 Monthly', 1),
  brief: { title: 'Room 4 Monthly', notes: [] },
  set: { v: 1, kind: 'collection', members: [], masthead: 'Room 4', issueLine: 'No. 1 · Winter 2026', ...extra }
});
const cards = [
  { slug: 'b', n: 2, title: 'Night Bus', pageCount: 3 },
  { slug: 'a', n: 1, title: 'Dragon Days', pageCount: 5 }
];

describe('setSequence', () => {
  it('a magazine: cover, contents, note, each story’s opener and pages, Next issue, colophon, with page numbers', () => {
    const slots = setSequence(setDoc({ wrapper: 'magazine', note: 'Welcome.' }), cards);
    expect(slots.map((s) => `${s.kind}@${s.page}${s.pages > 1 ? `+${s.pages}` : ''}`)).toEqual([
      'cover@1',
      'contents@2',
      'note@3',
      'opener@4',
      'story@5+5',
      'opener@10',
      'story@11+3',
      'next_issue@14',
      'colophon@15'
    ]);
    expect(slots[3].story).toMatchObject({ slug: 'a', n: 1, count: 2, title: 'Dragon Days' });
  });

  it('a treasury opens on “This book belongs to”; no note, no Next issue; a public snapshot reads its front', () => {
    expect(setSequence(setDoc({ wrapper: 'treasury' }), cards).map((s) => s.kind)).toEqual(['cover', 'masthead', 'contents', 'opener', 'story', 'opener', 'story', 'colophon']);
    const pub = { ...createEmptyDoc('p', 'Zine', 1), series: { kind: 'collection', count: 0, members: [], front: { wrapper: 'zine', note: 'Hi' } } } as unknown as ComicDoc;
    expect(setSequence(pub, []).map((s) => s.kind)).toEqual(['cover', 'note', 'colophon']);
  });
});

describe('the collection plates', () => {
  const doc = setDoc({ wrapper: 'magazine', note: 'Welcome to our very first issue. '.repeat(30) });
  const slots = setSequence(doc, cards);
  it('print on the wrapper’s paper; contents carry the openers’ pages; nothing leaves the plate', () => {
    for (const slot of slots.filter((s) => s.kind !== 'cover' && s.kind !== 'story')) {
      const plate = setPlateLayout(doc, slot, slots);
      expect(plate.colors.paper).toBe(WRAPPERS.magazine.paper);
      for (const t of plate.texts) {
        expect(t.box.x).toBeGreaterThanOrEqual(0);
        expect(t.box.y + t.box.h).toBeLessThanOrEqual(plate.height + 0.5);
        expect(t.lines.length * t.lineGap).toBeLessThanOrEqual(t.box.h + 1);
      }
    }
    const contents = setPlateLayout(doc, slots[1], slots);
    expect(contents.texts.map((t) => t.lines.join(' '))).toEqual(['Contents', '1. Dragon Days · 4', '2. Night Bus · 10']);
    expect(setPlateLayout(doc, slots[3], slots).alt).toBe('Story 1 of 2: Dragon Days');
    expect(setPlateLayout(doc, slots[2], slots).texts.find((t) => t.id === 'note')!.lines.length).toBeGreaterThan(3); // the whole note, wrapped
    expect(setPlateLayout(doc, slots[slots.length - 1], slots).alt).toBe('Room 4, No. 1 · Winter 2026. 2 stories · 15 pages');
    expect(() => setPlateLayout(doc, slots[0], slots)).toThrow(/Not a collection plate/);
  });
});
