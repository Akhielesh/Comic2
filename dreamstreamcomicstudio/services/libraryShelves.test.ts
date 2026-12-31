// @vitest-environment node
// Which rows the Library shows, and with what in them (services/libraryShelves.ts).
import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, LIBRARY_SECTION_IDS, moveSectionTo, setShown, type LibraryLayout } from './libraryLayout';
import {
  BROWSE_STYLE_MIN, dayNumber, discoverOrder, FEATURED_CHOICES_MAX, FEATURED_MIN, featuredChoices, featuredComic, isFinished, KIDS_MIN, NEW_MAX, OPENING_MAX, openingWords, planShelves,
  readingRow, SHELF_MAX, SHELF_MIN, SHELVES_MIN, STYLE_SHELVES_MAX, stylesOf, TOPIC_MOST_BELOW, type ShelfComic, type ShelfPlan
} from './libraryShelves';

const slug = (n: number) => `Slug${String(n).padStart(13, '0')}`;
const comic = (n: number, extra: Partial<ShelfComic> = {}): ShelfComic => ({ key: `c${n}`, slug: slug(n), original: false, kids: false, hasCover: true, publishedAt: 1000 - n, card: null, ...extra });
const comics = (count: number, extra: (n: number) => Partial<ShelfComic> = () => ({}), from = 0) => Array.from({ length: count }, (_, i) => comic(from + i, extra(i)));
const originals = (count: number, from = 500) => comics(count, (i) => ({ original: true, kids: true, style: `Technique ${i}` }), from);
const plan = (list: ShelfComic[], extra: Partial<Parameters<typeof planShelves>[0]> = {}) => planShelves({ comics: list, complete: true, layout: DEFAULT_LAYOUT, reading: [], picks: [], kidsOnly: false, ...extra });
const keys = (list: readonly ShelfComic[] | undefined) => (list ?? []).map((c) => c.key);
/** Every row of a plan, in the page's order. */
const rows = (p: ShelfPlan) => [p.picks, p.new?.comics, p.originals?.comics, p.kids?.comics, ...p.styles.map((s) => s.comics)].filter((row): row is ShelfComic[] => !!row?.length);

describe('the featured comic', () => {
  it('goes round the Studio Originals by the day’s number, the same for everybody', () => {
    const list = [...comics(4), ...originals(3)];
    const day = dayNumber(Date.UTC(2026, 11, 30, 23, 59));
    expect(dayNumber(Date.UTC(2026, 11, 31))).toBe(day + 1);
    const week = Array.from({ length: 6 }, (_, i) => featuredComic(list, DEFAULT_LAYOUT, i)?.key);
    expect(week).toEqual(['c500', 'c501', 'c502', 'c500', 'c501', 'c502']);
    expect(featuredComic(list, DEFAULT_LAYOUT, -1)?.key).toBe('c502');
  });

  it('without Originals goes round the comics that have a cover, and does not move when likes reorder the list', () => {
    const list = comics(6, (i) => ({ hasCover: i !== 1 }));
    const picks = Array.from({ length: 5 }, (_, i) => featuredComic(list, DEFAULT_LAYOUT, i)?.key);
    expect(picks).toEqual(['c0', 'c2', 'c3', 'c4', 'c5']);
    expect(Array.from({ length: 5 }, (_, i) => featuredComic([...list].reverse(), DEFAULT_LAYOUT, i)?.key)).toEqual(picks);
  });

  it('is the person’s own choice while it is on the page, else the day’s; off is off', () => {
    const list = comics(8);
    const mine = (chosen: string): LibraryLayout => ({ ...DEFAULT_LAYOUT, featured: { mode: 'mine', slug: chosen } });
    expect(featuredComic(list, mine(slug(5)), 0)?.key).toBe('c5');
    expect(featuredComic(list, mine(slug(77)), 0)?.key).toBe('c0');
    expect(featuredComic(list, setShown(DEFAULT_LAYOUT, 'featured', false), 0)).toBeUndefined();
  });

  it('stays the day’s when another comic is hidden, and goes on to the next one only when it is hidden itself', () => {
    const list = [...originals(4), ...comics(6)];
    const hiding = (...hidden: string[]) => featuredComic(list, DEFAULT_LAYOUT, 1, (c) => !hidden.includes(c.key))?.key;
    expect(hiding()).toBe('c501');
    for (const other of ['c500', 'c502', 'c503', 'c0']) expect(hiding(other)).toBe('c501');
    expect(hiding('c501')).toBe('c502');
    expect(hiding('c501', 'c502', 'c503')).toBe('c500');
    // Without an Original left to show, one of the others.
    expect(hiding('c500', 'c501', 'c502', 'c503')).toBe('c1');
    // A comic of the person's own choice that is hidden is not shown either.
    expect(featuredComic(list, { ...DEFAULT_LAYOUT, featured: { mode: 'mine', slug: slug(3) } }, 1, (c) => c.key !== 'c3')?.key).toBe('c501');
  });

  it(`needs ${FEATURED_MIN} comics, and a cover`, () => {
    expect(featuredComic(comics(FEATURED_MIN - 1), DEFAULT_LAYOUT, 0)).toBeUndefined();
    expect(featuredComic(comics(FEATURED_MIN), DEFAULT_LAYOUT, 0)).toBeDefined();
    expect(featuredComic(comics(9, () => ({ hasCover: false })), DEFAULT_LAYOUT, 0)).toBeUndefined();
  });

  it('My choice is a short list, Originals first, with the comic already chosen on it', () => {
    const list = [...comics(30), ...originals(2)];
    expect(keys(featuredChoices(list, null)).slice(0, 3)).toEqual(['c500', 'c501', 'c0']);
    expect(featuredChoices(list, null)).toHaveLength(FEATURED_CHOICES_MAX);
    const kept = featuredChoices(list, slug(29));
    expect(kept).toHaveLength(FEATURED_CHOICES_MAX);
    expect(keys(kept)).toContain('c29');
  });
});

