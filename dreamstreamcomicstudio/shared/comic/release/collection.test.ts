// Collections (PUB-3): the shared rules — the set shape and its caps, pointers for a comic in several sets, the person's
// edit op and its Undo, the mosaic geometry, cover lines and contents, the rating's reason and the masthead ideas.
// Synthetic titles and names only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc } from '../doc.js';
import { applyOps } from '../ops.js';
import { inverseOps } from '../undo.js';
import { publishableText } from '../safety.js';
import {
  applyCollectionPatch,
  collectionLabel,
  contentsOf,
  coverLinesOf,
  invertCollectionPatch,
  mastheadIdeas,
  MOSAIC_MAX,
  mosaicRects,
  normalizeCollectionCard,
  ratingWhy,
  wrapperOf
} from './collection.js';
import { collectionsOf, isCollectionDoc, isSetDoc, nextVisibleAfter, normalizeMemberOf, normalizeSet, readPublicSeries, seriesOf, SET_LIMITS, visibleMembers, withPointer } from './set.js';

const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ projectId: `story-${i + 1}`, n: i + 1 }));

describe('the collection set', () => {
  it('keeps its design, caps its stories at 12, and a series never carries collection fields', () => {
    const set = normalizeSet({ v: 1, kind: 'collection', members: ids(15), wrapper: 'zine', family: true, masthead: '  Room 4  Monthly ', issueLine: 'No. 1 · Winter', note: 'Hello\n\n\n\nreaders', cover: { kind: 'member', projectId: 'story-2' }, hiddenLines: ['story-3', 'nope'] })!;
    expect(set.members).toHaveLength(SET_LIMITS.stories);
    expect(set).toMatchObject({ kind: 'collection', wrapper: 'zine', family: true, masthead: 'Room 4 Monthly', issueLine: 'No. 1 · Winter', note: 'Hello\n\nreaders', cover: { kind: 'member', projectId: 'story-2' }, hiddenLines: ['story-3'] });
    const series = normalizeSet({ v: 1, kind: 'series', members: ids(2), wrapper: 'zine', masthead: 'X' })!;
    expect(series).toEqual({ v: 1, kind: 'series', members: ids(2) });
    // A cover from a story that is not in the collection is dropped, never guessed.
    expect(normalizeSet({ v: 1, kind: 'collection', members: ids(1), cover: { kind: 'member', projectId: 'other' } })!.cover).toBeUndefined();
    expect(normalizeSet({ v: 1, kind: 'magazine', members: [] })).toBeNull();
  });

  it('is a set doc, a collection doc, and older docs normalize unchanged', () => {
    const doc = normalizeDoc({ ...createEmptyDoc('c1', 'Shelf', 1), set: { v: 1, kind: 'collection', members: ids(2) } });
    expect(isSetDoc(doc)).toBe(true);
    expect(isCollectionDoc(doc)).toBe(true);
    const plain = createEmptyDoc('p1', 'Plain', 1);
    expect(JSON.stringify(normalizeDoc(plain))).toBe(JSON.stringify(normalizeDoc(JSON.parse(JSON.stringify(plain)))));
    expect(isSetDoc(plain)).toBe(false);
  });

  it('a comic keeps one series and up to eight collections; withPointer never drops the others', () => {
    const many = [{ setId: 's', kind: 'series', n: 2, title: 'Moon' }, ...Array.from({ length: 10 }, (_, i) => ({ setId: `c${i}`, kind: 'collection', n: 1, title: `C${i}` })), { setId: 's2', kind: 'series', n: 1, title: 'Two' }];
    const out = normalizeMemberOf(many)!;
    expect(out.filter((p) => p.kind === 'series')).toHaveLength(1);
    expect(out.filter((p) => p.kind === 'collection')).toHaveLength(SET_LIMITS.collectionsPerComic);
    const one = withPointer([{ setId: 's', kind: 'series', n: 1, title: 'Moon' }], 'c1', { setId: 'c1', kind: 'collection', n: 3, title: 'Mag' })!;
    expect(seriesOf({ memberOf: one })?.setId).toBe('s');
    expect(collectionsOf({ memberOf: one }).map((p) => p.setId)).toEqual(['c1']);
    expect(withPointer(one, 'c1', null)).toEqual([{ setId: 's', kind: 'series', n: 1, title: 'Moon' }]);
    expect(withPointer([{ setId: 'c1', kind: 'collection', n: 1, title: 'Mag' }], 'c1', null)).toBeNull();
  });
});

