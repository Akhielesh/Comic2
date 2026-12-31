// The Library beyond its first page (docs/features/public-library.md § All comics, § See all): what loading more does to
// the cards and the focus, how a topic and a search come and go without asking again, what may be counted, and what the
// Kids-friendly filter, a withdrawn comic and today's own catalogue do to the page.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FormFactorProvider, formFactorFor } from './comicstudio/mobile/useFormFactor';
import { forgetBootEntry, noteBootEntry } from '../services/bootEntry';
import { rememberLibraryPage } from '../services/libraryDiscovery';
import { layoutKey } from '../services/libraryLayout';
import { fakeSupabase } from '../services/projectRows.testkit';
import { comic, everyOriginal, gridTitles, headings, listingRequests, openArrange, originals, setRows, shelf, slugOf, titlesIn, WAIT } from './publicGallery.testkit';

const originalsRpc = vi.hoisted(() => vi.fn());
vi.mock('../services/supabase', async () => ({ supabase: { ...(await import('../services/projectRows.testkit')).fakeSupabase.client, rpc: originalsRpc } }));
vi.mock('../services/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/db')>()),
  getImageUrl: vi.fn(async () => undefined),
  getProjectLikeMap: vi.fn(async () => ({})),
  toggleProjectLike: vi.fn(async () => ({ liked: true }))
}));
vi.mock('../services/libraryReadingSync', () => ({ readingSettings: vi.fn(async () => ({ enabled: false, epoch: null, reads: [] })) }));
const viewer = vi.hoisted(() => ({ id: null as string | null, loading: false }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: viewer.id ? { id: viewer.id } : null, loading: viewer.loading }) }));

const { PublicGallery } = await import('./PublicGallery');

const page = (props: Partial<React.ComponentProps<typeof PublicGallery>> = {}) => <PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} {...props} />;
const show = (props: Partial<React.ComponentProps<typeof PublicGallery>> = {}) => render(page(props));
const arranged = (layout: Record<string, unknown>) => localStorage.setItem(layoutKey(null), JSON.stringify(layout));
const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const ALL_FIRST = ['all', 'reading', 'featured', 'picks', 'soon', 'series', 'new', 'originals', 'kids', 'styles', 'samples'];
/** `count` comics; every one whose number `manga` accepts is in that style, every other one in Noir ink or Webtoon. */
const rowsOf = (count: number, manga: (n: number) => boolean = (n) => n % 5 === 0) =>
  setRows(Array.from({ length: count }, (_, n) => comic(n, { styleCategory: manga(n) ? 'Manga' : n % 2 ? 'Noir ink' : 'Webtoon' })));
const loadMore = () => screen.getByRole('button', { name: 'Load more comics' });
const status = () => screen.getAllByRole('status').map((el) => el.textContent).join(' ');
const linkOf = (name: string) => within(document.querySelector<HTMLElement>('.library-community')!).getByRole('link', { name: new RegExp(`^(Read|Continue) ${name}`) });
const kidsButton = () => screen.getByRole('button', { name: /Kids-friendly \(G\/PG\)/ });
/** The page load begins on an entry that says it shows `topic`; App has gone back over that entry since. */
const bootOn = (topic: unknown) => {
  window.history.replaceState({ idx: 0, libraryTopic: topic }, '');
  noteBootEntry();
  window.history.replaceState({ idx: 0 }, '');
};
const covers = (region: HTMLElement) => Array.from(region.querySelectorAll('a')).map((a) => a.getAttribute('href'));

// The two panels the page brings in when they are opened: compiled before the first test, so a test's wait is for the
// page and never for a busy machine's compiler.
beforeAll(async () => {
  await Promise.all([import('./comicstudio/style/UseLookSheet'), import('./comicstudio/library/LibraryArrange')]);
}, 60_000);