describe('Continue reading', () => {
  it('has the comics with a place, the last read first; not finished ones, nor ones the page does not list', () => {
    const list = comics(5);
    const reads = [
      { slug: slug(1), page: 3, lastPage: 9, at: 10 }, { slug: slug(2), page: 9, lastPage: 9, at: 40 },
      { slug: slug(3), page: 1, lastPage: 4, at: 30 }, { slug: slug(99), page: 2, lastPage: 4, at: 50 }
    ];
    expect(readingRow(list, reads).map(({ comic: c, page, pages }) => [c.key, page, pages])).toEqual([['c3', 1, 4], ['c1', 3, 9]]);
    expect(isFinished(reads[1])).toBe(true);
  });
});

describe('the shelves of a small Library', () => {
  it(`below ${SHELVES_MIN} comics there are none: All comics shows each of them`, () => {
    for (const count of [1, 5, SHELVES_MIN - 1]) expect(rows(plan(comics(count, () => ({ kids: true, style: 'Manga' })), { picks: comics(3) }))).toEqual([]);
  });

  it('nine Originals and nothing else: the day’s one, three picks, and All comics starts with the five nobody has seen', () => {
    const list = originals(9);
    const p = plan(list, { featured: list[0], picks: [list[1], list[2], list[3]] });
    expect(rows(p).map(keys)).toEqual([['c501', 'c502', 'c503']]);
    expect(p.browse).toEqual([]);
    expect(keys(discoverOrder(list, [], p.shown))).toEqual(['c504', 'c505', 'c506', 'c507', 'c508', 'c500', 'c501', 'c502', 'c503']);
  });

  it('nine Originals and three members’ comics: no shelf of Originals, nor of kids-friendly ones, over a grid that is the same again', () => {
    const list = [...originals(9), ...comics(3, (i) => ({ kids: i > 0 }))];
    const p = plan(list, { featured: list[0], picks: [list[9], list[1], list[2]] });
    expect(rows(p).map(keys)).toEqual([['c0', 'c501', 'c502']]);
    const grid = keys(discoverOrder(list, [], p.shown));
    // The members' two that nobody has seen, the other Originals, then what the rows above show.
    expect(grid).toEqual(['c1', 'c2', 'c503', 'c504', 'c505', 'c506', 'c507', 'c508', 'c0', 'c500', 'c501', 'c502']);
  });

  it('never shows the featured comic again on a shelf', () => {
    const list = comics(12, () => ({ kids: true }));
    const p = plan(list, { featured: list[0], picks: [list[0], list[1]] });
    expect(rows(p).flat().map((c) => c.key)).not.toContain('c0');
  });
});