describe('the collection op', () => {
  const doc = () => normalizeDoc({ ...createEmptyDoc('c1', 'Shelf', 1), set: { v: 1, kind: 'collection', members: ids(3), masthead: 'Old' } });

  it('merges the design, never the stories, and Undo puts it back exactly', () => {
    const before = doc();
    const ops = [{ op: 'collection' as const, patch: { wrapper: 'treasury' as const, masthead: 'Dragon Days', note: 'For Maya', cover: { kind: 'mosaic' as const, layout: 'fan' as const } } }];
    const after = applyOps(before, ops);
    expect(after.set).toMatchObject({ wrapper: 'treasury', masthead: 'Dragon Days', note: 'For Maya', cover: { kind: 'mosaic', layout: 'fan' } });
    expect(after.set!.members).toEqual(before.set!.members);
    const undone = applyOps(after, inverseOps(before, ops));
    expect(undone.set).toEqual(before.set);
    // Clearing a word leaves it absent (never null), and family true/false round-trips.
    const cleared = applyCollectionPatch(after.set, { masthead: null, family: true })!;
    expect('masthead' in cleared).toBe(false);
    expect(cleared.family).toBe(true);
    expect(invertCollectionPatch(cleared, { family: false })).toEqual({ family: true });
  });

  it("never puts a collection's dress on a series, and does nothing to a comic", () => {
    const series = normalizeDoc({ ...createEmptyDoc('s1', 'Moon', 1), set: { v: 1, kind: 'series', members: ids(1) } });
    expect(applyOps(series, [{ op: 'collection', patch: { masthead: 'X' } }]).set).toEqual(series.set);
    const comic = createEmptyDoc('p1', 'P', 1);
    expect(applyOps(comic, [{ op: 'collection', patch: { masthead: 'X' } }]).set).toBeUndefined();
    expect(applyOps(comic, [{ op: 'collection', patch: { rhythm: { every: 'week', weekday: 5, hour: 17 } } }]).set).toBeUndefined();
  });

  it("sets a series' rhythm and hides upcoming issues, and Undo puts both back (PUB-5)", () => {
    const before = normalizeDoc({ ...createEmptyDoc('s1', 'Moon', 1), set: { v: 1, kind: 'series', members: ids(2) } });
    const ops = [{ op: 'collection' as const, patch: { rhythm: { every: 'week' as const, weekday: 5, hour: 17, tz: 'Europe/London' }, showUpcoming: false, masthead: 'ignored' } }];
    const after = applyOps(before, ops);
    expect(after.set).toMatchObject({ kind: 'series', rhythm: { every: 'week', weekday: 5, hour: 17, tz: 'Europe/London' }, showUpcoming: false });
    expect(after.set).not.toHaveProperty('masthead');
    expect(after.set!.members).toEqual(before.set!.members);
    expect(applyOps(after, inverseOps(before, ops)).set).toEqual(before.set);
    // Showing them again stores nothing (absent = shown); a broken rhythm is dropped, not kept half-made.
    const shown = applyCollectionPatch(after.set, { showUpcoming: true, rhythm: null })!;
    expect(shown).not.toHaveProperty('showUpcoming');
    expect(shown).not.toHaveProperty('rhythm');
    expect(normalizeSet({ v: 1, kind: 'series', members: ids(1), rhythm: { every: 'daily', weekday: 9, hour: 40 } })).not.toHaveProperty('rhythm');
    expect(invertCollectionPatch(after.set, { showUpcoming: true })).toEqual({ showUpcoming: false });
  });

  it("puts the collection's own words through the publish text check, and only when it has them", () => {
    const plain = createEmptyDoc('p1', 'P', 1);
    expect(publishableText(plain)).not.toContain('Dragon');
    const c = applyOps(doc(), [{ op: 'collection', patch: { masthead: 'Dragon Days', issueLine: 'No. 1', note: 'A note for readers' } }]);
    const text = publishableText(c);
    for (const w of ['Dragon Days', 'No. 1', 'A note for readers']) expect(text).toContain(w);
  });
});

