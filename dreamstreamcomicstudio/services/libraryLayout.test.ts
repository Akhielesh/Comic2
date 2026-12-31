// @vitest-environment node
// How a person's arrangement of the Library is kept and read back (services/libraryLayout.ts).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT, isDefaultLayout, isShown, keepLayout, layoutKey, LIBRARY_SECTION_IDS, moveSection, moveSectionTo, normaliseLayout, normaliseOrder,
  readLayout, sameLayout, setShown, toggleStyle, type LibrarySectionId
} from './libraryLayout';

const memory = (seed: Record<string, string> = {}): Storage => {
  const map = new Map(Object.entries(seed));
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key)
  };
};
const refusing = (): Storage => ({ length: 0, clear: () => undefined, key: () => null, getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('blocked'); } });

describe('the page as it ships', () => {
  it('opens with one featured comic, then the shelves, then every comic and the samples', () => {
    expect(LIBRARY_SECTION_IDS).toEqual(['featured', 'reading', 'picks', 'soon', 'series', 'new', 'originals', 'kids', 'styles', 'all', 'samples']);
    expect(DEFAULT_LAYOUT).toMatchObject({ order: LIBRARY_SECTION_IDS, hidden: [], covers: 'medium', featured: { mode: 'today' }, styles: [], hideFinished: false, kids: false });
    expect(isDefaultLayout(normaliseLayout(undefined))).toBe(true);
  });
});

describe('a stored order', () => {
  it('drops a section this build does not know, and one said twice', () => {
    expect(normaliseOrder(['all', 'videos', 'all', 7, null, ...LIBRARY_SECTION_IDS.filter((id) => id !== 'all')])).toEqual(['all', ...LIBRARY_SECTION_IDS.filter((id) => id !== 'all')]);
  });

  it('puts a section shipped later where it belongs by default, beside the section it follows', () => {
    // Somebody moved Studio Originals to the top before Browse by style and Coming soon existed.
    const old: LibrarySectionId[] = ['originals', 'featured', 'reading', 'picks', 'series', 'new', 'kids', 'all', 'samples'];
    expect(normaliseOrder(old)).toEqual(['originals', 'featured', 'reading', 'picks', 'soon', 'series', 'new', 'kids', 'styles', 'all', 'samples']);
    // Its neighbour moved: it goes with its neighbour. The first section of all goes to the top.
    expect(normaliseOrder(['all', 'kids', 'reading'])).toEqual(['featured', 'all', 'samples', 'kids', 'styles', 'reading', 'picks', 'soon', 'series', 'new', 'originals']);
  });

  it('every section is there exactly once, whatever was stored', () => {
    for (const stored of [undefined, null, 'all', 3, {}, [], ['samples'], ['x'], [...LIBRARY_SECTION_IDS].reverse(), ['new', ['all']]]) {
      expect([...normaliseOrder(stored)].sort()).toEqual([...LIBRARY_SECTION_IDS].sort());
    }
  });
});

describe('a stored copy', () => {
  it('keeps what is a choice and falls back where it is not', () => {
    const read = normaliseLayout({
      order: ['all'], hidden: ['samples', 'all', 'featured', 'videos', 'samples'], covers: 'huge', featured: { mode: 'mine', slug: 'AbCdEfGhIjKlMnOpQ' },
      styles: ['MANGA', 'manga', 'My own words', 4], hideFinished: 'yes', kids: true
    });
    expect(read).toMatchObject({ hidden: ['samples'], covers: 'medium', featured: { mode: 'mine', slug: 'AbCdEfGhIjKlMnOpQ' }, styles: ['Manga'], hideFinished: false, kids: true });
  });

  it('"my choice" without a comic is the day’s pick', () => {
    for (const slug of [undefined, 'short', 12, '../../etc/passwd']) expect(normaliseLayout({ featured: { mode: 'mine', slug } }).featured).toEqual({ mode: 'today', slug: null });
    for (const featured of [null, 'off', 4, [], { mode: 'video' }]) expect(normaliseLayout({ featured }).featured.mode).toBe('today');
  });

  it('is never a reason to fail', () => {
    for (const raw of [null, 0, 'x', [], [1], true, { order: {}, hidden: 'all', styles: {} }]) expect(isDefaultLayout(normaliseLayout(raw))).toBe(true);
  });
});