describe('the shelves of a full Library', () => {
  const styles = ['Manga', 'Webtoon', 'Ligne claire', 'Noir ink', 'Retro pop', 'Dark fantasy'];
  const full = [...originals(18), ...comics(30, (i) => ({ kids: i % 2 === 0, style: styles[i % 6] }))];

  it('new comics are the ones that came out last, newest first', () => {
    const p = plan(full, { featured: full[0] });
    expect(keys(p.new?.comics)).toEqual(Array.from({ length: NEW_MAX }, (_, i) => `c${i}`));
    expect(p.new?.total).toBe(30);
  });

  it('leaves New comics out when there are more than the page holds: the newest may not be among the best liked', () => {
    const p = plan(full, { complete: false });
    expect(p.new).toBeUndefined();
    expect(p.originals).toBeDefined();
    expect(p.kids).toBeDefined();
  });

  it('a shelf says how many it has in all, so See all shows when it holds more', () => {
    const p = plan(full, { featured: full[0] });
    expect(p.originals?.comics).toHaveLength(SHELF_MAX);
    expect(p.originals?.total).toBe(17);
  });

  it('every shelf brings something no row above it shows, and no comic is in three of them', () => {
    const p = plan(full, { featured: full[0], picks: [full[1], full[20], full[21]] });
    const seen = new Map<string, number>();
    expect(rows(p).length).toBeGreaterThan(5);
    for (const row of rows(p)) {
      expect(row.some((c) => !seen.has(c.key))).toBe(true);
      if (row !== p.picks) expect(row.length).toBeGreaterThanOrEqual(SHELF_MIN);
      for (const c of row) seen.set(c.key, (seen.get(c.key) ?? 0) + 1);
    }
    expect(Math.max(...seen.values())).toBeLessThanOrEqual(2);
  });

  it('two rows never open with the same four covers', () => {
    const p = plan(full, { featured: full[0], picks: [full[1], full[20], full[21]] });
    const openings = rows(p).map((row) => keys(row).slice(0, 4).join());
    expect(new Set(openings).size).toBe(openings.length);
  });

  it(`kids-friendly needs ${KIDS_MIN}, is not every comic, and is gone while the filter already says so`, () => {
    expect(plan(full).kids?.comics.every((c) => c.kids)).toBe(true);
    expect(plan(full, { kidsOnly: true }).kids).toBeUndefined();
    expect(plan(comics(20, () => ({ kids: true }))).kids).toBeUndefined();
    expect(plan(comics(20, (i) => ({ kids: i < KIDS_MIN - 1 }))).kids).toBeUndefined();
  });

  it('a topic that is most of the Library is no shelf, except Kids-friendly once there are enough comics to choose from', () => {
    expect(plan([...originals(9), ...comics(8)]).originals).toBeUndefined();
    expect(plan([...originals(9), ...comics(9)]).originals).toBeDefined();
    expect(plan(comics(TOPIC_MOST_BELOW - 1, (i) => ({ kids: i > 4 }))).kids).toBeUndefined();
    expect(plan(comics(TOPIC_MOST_BELOW + 10, (i) => ({ kids: i > 4 }))).kids).toBeDefined();
  });

  it('a style with three comics gets a shelf, four styles at most, and liked styles come first', () => {
    const p = plan(full);
    expect(p.styles).toHaveLength(STYLE_SHELVES_MAX);
    // The Originals' techniques have one comic each: those stay in Arrange.
    expect(p.browse.map((s) => s.name).sort()).toEqual([...styles].sort());
    const liked = plan(full, { layout: { ...DEFAULT_LAYOUT, styles: ['Retro pop', 'Dark fantasy'] } });
    expect(liked.styles.slice(0, 2).map((s) => s.name)).toEqual(['Retro pop', 'Dark fantasy']);
    expect(liked.browse.slice(0, 2).map((s) => s.name)).toEqual(['Retro pop', 'Dark fantasy']);
    expect(plan(comics(20, (i) => ({ style: i < 2 ? 'Manga' : undefined }))).styles).toEqual([]);
  });

  it(`browse by style needs three styles with ${BROWSE_STYLE_MIN} comics or more, and has no tile for a single comic`, () => {
    expect(plan(comics(20, (i) => ({ style: styles[i % 2] }))).browse).toEqual([]);
    expect(plan(comics(20, (i) => ({ style: styles[i % 3] }))).browse).toHaveLength(3);
    expect(plan(comics(20, (i) => ({ style: i < 4 ? styles[i % 2] : i < 8 ? styles[i - 2] : undefined }))).browse).toEqual([]);
    expect(plan(comics(20, (i) => ({ style: i < 9 ? styles[i % 3] : i < 11 ? styles[i - 6] : undefined }))).browse.map((s) => s.count)).toEqual([3, 3, 3]);
    expect(stylesOf([comic(1, { style: 'Manga', hasCover: false }), comic(2, { style: 'Manga' })])[0]).toMatchObject({ count: 2, cover: { key: 'c2' } });
  });
});