describe('the mosaic cover', () => {
  it('every box sits inside the cover, one per story up to the layout cap', () => {
    for (const layout of ['grid', 'fan', 'hero', 'mosaic'] as const) {
      for (let n = 1; n <= 12; n += 1) {
        const rects = mosaicRects(layout, n);
        expect(rects).toHaveLength(Math.min(n, MOSAIC_MAX[layout]));
        for (const r of rects) {
          expect(r.w).toBeGreaterThan(0);
          expect(r.h).toBeGreaterThan(0);
          if (layout !== 'fan') {
            expect(r.x).toBeGreaterThanOrEqual(0);
            expect(r.y).toBeGreaterThanOrEqual(0);
            expect(r.x + r.w).toBeLessThanOrEqual(1.0001);
            expect(r.y + r.h).toBeLessThanOrEqual(1.0001);
          }
        }
      }
    }
    expect(mosaicRects('grid', 0)).toEqual([]);
    expect(mosaicRects('grid', 1)).toEqual([{ x: 0, y: 0, w: 1, h: 1 }]);
    // The fan tilts its outer cards; the hero leaves the top for the masthead.
    expect(mosaicRects('fan', 3).map((r) => r.rotate ?? 0)).toEqual([-12, 0, 12]);
    expect(Math.min(...mosaicRects('hero', 4).map((r) => r.y))).toBeGreaterThanOrEqual(0.2);
  });
});

describe('words', () => {
  it('cover lines are the stories’ titles in order, minus the hidden ones, five at most', () => {
    const stories = ['Night Bus', 'Dragon Days', 'Fog', 'Moon', 'Tide', 'Kites'].map((title, i) => ({ projectId: `story-${i + 1}`, title }));
    expect(coverLinesOf(stories, ['story-2'])).toEqual(['Night Bus', 'Fog', 'Moon', 'Tide', 'Kites']);
    expect(coverLinesOf(stories)).toHaveLength(5);
  });

  it('contents count each story’s pages one after another', () => {
    expect(contentsOf([{ slug: 'A'.repeat(17), n: 1, title: 'One', pageCount: 4 }, { slug: 'B'.repeat(17), n: 2, title: 'Two', pageCount: 6 }, { slug: 'C'.repeat(17), n: 3, title: 'Three', pageCount: 2 }]).map((c) => c.page)).toEqual([1, 5, 11]);
  });

  it('the rating explains itself', () => {
    expect(ratingWhy([{ title: 'Kites', rating: 'G' }, { title: 'Night Bus', rating: 'PG' }])).toBe('Rated PG because of “Night Bus”');
    expect(ratingWhy([{ title: 'A', rating: 'PG' }, { title: 'B', rating: 'PG' }])).toBe('Rated PG');
    expect(ratingWhy([{ title: 'A', rating: 'G' }, { title: 'B', rating: 'PG-13' }, { title: 'C', rating: 'PG-13' }])).toBe('Rated PG-13 because of “B” and “C”');
    expect(ratingWhy([{ title: 'A' }])).toBe('');
  });

  it('three masthead ideas, each naming one of the stories, through the copy rules', () => {
    const stories = [
      { title: 'Dragon Days', leads: ['Mira Okafor'], places: ['Ember Hill'] },
      { title: 'Night Bus', leads: ['Theo'], places: [] },
      { title: 'Fog Harbour', leads: [], places: ['Gull Point'] }
    ];
    const ideas = mastheadIdeas(stories);
    expect(ideas).toHaveLength(3);
    const names = ['Dragon Days', 'Night Bus', 'Fog Harbour', 'Mira', 'Theo', 'Ember Hill', 'Gull Point'];
    for (const idea of ideas) {
      expect(names.some((n) => idea.includes(n)), idea).toBe(true);
      expect(Array.from(idea).length).toBeLessThanOrEqual(SET_LIMITS.mastheadChars);
      expect(idea).not.toMatch(/epic|must-read/i);
    }
    expect(mastheadIdeas(stories)).toEqual(ideas); // deterministic
    expect(mastheadIdeas([])).toEqual([]);
  });

  it('wrapper defaults, labels and the Director card', () => {
    expect(wrapperOf(undefined)).toBe('magazine');
    expect(wrapperOf(undefined, true)).toBe('treasury');
    expect(collectionLabel({ family: true })).toBe('Family shelf');
    expect(collectionLabel({ wrapper: 'zine' })).toBe('Zine');
    const card = normalizeCollectionCard({ type: 'collection', id: 'k', stories: [{ projectId: 'a', title: 'A' }, { projectId: 'a', title: 'dup' }, { projectId: '../x' }], wrapper: 'bogus', mastheads: ['One', 'Two', 'Three', 'Four'] })!;
    expect(card.stories).toEqual([{ projectId: 'a', title: 'A' }]);
    expect(card.wrapper).toBe('magazine');
    expect(card.mastheads).toHaveLength(3);
    expect(normalizeCollectionCard({ type: 'collection', id: 'k', stories: [] })).toBeNull();
  });

  it('a collection payload reads back with its front; bad fields are dropped', () => {
    const page = readPublicSeries({ kind: 'collection', members: [{ slug: 'A'.repeat(17), n: 1, title: 'One', pageCount: 3, rating: 'PG' }, { slug: 'bad', n: 2 }], front: { wrapper: 'zine', masthead: 'Mag', lines: ['One', 7], layout: 'fan', coverSlug: 'nope' } })!;
    expect(page.kind).toBe('collection');
    expect(page.members.map((m) => m.title)).toEqual(['One']);
    expect(page.front).toEqual({ wrapper: 'zine', masthead: 'Mag', lines: ['One'], layout: 'fan' });
  });
});