beforeEach(() => {
  viewer.id = null;
  viewer.loading = false;
  forgetBootEntry();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/?view=gallery');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  fakeSupabase.reset();
  originalsRpc.mockReset().mockResolvedValue({ data: originals, error: null });
  rowsOf(60);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('Load more comics', { timeout: 20000 }, () => {
  it('with finished comics hidden, the number is "so far" until every comic is here', async () => {
    // Two of the 60 are finished: one is among the 48 that come first, one is not here yet.
    arranged({ hideFinished: true });
    for (const n of [3, 50]) rememberLibraryPage({ slug: slugOf(n), visibility: 'public' }, 12, 12);
    show();
    await shelf('Studio Originals');
    expect(status()).toContain('51 comics so far. 1 you have finished is hidden.');
    fireEvent.click(loadMore());
    await waitFor(() => expect(status()).toContain('62 comics. 2 you have finished are hidden.'), WAIT);
  });

  it('adds the next comics after the ones here, with a liked style too, and the focus goes to the first of them', async () => {
    arranged({ styles: ['Manga'] });
    show();
    await shelf('Studio Originals');
    const before = gridTitles();
    expect(before.slice(0, 3)).toEqual(['Story 000', 'Story 005', 'Story 010']);
    loadMore().focus();
    fireEvent.click(loadMore());
    await waitFor(() => expect(gridTitles()).toHaveLength(64), WAIT);
    expect(gridTitles().slice(0, before.length)).toEqual(before);
    // The liked style comes first among the ones that came, not above the reader.
    expect(gridTitles().slice(before.length, before.length + 2)).toEqual(['Story 050', 'Story 055']);
    await waitFor(() => expect(linkOf('Story 050')).toHaveFocus(), WAIT);
  });

  it('goes to the next card shown when the first of them is a finished comic that is hidden', async () => {
    arranged({ hideFinished: true });
    rememberLibraryPage({ slug: slugOf(48), visibility: 'public' }, 12, 12);
    show();
    await shelf('Studio Originals');
    fireEvent.click(loadMore());
    await waitFor(() => expect(linkOf('Story 049')).toHaveFocus(), WAIT);
    expect(screen.queryByRole('link', { name: 'Read Story 048' })).toBeNull();
  });

  it('that brings nothing this view shows says so and keeps the focus; at the end it is on the last card', async () => {
    rowsOf(110, (n) => n < 3);
    show();
    fireEvent.click(within(await shelf('Browse by style')).getByRole('button', { name: /^Manga/ }));
    await screen.findByRole('heading', { level: 2, name: 'Manga' });
    expect(status()).toContain('3 comics so far');
    loadMore().focus();
    fireEvent.click(loadMore());
    await waitFor(() => expect(status()).toContain('The comics that just loaded are not ones to show here, and there are more to load'), WAIT);
    expect(loadMore()).toHaveFocus();
    fireEvent.click(loadMore());
    await waitFor(() => expect(screen.queryByRole('button', { name: /Load/ })).toBeNull(), WAIT);
    await waitFor(() => expect(status()).toContain('3 comics. The comics that just loaded are not ones to show here'), WAIT);
    expect(linkOf('Story 002')).toHaveFocus();
  });

  it('leaves the focus where somebody has gone meanwhile', async () => {
    show();
    await shelf('Studio Originals');
    fireEvent.click(loadMore());
    const field = screen.getByRole('searchbox');
    field.focus();
    await waitFor(() => expect(gridTitles()).toHaveLength(64), WAIT);
    expect(field).toHaveFocus();
  });

  it('and a new sort change no shelf above the reader', async () => {
    show();
    const rows = ['Studio Originals', 'Browse by style', 'Manga', 'Noir ink'];
    await shelf('Manga');
    const before = await Promise.all(rows.map(async (name) => covers(await shelf(name))));
    const featured = headings()[0];
    fireEvent.click(loadMore());
    await waitFor(() => expect(gridTitles()).toHaveLength(64), WAIT);
    fireEvent.click(screen.getByRole('radio', { name: 'Recent' }));
    await waitFor(() => expect(gridTitles()[0]).toBe('Story 059'), WAIT);
    expect(await Promise.all(rows.map(async (name) => covers(await shelf(name))))).toEqual(before);
    expect(headings()[0]).toBe(featured);
  });
});

describe('a topic', { timeout: 20000 }, () => {
  it('asks for nothing, and Back to Library has every page that was loaded and the control that opened it', async () => {
    arranged({ order: ALL_FIRST });
    show();
    await shelf('Browse by style');
    fireEvent.click(loadMore());
    await waitFor(() => expect(gridTitles()).toHaveLength(64), WAIT);
    const asked = listingRequests().length;
    const tile = within(await shelf('Browse by style')).getByRole('button', { name: /^Manga/ });
    tile.focus();
    fireEvent.click(tile);
    expect(await screen.findByRole('heading', { level: 2, name: 'Manga' })).toHaveFocus();
    expect(gridTitles()).toHaveLength(12);
    expect(status()).toContain('12 comics');
    fireEvent.click(screen.getByRole('button', { name: 'Back to Library' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Browse by style' })).getByRole('button', { name: /^Manga/ })).toHaveFocus(), WAIT);
    expect(gridTitles()).toHaveLength(64);
    expect(listingRequests()).toHaveLength(asked);
  });

  it('is only counted once every comic is here', async () => {
    show();
    const tile = within(await shelf('Browse by style')).getByRole('button', { name: /^Manga/ });
    expect(tile).toHaveTextContent('Manga');
    expect(tile).not.toHaveTextContent(/comic/);
    fireEvent.click(tile);
    await screen.findByRole('heading', { level: 2, name: 'Manga' });
    expect(status()).toContain('10 comics so far');
    fireEvent.click(loadMore());
    await waitFor(() => expect(gridTitles()).toHaveLength(12), WAIT);
    expect(status()).toMatch(/12 comics(?! so far)/);
    expect(screen.queryByRole('button', { name: /Load more/ })).toBeNull();
  });

  it('has the comics its tile counted whatever the grid is sorted by', async () => {
    arranged({ styles: ['Webtoon'] });
    show();
    await shelf('Browse by style');
    fireEvent.click(screen.getByRole('radio', { name: 'Recent' }));
    await waitFor(() => expect(gridTitles()[0]).toMatch(/^Story 05/), WAIT);
    // The newest page holds none of the oldest comics; the style's own page still begins with them.
    fireEvent.click(within(await shelf('Browse by style')).getByRole('button', { name: /^Manga/ }));
    await screen.findByRole('heading', { level: 2, name: 'Manga' });
    expect(gridTitles().slice(0, 2)).toEqual(['Story 000', 'Story 005']);
    expect(gridTitles()).toHaveLength(12);
  });

  it('Kids-friendly, in a Library of more than one page, asks for its own and gives the page back after', async () => {
    setRows(Array.from({ length: 60 }, (_, n) => comic(n, {}, n % 2 ? { content_rating: 'PG-13' } : {})));
    originalsRpc.mockResolvedValue({ data: [], error: null });
    show();
    const row = await shelf('Kids-friendly');
    const asked = listingRequests().length;
    const all = within(row).getByRole('button', { name: 'See all Kids-friendly' });
    all.focus();
    fireEvent.click(all);
    await waitFor(() => expect(gridTitles()).toHaveLength(30), WAIT);
    expect(listingRequests()).toHaveLength(asked + 1);
    expect(listingRequests().at(-1)!.filters).toContain('content_rating=in.(G,PG)');
    expect(status()).toMatch(/30 comics(?! so far)/);
    fireEvent.click(screen.getByRole('button', { name: 'Back to Library' }));
    await waitFor(() => expect(gridTitles()).toHaveLength(48), WAIT);
    expect(listingRequests()).toHaveLength(asked + 1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'See all Kids-friendly' })).toHaveFocus(), WAIT);
  });

  it('New comics is a shelf only when the newest are surely here, and See all goes on in its order', async () => {
    const first = show();
    await shelf('Studio Originals');
    expect(screen.queryByRole('region', { name: 'New comics' })).toBeNull();
    first.unmount();
    // The day a comic came out, which is not the day its row was made.
    setRows(Array.from({ length: 16 }, (_, n) => comic(n, { publishedAt: Date.UTC(2026, 10, 1) + ((n * 7) % 16) * 3_600_000 })));
    show();
    const row = await shelf('New comics');
    const newest = titlesIn(row);
    fireEvent.click(within(row).getByRole('button', { name: 'See all New comics' }));
    await screen.findByRole('heading', { level: 2, name: 'New comics' });
    expect(gridTitles()).toHaveLength(16);
    expect(gridTitles().slice(0, newest.length)).toEqual(newest);
  });

  it('opens again when the page began on its history entry, and keeps itself there', async () => {
    bootOn({ kind: 'style', style: 'Manga' });
    // As in the app: something the page waits for is still on its way, so React throws its first render away.
    let ready = () => undefined as void;
    const Later = React.lazy(() => new Promise<{ default: () => null }>((resolve) => { ready = () => resolve({ default: () => null }); }));
    render(<React.Suspense fallback={<p>One moment</p>}>{page()}<Later /></React.Suspense>);
    expect(screen.getByText('One moment')).toBeInTheDocument();
    await act(async () => ready());
    expect(await screen.findByRole('heading', { level: 2, name: 'Manga' }, WAIT)).toBeInTheDocument();
    await waitFor(() => expect(gridTitles()).toHaveLength(10), WAIT);
    expect(window.history.state).toMatchObject({ libraryTopic: { kind: 'style', style: 'Manga' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back to Library' }));
    await shelf('Browse by style');
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toHaveFocus(), WAIT);
    // Once only: the next time the Library opens, it opens as the Library.
    cleanup();
    show();
    await shelf('Browse by style');
  });

  it('an entry that names nothing the page has is the Library', async () => {
    bootOn({ kind: 'style', style: 'My cousin’s crayons' });
    show();
    await shelf('Studio Originals');
    expect(screen.getByRole('heading', { level: 2, name: 'All comics' })).toBeInTheDocument();
  });
});

describe('a search', { timeout: 20000 }, () => {
  it('finds comics by their style, counts them, and offers the style’s own page', async () => {
    originalsRpc.mockResolvedValue({ data: [], error: null });
    setRows(Array.from({ length: 12 }, (_, n) => comic(n, { styleCategory: n < 3 ? 'Manga' : n < 6 ? 'Noir ink' : 'Webtoon' }, n === 11 ? { name: 'My first manga' } : {})));
    show();
    await shelf('Browse by style');
    const field = screen.getByRole('searchbox', { name: 'Search titles and art styles' });
    fireEvent.change(field, { target: { value: 'manga' } });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(gridTitles()).toEqual(['My first manga', 'Story 000', 'Story 001', 'Story 002']), WAIT);
    expect(status()).toContain('4 comics for “manga”');
    fireEvent.click(screen.getByRole('button', { name: 'See every Manga comic' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Manga' })).toHaveFocus();
    expect(gridTitles()).toEqual(['Story 000', 'Story 001', 'Story 002']);
    expect(field).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Back to Library' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toHaveFocus(), WAIT);
  });

  it('promises titles alone while no comic here names a style', async () => {
    originalsRpc.mockResolvedValue({ data: [], error: null });
    setRows(Array.from({ length: 12 }, (_, n) => comic(n)));
    show();
    expect(await screen.findByRole('searchbox', { name: 'Search comic titles' }, WAIT)).toBeInTheDocument();
  });
});

describe('Kids-friendly', { timeout: 20000 }, () => {
  /** Two comics to a style for each rating: 0 to 23, the odd ones rated PG-13. */
  const mixed = () => setRows(Array.from({ length: 24 }, (_, n) => comic(n, { styleCategory: ['Manga', 'Noir ink', 'Webtoon'][Math.floor(n / 8)] }, n % 2 ? { content_rating: 'PG-13' } : {})));
  const teen = (titles: (string | null)[]) => titles.filter((title) => /^Story \d+$/.test(title ?? '') && Number(title!.slice(6)) % 2 === 1);

  it('covers Continue reading, For you, the style shelves and a style’s page', async () => {
    mixed();
    rememberLibraryPage({ slug: slugOf(1), visibility: 'public' }, 3, 12);
    rememberLibraryPage({ slug: slugOf(2), visibility: 'public' }, 4, 12);
    show();
    expect(titlesIn(await shelf('Continue reading'))).toEqual(expect.arrayContaining(['Story 001', 'Story 002']));
    expect(teen(titlesIn(await shelf('Manga')))).not.toEqual([]);
    fireEvent.click(kidsButton());
    await waitFor(() => expect(titlesIn(screen.getByRole('region', { name: 'Continue reading' }))).toEqual(['Story 002']), WAIT);
    await waitFor(() => expect(teen(gridTitles())).toEqual([]), WAIT);
    const page = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(teen(page)).toEqual([]);
    // Nor does a reason name a comic the filter leaves out.
    expect(document.body.textContent).not.toContain('Story 001');
    fireEvent.click(within(await shelf('Browse by style')).getByRole('button', { name: /^Manga/ }));
    await screen.findByRole('heading', { level: 2, name: 'Manga' });
    expect(gridTitles()).toEqual(['Story 000', 'Story 002', 'Story 004', 'Story 006']);
  });

  it('covers the comic somebody chose to feature, with its saved place', async () => {
    mixed();
    arranged({ featured: { mode: 'mine', slug: slugOf(3) } });
    rememberLibraryPage({ slug: slugOf(3), visibility: 'public' }, 5, 12);
    show();
    await shelf('Continue reading');
    expect(headings()[0]).toBe('Story 003');
    fireEvent.click(kidsButton());
    await waitFor(() => expect(headings()[0]).not.toBe('Story 003'), WAIT);
    await waitFor(() => expect(screen.queryByText('Story 003')).toBeNull(), WAIT);
    fireEvent.click(kidsButton());
    await waitFor(() => expect(headings()[0]).toBe('Story 003'), WAIT);
  });

  it('that was arranged stays when the filters are cleared, and one put on by hand goes', async () => {
    arranged({ kids: true });
    const first = show();
    await shelf('Studio Originals');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Story 00' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }, WAIT));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(kidsButton()).toHaveAttribute('aria-pressed', 'true');
    expect(kidsButton()).toHaveFocus();
    first.unmount();
    localStorage.clear();
    show();
    await shelf('Studio Originals');
    fireEvent.click(kidsButton());
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(kidsButton()).toHaveAttribute('aria-pressed', 'false');
  });

  it('stays on when the account changes, and an account’s own arrangement still turns it on', async () => {
    localStorage.setItem(layoutKey('member-a'), JSON.stringify({ kids: true }));
    viewer.id = 'member-a';
    const shown = show();
    await shelf('Studio Originals');
    expect(kidsButton()).toHaveAttribute('aria-pressed', 'true');
    viewer.id = null;
    shown.rerender(page());
    await shelf('Studio Originals');
    expect(kidsButton()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(kidsButton());
    expect(kidsButton()).toHaveAttribute('aria-pressed', 'false');
    viewer.id = 'member-a';
    shown.rerender(page());
    await shelf('Studio Originals');
    expect(kidsButton()).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('a comic that has been withdrawn', { timeout: 20000 }, () => {
  it('leaves Continue reading when the browser brings the page back, whatever the grid is sorted by', async () => {
    rememberLibraryPage({ slug: slugOf(55), visibility: 'public' }, 3, 12);
    show();
    expect(titlesIn(await shelf('Continue reading'))).toEqual(['Story 055']);
    fireEvent.click(screen.getByRole('radio', { name: 'Recent' }));
    await waitFor(() => expect(gridTitles()[0]).toBe('Story 059'), WAIT);
    fakeSupabase.state.tables.projects[55].is_forced_private = true;
    act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Continue reading' })).toBeNull(), WAIT);
    await waitFor(() => expect(screen.queryByText('Story 055')).toBeNull(), WAIT);
  });
});

describe('finished comics that are hidden', { timeout: 20000 }, () => {
  it('still give a pick its reason', async () => {
    originalsRpc.mockResolvedValue({ data: [], error: null });
    setRows(Array.from({ length: 16 }, (_, n) => comic(n, { styleCategory: 'Manga', overview: n < 4 ? 'A lighthouse keeper and a stormy harbor full of ships.' : 'Something else happens in town.' })));
    rememberLibraryPage({ slug: slugOf(1), visibility: 'public' }, 12, 12);
    const first = show();
    expect(await shelf('For you')).toHaveTextContent('Because you read “Story 001”');
    first.unmount();
    arranged({ hideFinished: true });
    show();
    expect(await shelf('For you')).toHaveTextContent('Because you read “Story 001”');
    expect(screen.queryByRole('link', { name: /Story 001/ })).toBeNull();
  });
});

describe('a small Library', { timeout: 20000 }, () => {
  it('has its picks at the head of the grid, unless For you is switched off', async () => {
    originalsRpc.mockResolvedValue({ data: [], error: null });
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 10, 3, 9));
    setRows(Array.from({ length: 7 }, (_, n) => comic(n)));
    show();
    await waitFor(() => expect(gridTitles()).toHaveLength(7), WAIT);
    const before = gridTitles();
    const panel = await openArrange();
    // For you is on the page, as the grid's first cards: Arrange does not call it empty.
    const row = panel.getByRole('switch', { name: 'Show For you' });
    expect(row.closest('li')).not.toHaveTextContent('Nothing to show right now');
    fireEvent.click(row);
    // Then the listing's own order, with the featured comic, which is above already, at its end.
    const after = gridTitles();
    expect(after).not.toEqual(before);
    expect(after).toEqual([...after.slice(0, -1).sort(), headings()[0]]);
  });

  it('says how many comics its rows have to hold', async () => {
    originalsRpc.mockResolvedValue({ data: [], error: null });
    setRows(Array.from({ length: 7 }, (_, n) => comic(n)));
    show();
    await waitFor(() => expect(gridTitles()).toHaveLength(7), WAIT);
    expect(document.querySelector('.library-grid')).toHaveAttribute('data-count', '7');
  });
});

describe('today’s Library, mostly Studio Originals', { timeout: 20000 }, () => {
  const rowsAbove = () => Array.from(document.querySelectorAll('[data-library-section]:not([data-library-section="all"], [data-library-section="styles"]) :is(h2.library-featured-title, h3)')).map((h) => h.textContent);

  it.each([[0], [3]])('nine Originals and %i more: no shelf repeats them, and the grid begins with the ones not yet seen', async (members) => {
    originalsRpc.mockResolvedValue({ data: everyOriginal, error: null });
    setRows(Array.from({ length: members }, (_, n) => comic(n)));
    show();
    await shelf('For you');
    await waitFor(() => expect(gridTitles()).toHaveLength(9 + members), WAIT);
    expect(headings()).not.toContain('Studio Originals');
    expect(headings()).not.toContain('Kids-friendly');
    const seen = [headings()[0], ...rowsAbove()];
    const unseen = gridTitles().filter((title) => !seen.includes(title));
    expect(unseen.length).toBeGreaterThan(0);
    expect(gridTitles().slice(0, unseen.length)).toEqual(unseen);
    // Nothing on the page stands in the grid twice.
    expect(new Set(gridTitles()).size).toBe(9 + members);
  });
});

describe('Arrange on a phone', { timeout: 20000 }, () => {
  /** The sections scrolled to, in order. */
  const watch = () => {
    const shown: string[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: HTMLElement) { if (this.dataset.librarySection) shown.push(this.dataset.librarySection); };
    return { shown, stop: () => { Element.prototype.scrollIntoView = before; } };
  };

  it('brings what a change did into sight above the sheet, and on a desktop leaves the page where it is', async () => {
    const at = watch();
    try {
      const phone = render(<FormFactorProvider value={PHONE}>{page()}</FormFactorProvider>);
      await shelf('Studio Originals');
      const panel = await openArrange();
      fireEvent.click(panel.getByRole('button', { name: 'Move Studio Originals up' }));
      await waitFor(() => expect(at.shown).toEqual(['originals']));
      // One that went away: the section that has taken its place.
      fireEvent.click(panel.getByRole('switch', { name: 'Show Studio Originals' }));
      await waitFor(() => expect(at.shown).toHaveLength(2));
      expect(at.shown[1]).not.toBe('originals');
      // A cover size: from the first shelf, under the featured comic.
      fireEvent.click(panel.getByRole('radio', { name: 'Large' }));
      await waitFor(() => expect(at.shown).toHaveLength(3));
      expect(at.shown[2]).toBe('picks');
      phone.unmount();
      at.shown.length = 0;
      show();
      await shelf('For you');
      fireEvent.click((await openArrange()).getByRole('radio', { name: 'Small' }));
      await act(async () => { await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }); });
      expect(at.shown).toEqual([]);
    } finally {
      at.stop();
    }
  });
});

describe('an End card’s “Use this look”', { timeout: 20000 }, () => {
  it('for a finished comic that is hidden opens its sheet all the same, and closing it leaves the focus on the page', async () => {
    viewer.id = 'reader';
    localStorage.setItem(layoutKey('reader'), JSON.stringify({ hideFinished: true }));
    rememberLibraryPage({ slug: everyOriginal[0].slug, visibility: 'public' }, 15, 15);
    window.history.replaceState({}, '', `/?view=gallery&uselook=${everyOriginal[0].slug}`);
    show({ onUseLookIn: vi.fn(), myComics: [] as never });
    await screen.findByRole('dialog', { name: `Use the look of ${everyOriginal[0].title}` }, WAIT);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.querySelector('[data-comics-library]')).toContainElement(document.activeElement as HTMLElement);
  });
});

describe('with a keyboard', { timeout: 20000 }, () => {
  it('the first stop on the page goes past the shelves to All comics', async () => {
    show();
    await shelf('Studio Originals');
    const skip = screen.getByRole('link', { name: 'Skip to All comics' });
    expect(document.querySelector('.library-content')!.querySelector('a[href], button, input')).toBe(skip);
    fireEvent.click(skip);
    expect(screen.getByRole('heading', { level: 2, name: 'All comics' })).toHaveFocus();
    fireEvent.click(within(await shelf('Browse by style')).getByRole('button', { name: /^Manga/ }));
    await screen.findByRole('heading', { level: 2, name: 'Manga' });
    expect(screen.queryByRole('link', { name: 'Skip to All comics' })).toBeNull();
  });
});