describe('the steps Arrange takes', () => {
  it('moves a section up, down or to a place, and stops at the ends', () => {
    expect(moveSection(DEFAULT_LAYOUT, 'originals', -1).order.slice(4, 8)).toEqual(['series', 'originals', 'new', 'kids']);
    expect(moveSection(DEFAULT_LAYOUT, 'featured', -1)).toBe(DEFAULT_LAYOUT);
    expect(moveSection(DEFAULT_LAYOUT, 'samples', 1)).toBe(DEFAULT_LAYOUT);
    expect(moveSectionTo(DEFAULT_LAYOUT, 'all', 0).order[0]).toBe('all');
    expect(moveSectionTo(DEFAULT_LAYOUT, 'featured', 99).order.at(-1)).toBe('featured');
    expect(moveSectionTo(DEFAULT_LAYOUT, 'new', NaN)).toBe(DEFAULT_LAYOUT);
  });

  it('All comics is always shown; the featured comic’s switch is its mode, and remembers a comic somebody chose', () => {
    expect(setShown(DEFAULT_LAYOUT, 'all', false)).toBe(DEFAULT_LAYOUT);
    const off = setShown({ ...DEFAULT_LAYOUT, featured: { mode: 'mine', slug: 'AbCdEfGhIjKlMnOpQ' } }, 'featured', false);
    expect(isShown(off, 'featured')).toBe(false);
    expect(off.hidden).toEqual([]);
    expect(setShown(off, 'featured', true).featured).toEqual({ mode: 'mine', slug: 'AbCdEfGhIjKlMnOpQ' });
    const hidden = setShown(DEFAULT_LAYOUT, 'samples', false);
    expect(isShown(hidden, 'samples')).toBe(false);
    expect(isDefaultLayout(setShown(hidden, 'samples', true))).toBe(true);
  });

  it('a style is liked or not, in the order chosen', () => {
    const liked = toggleStyle(toggleStyle(DEFAULT_LAYOUT, 'Manga'), 'Ligne claire');
    expect(liked.styles).toEqual(['Manga', 'Ligne claire']);
    expect(toggleStyle(liked, 'Manga').styles).toEqual(['Ligne claire']);
  });
});

describe('on this device', () => {
  const arranged = moveSectionTo({ ...DEFAULT_LAYOUT, covers: 'large' }, 'all', 0);

  it('keeps one copy per account and one for a guest', () => {
    const store = memory();
    expect(keepLayout('member-a', arranged, store)).toBe(true);
    expect(sameLayout(readLayout('member-a', store), arranged)).toBe(true);
    expect(isDefaultLayout(readLayout('member-b', store))).toBe(true);
    expect(isDefaultLayout(readLayout(null, store))).toBe(true);
    // An account can never be taken for the guest's copy.
    expect(layoutKey('guest')).not.toBe(layoutKey(null));
  });

  it('the page as it ships leaves nothing behind', () => {
    const store = memory();
    keepLayout(null, arranged, store);
    expect(store.length).toBe(1);
    expect(keepLayout(null, DEFAULT_LAYOUT, store)).toBe(true);
    expect(store.length).toBe(0);
  });

  it('a broken, blocked, full or missing store reads as the page as it ships, and says when it keeps nothing', () => {
    expect(readLayout(null, memory({ [layoutKey(null)]: '{oh no' }))).toBe(DEFAULT_LAYOUT);
    expect(readLayout(null, refusing())).toBe(DEFAULT_LAYOUT);
    expect(readLayout(null, null)).toBe(DEFAULT_LAYOUT);
    expect(keepLayout(null, arranged, refusing())).toBe(false);
    expect(keepLayout(null, arranged, null)).toBe(false);
    expect(() => keepLayout(null, DEFAULT_LAYOUT, refusing())).not.toThrow();
  });
});