describe('issues still to come (PUB-5)', () => {
  const NOW = Date.UTC(2026, 11, 11, 10, 0);
  const DAY = 86_400_000;
  const slug = (c: string) => c.repeat(17);
  const raw = (kind: 'series' | 'collection', extra: Record<string, unknown> = {}) => ({
    kind,
    members: [
      { slug: slug('A'), n: 1, title: 'One' },
      { slug: slug('B'), n: 2, title: 'Two', releaseAt: NOW - DAY },
      { slug: slug('C'), n: 3, title: 'Three', releaseAt: NOW + 7 * DAY },
      { slug: slug('D'), n: 4, title: 'Four', releaseAt: 'soon' }
    ],
    ...(kind === 'collection' ? { front: { wrapper: 'magazine' } } : {}),
    ...extra
  });

  it('a series shows the next issue as arriving, unless the owner hides upcoming issues', () => {
    const series = readPublicSeries(raw('series'))!;
    expect(series.members.map((m) => m.releaseAt)).toEqual([undefined, NOW - DAY, NOW + 7 * DAY, undefined]);
    expect(visibleMembers(series, NOW).map((m) => m.n)).toEqual([1, 2, 3, 4]);
    expect(nextVisibleAfter(series, 2, NOW)?.n).toBe(3);
    const hidden = readPublicSeries(raw('series', { showUpcoming: false }))!;
    expect(hidden.showUpcoming).toBe(false);
    expect(visibleMembers(hidden, NOW).map((m) => m.n)).toEqual([1, 2, 4]);
    expect(nextVisibleAfter(hidden, 2, NOW)?.n).toBe(4);
    // The same page a week on: everything is out, nothing is held back (read time, no refresh needed).
    expect(visibleMembers(hidden, NOW + 8 * DAY).map((m) => m.n)).toEqual([1, 2, 3, 4]);
  });

  it('a collection lists only the stories that are out', () => {
    const page = readPublicSeries(raw('collection'))!;
    expect(visibleMembers(page, NOW).map((m) => m.n)).toEqual([1, 2, 4]);
    expect(visibleMembers(page, NOW + 8 * DAY)).toHaveLength(4);
    expect(visibleMembers(null, NOW)).toEqual([]);
  });
});