describe('All comics in Discover order', () => {
  it('has the liked styles first, then what no row has shown, members’ comics before the Originals; the given order otherwise', () => {
    const list = [...originals(3), ...comics(5, (i) => ({ style: i > 2 ? 'Manga' : undefined }))];
    expect(keys(discoverOrder(list, [], new Set()))).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c500', 'c501', 'c502']);
    expect(keys(discoverOrder(list, [], new Set(['c0', 'c500'])))).toEqual(['c1', 'c2', 'c3', 'c4', 'c501', 'c502', 'c0', 'c500']);
    expect(keys(discoverOrder(list, ['Manga'], new Set(['c0', 'c3', 'c500'])))).toEqual(['c4', 'c3', 'c1', 'c2', 'c501', 'c502', 'c0', 'c500']);
  });
});

describe('the person’s own arrangement', () => {
  const list = comics(20, (i) => ({ kids: i < 9 }));
  it('a section that is moved only moves: no row comes, goes or changes with it', () => {
    const styled = [...originals(9), ...comics(24, (i) => ({ kids: i % 2 === 0, style: ['Manga', 'Webtoon', 'Noir ink'][i % 3] }))];
    const before = plan(styled, { picks: styled.slice(0, 3) });
    expect(rows(before).length).toBeGreaterThan(4);
    for (const id of LIBRARY_SECTION_IDS) for (const to of [0, LIBRARY_SECTION_IDS.length - 1]) {
      expect(plan(styled, { picks: styled.slice(0, 3), layout: moveSectionTo(DEFAULT_LAYOUT, id, to) })).toEqual(before);
    }
  });

  it('a hidden section shows nothing and counts for nothing', () => {
    const all = plan(list);
    expect(keys(all.kids?.comics)).toEqual([]);
    const p = plan(list, { layout: setShown(DEFAULT_LAYOUT, 'new', false) });
    expect(p.new).toBeUndefined();
    expect(p.kids?.comics).toHaveLength(9);
    const none = LIBRARY_SECTION_IDS.reduce((layout, id) => setShown(layout, id, false), DEFAULT_LAYOUT);
    expect(rows(plan(list, { layout: none, picks: list.slice(0, 3) }))).toEqual([]);
  });
});

describe('the opening of an overview', () => {
  it('is its first whole sentence, with the next one while that says too little', () => {
    expect(openingWords('A pear tree aboard an orbital habitat.  It bears one fruit a year.')).toBe('A pear tree aboard an orbital habitat.');
    expect(openingWords('Rain. A city that has not seen the sun in years. And a key.')).toBe('Rain. A city that has not seen the sun in years.');
    expect(openingWords('She waits for Dr. Moss at 9 a.m. sharp every day. Nobody comes.')).toBe('She waits for Dr. Moss at 9 a.m. sharp every day.');
    expect(openingWords('“Who took the last lantern from here?” Nobody says a word.')).toBe('“Who took the last lantern from here?”');
    expect(openingWords('No mark at the end')).toBe('No mark at the end');
    expect(openingWords('   ')).toBe('');
  });

  it('is cut between words when it is long', () => {
    const long = openingWords(`${'word '.repeat(60)}end.`);
    expect(long.length).toBeLessThanOrEqual(OPENING_MAX);
    expect(long).toMatch(/word…$/);
  });
});
