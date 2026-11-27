import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearLibraryReads,
  GUEST_LIBRARY_HISTORY_KEY,
  libraryPicks,
  libraryReads,
  mergeLibraryReads,
  rememberLibraryPage,
  type DiscoveryComic
} from './libraryDiscovery';

const slug = (n: number) => 'Lib' + String(n).padStart(14, '0');
const comic = (n: number, title: string, extra: Partial<DiscoveryComic> = {}): DiscoveryComic => ({
  slug: slug(n),
  title,
  overview: '',
  likes: 0,
  publishedAt: 0,
  liked: false,
  ...extra
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('local Library reading', () => {
  it('keeps guest reads in the tab without storing titles or unlisted slugs', () => {
    rememberLibraryPage({ slug: slug(1), visibility: 'public' }, 2, 5);
    rememberLibraryPage({ slug: slug(2), visibility: 'unlisted' }, 2, 5);
    expect(libraryReads().map((row) => row.slug)).toEqual([slug(1)]);
    expect(JSON.stringify(sessionStorage)).not.toContain(slug(2));
    expect(localStorage.length).toBe(0);
    clearLibraryReads();
    expect(libraryReads()).toEqual([]);
  });
  it('updates a page once, forgets stale readings and ignores corrupt values', () => {
    const pub = { slug: slug(1), visibility: 'public' as const };
    rememberLibraryPage(pub, 2, 6);
    rememberLibraryPage(pub, 4, 6);
    rememberLibraryPage(pub, 20, 6);
    expect(libraryReads()).toHaveLength(1);
    expect(libraryReads()[0].page).toBe(4);
    expect(libraryReads(Date.now() + 31 * 86_400_000)).toEqual([]);
    sessionStorage.setItem('ds.library.reads.v1.guest', '{}');
    expect(libraryReads()).toEqual([]);
  });
});

// A signed-in member's Studio Originals positions in this tab (the fallback while the database cannot save an
// edition's position): one key per account, Originals only, each under a consent epoch, never the guest history and
// never another account's.
describe('a member’s Originals in this tab', () => {
  const ORIGINAL = 'DSOriginalTree001';
  const member = { owner: 'member-a', epoch: 'epoch-1' };
  it('keeps an Original’s place for that account only, apart from the guest history', () => {
    rememberLibraryPage({ slug: ORIGINAL, visibility: 'public' }, 6, 15, member);
    expect(libraryReads(Date.now(), member)).toEqual([{ slug: ORIGINAL, page: 6, lastPage: 15, at: expect.any(Number) }]);
    expect(libraryReads()).toEqual([]);
    expect(libraryReads(Date.now(), { owner: 'member-b', epoch: 'epoch-1' })).toEqual([]);
    expect(sessionStorage.getItem(GUEST_LIBRARY_HISTORY_KEY)).toBeNull();
    expect(localStorage.length).toBe(0);
  });
  it('keeps and reads nothing without a consent epoch, and only the places of the epoch asked for', () => {
    rememberLibraryPage({ slug: ORIGINAL, visibility: 'public' }, 6, 15, { owner: 'member-a' });
    expect(sessionStorage.length).toBe(0);
    rememberLibraryPage({ slug: ORIGINAL, visibility: 'public' }, 6, 15, member);
    expect(libraryReads(Date.now(), { owner: 'member-a' })).toEqual([]);
    expect(libraryReads(Date.now(), { owner: 'member-a', epoch: 'epoch-2' })).toEqual([]);
    // A place under a new epoch (sync cleared and still on) retires the old epoch's places for good.
    rememberLibraryPage({ slug: 'DSOriginalFox0001', visibility: 'public' }, 2, 15, { owner: 'member-a', epoch: 'epoch-2' });
    expect(libraryReads(Date.now(), { owner: 'member-a', epoch: 'epoch-2' }).map((row) => row.slug)).toEqual(['DSOriginalFox0001']);
    expect(libraryReads(Date.now(), member)).toEqual([]);
  });
  it('never keeps a member publication there (that is synced progress, or nothing)', () => {
    rememberLibraryPage({ slug: slug(1), visibility: 'public' }, 2, 5, member);
    expect(libraryReads(Date.now(), member)).toEqual([]);
  });
  it('clears with that account’s reading history and leaves the guest’s alone', () => {
    rememberLibraryPage({ slug: slug(1), visibility: 'public' }, 2, 5);
    rememberLibraryPage({ slug: ORIGINAL, visibility: 'public' }, 3, 15, member);
    clearLibraryReads(member);
    expect(libraryReads(Date.now(), member)).toEqual([]);
    expect(libraryReads()).toHaveLength(1);
  });
});

describe('mergeLibraryReads', () => {
  const read = (n: number, page: number, at: number) => ({ slug: slug(n), page, lastPage: 9, at });
  it('keeps the newest place per comic, newest first', () => {
    const synced = [read(1, 2, 100), read(2, 4, 50)];
    const tab = [read(2, 7, 80), read(3, 1, 120)];
    expect(mergeLibraryReads(synced, tab)).toEqual([read(3, 1, 120), read(1, 2, 100), read(2, 7, 80)]);
  });
  it('a synced place at the same moment wins over the tab’s copy', () => {
    expect(mergeLibraryReads([read(1, 2, 100)], [read(1, 5, 100)])).toEqual([read(1, 2, 100)]);
  });
  it('holds at most 24', () => {
    const many = Array.from({ length: 30 }, (_, i) => read(i + 1, 1, i));
    expect(mergeLibraryReads(many.slice(0, 15), many.slice(15))).toHaveLength(24);
  });
});

describe('recommendations from currently listed cards', () => {
  const a = comic(1, 'Moonrise', { owner: 'a', overview: 'An astronomer maps starships in orbit.' });
  const b = comic(2, 'Night Watch', { owner: 'b', overview: 'Two starships rendezvous in orbit.' });
  const c = comic(3, 'Orchard', { owner: 'a', likes: 15, publishedAt: 3 });
  const d = comic(4, 'Grove', { owner: 'a', likes: 14, publishedAt: 2 });
  const e = comic(5, 'Snow', { owner: 'c', publishedAt: 4, rating: 'G' });
  it('combines popularity, recency and creator diversity in a cold start', () => {
    expect(libraryPicks([c, d, e, b], []).map((p) => p.slug)).toEqual([c.slug, e.slug, b.slug]);
  });
  it('resumes the actual page, recommends another story with a shared published topic, and skips repeated slugs', () => {
    rememberLibraryPage({ slug: a.slug, visibility: 'public' }, 3, 5);
    const picks = libraryPicks([a, b, b, c, d], libraryReads());
    expect(picks[0]).toMatchObject({ slug: a.slug, resumePage: 3 });
    expect(picks[1]).toMatchObject({ slug: b.slug, reason: 'Because you read “Moonrise”' });
    expect(new Set(picks.map((p) => p.slug)).size).toBe(picks.length);
    rememberLibraryPage({ slug: a.slug, visibility: 'public' }, 5, 5);
    expect(libraryPicks([a, b, c], libraryReads()).some((p) => p.resumePage)).toBe(false);
  });
  it('re-ranks after liking and unliking, including an older publicly revalidated seed', () => {
    const candidates = [c, d, b, e];
    expect(libraryPicks(candidates, [], [{ ...a, liked: true }])[0]).toMatchObject({
      slug: b.slug,
      reason: 'Because you liked “Moonrise”'
    });
    expect(libraryPicks(candidates, [], [a])[0].slug).toBe(c.slug);
  });
  it('ranks member comics without knowing who made them, and keeps the Studio Originals from taking every pick', () => {
    const originals = [comic(6, 'Orchard Original', { owner: 'studio-originals', likes: 40 }), comic(7, 'Harbor Original', { owner: 'studio-originals', likes: 39, publishedAt: 9 })];
    const members = [comic(8, 'Kite', { likes: 2, publishedAt: 1 }), comic(9, 'Lantern', { likes: 1, publishedAt: 5 })];
    const picks = libraryPicks([...originals, ...members], []).map((p) => p.slug);
    expect(picks).toHaveLength(3);
    expect(picks.filter((s) => s === slug(6) || s === slug(7))).toHaveLength(1);
  });
  it('cannot resurrect unavailable titles or slugs from history', () => {
    rememberLibraryPage({ slug: a.slug, visibility: 'public' }, 2, 5);
    const picks = libraryPicks([b, c], libraryReads());
    expect(picks.some((p) => p.resumePage || p.reason.startsWith('Because you'))).toBe(false);
    expect(JSON.stringify(picks)).not.toContain(a.slug);
    expect(libraryPicks([], libraryReads())).toEqual([]);
  });
});
