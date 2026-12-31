// Public Library (sharing.md §5.5, services/publicListing.ts): only current Comic Studio publications are
// listed, each opening its read-only share link /c/<slug> with the public cover and the publish gate's rating;
// older comics are not listed (nor counted). A small Library shows its comics without search, sort or filters;
// "Kids-friendly (G/PG)" keeps only G and PG comics once the Library is big enough to need it.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { libraryReads, rememberLibraryPage } from '../services/libraryDiscovery';
import { columnsRead, fakeSupabase, jsonBytes, projectRow } from '../services/projectRows.testkit';

const SLUG = 'AbCdEfGhIjKlMnOpQ';
const KEY = 'A'.repeat(22);
/** The public projects table the gallery reads (the fake applies the select, filters, order and range). */
const rows = {
  get value() {
    return fakeSupabase.state.tables.projects;
  },
  set value(next: Record<string, unknown>[]) {
    fakeSupabase.state.tables.projects = next;
  }
};

const originalsRpc = vi.hoisted(() => vi.fn());
vi.mock('../services/supabase', async () => ({ supabase: { ...(await import('../services/projectRows.testkit')).fakeSupabase.client, rpc: originalsRpc } }));
vi.mock('../services/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/db')>()),
  getImageUrl: vi.fn(async () => undefined),
  getProjectLikeMap: vi.fn(async () => ({})),
  toggleProjectLike: vi.fn(async () => ({ liked: true }))
}));
const settings = vi.hoisted(() => vi.fn());
vi.mock('../services/libraryReadingSync', () => ({ readingSettings: settings }));
const viewer = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: viewer.id ? {id:viewer.id} : null, loading:false }) }));
// LAY-5: composed pages are read once per signed-in reader (fetchCaps); off unless a test turns them on.
const fetchCaps = vi.hoisted(() => vi.fn(async (_id: string) => ({ composedPages: false }) as unknown));
vi.mock('./comicstudio/studioApi', async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), fetchCaps }));
// The first picture a card would try, plus the ones it would walk to when that fails (LibraryArt.test.tsx has the real one).
vi.mock('./comicstudio/library/LibraryArt', () => ({
  LibraryArt: ({ sources, whole }: { sources: readonly (string | undefined)[]; whole?: boolean }) => (
    <img src={sources[0]} alt="" className={whole ? 'object-contain' : 'object-cover'} data-fallbacks={sources.slice(1).join(' ')} />
  )
}));

const { PublicGallery, shareSlugOf, publicCoverUrl, isKidsFriendly, LIBRARY_TOOLS_MIN } = await import('./PublicGallery');
const db = await import('../services/db');

/** A listed comic: a published current-studio comic with a well-formed slug and a gate rating. */
const listed = (index: number, name: string, extra: Record<string, unknown> = {}) =>
  row(`comic-${String(index).padStart(3, '0')}`, name, { studioVersion: 4, shareSlug: `Slug${String(index).padStart(13, '0')}` }, { content_rating: 'PG', likes_count: 1, ...extra });
const manyRows = (count: number) => Array.from({ length: count }, (_, index) => listed(index, `Story ${String(index).padStart(3, '0')}`));
// PUB-5: the last clause keeps a comic scheduled for later off every list until its time.
const LISTING_FILTERS = ['is_public=eq.true', 'is_forced_private=not.is.true', 'state->>studioVersion=eq.4', 'state->>shareSlug=not.is.null', 'content_rating=in.(G,PG,PG-13)', expect.stringMatching(/^or=\(state->>releaseAt\.is\.null,state->>releaseAt\.lte\.\d{13}\)$/)];
const WAIT = { timeout: 5000 };
/** All comics (or what a search left of it): the one place that has a full card for every comic, whatever the shelves show. */
const grid = () => within(screen.getByRole('region', { name: /^(All comics|Search results)$/ }));
const findCard = (name: string | RegExp) => waitFor(() => grid().getByRole('link', { name }), WAIT);
const queryCard = (name: string | RegExp) => grid().queryByRole('link', { name });
const findTitle = (name: string) => waitFor(() => grid().getByText(name), WAIT);
/** The reading progress controls: the menu on Continue reading or, while that row is not on the page, in Arrange. */
const openSettings = async () => {
  const menu = screen.queryByRole('button', { name: 'Reading progress' });
  if (menu) { fireEvent.click(menu); await screen.findByRole('dialog', { name: 'Reading progress' }, WAIT); return; }
  fireEvent.click(screen.getByRole('button', { name: 'Arrange' }));
  await screen.findByRole('dialog', { name: 'Arrange this page' }, WAIT);
};
/** An Original's one line of facts. */
const metaOf = (card: HTMLElement) => card.querySelector('.library-original-meta')?.textContent;
const submitSearch = (value: string) => {
  fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
  fireEvent.submit(screen.getByRole('search'));
};

const row = (id: string, name: string, state: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  user_id: 'u1',
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-02T00:00:00Z',
  is_public: true,
  state: { panels: [], styleVariants: [], ...state },
  ...extra
});

beforeEach(() => {
  viewer.id = null;
  vi.mocked(db.getProjectLikeMap).mockResolvedValue({});
  originalsRpc.mockReset().mockResolvedValue({ data: [], error: null });
  settings.mockReset().mockResolvedValue({ enabled: false, epoch: null, reads: [] });
  localStorage.clear(); sessionStorage.clear();
  window.history.replaceState({}, '', '/?view=gallery');
  fakeSupabase.reset();
  fakeSupabase.state.tables.profiles = [{ id: 'u1', username: 'mira' }];
  rows.value = [
    row('v4-1', 'The Lake', { studioVersion: 4, shareSlug: SLUG, publicCover: `pub/${KEY}/cover-1080.webp` }, { content_rating: 'PG' }),
    row('v4-2', 'Night Raid', { studioVersion: 4, shareSlug: 'BbCdEfGhIjKlMnOpQ' }, { content_rating: 'PG-13' }),
    row('classic-1', 'Old Classic', { coverImageUrl: 'https://cdn.test/classic.png' })
  ];
});
afterEach(() => vi.clearAllMocks());

describe('PublicGallery helpers', () => {
  it('reads the share slug only from v4 rows with a well-formed slug', () => {
    expect(shareSlugOf({ id: 'a', name: 'a', createdAt: 0, updatedAt: 0, state: { studioVersion: 4, shareSlug: SLUG } } as never)).toBe(SLUG);
    expect(shareSlugOf({ id: 'a', name: 'a', createdAt: 0, updatedAt: 0, state: { studioVersion: 4, shareSlug: 'short' } } as never)).toBeUndefined();
    expect(shareSlugOf({ id: 'a', name: 'a', createdAt: 0, updatedAt: 0, state: { shareSlug: SLUG } } as never)).toBeUndefined();
  });

  it('builds the public cover URL only for an opaque pub/ path', () => {
    const p = (publicCover: unknown) => ({ id: 'a', name: 'a', createdAt: 0, updatedAt: 0, state: { studioVersion: 4, publicCover } }) as never;
    expect(publicCoverUrl(p(`pub/${KEY}/cover.webp`))).toBe(`https://sb.test/storage/v1/object/public/comic-assets/pub/${KEY}/cover.webp`);
    expect(publicCoverUrl(p('u/user/p/proj/cover.png'))).toBeUndefined();
    expect(publicCoverUrl(p(`pub/${KEY}/../secret.png`))).toBeUndefined();
    expect(publicCoverUrl(p(42))).toBeUndefined();
  });

  it('counts only G and PG as kids-friendly', () => {
    expect(isKidsFriendly('G')).toBe(true);
    expect(isKidsFriendly('PG')).toBe(true);
    expect(isKidsFriendly('PG-13')).toBe(false);
    expect(isKidsFriendly(undefined)).toBe(false);
  });
});

describe('PublicGallery lists only current Comic Studio comics', () => {
  it('links each listed comic to its share page with the public cover and rating; an older comic is not listed', async () => {
    const onReadComic = vi.fn();
    rows.value[1] = { ...rows.value[1], views_count: 12 };
    render(<PublicGallery onReadComic={onReadComic} onBack={() => undefined} />);
    const lake = await screen.findByRole('link', { name: 'Read The Lake' });
    expect(lake).toHaveAttribute('href', `/c/${SLUG}`);
    expect(lake.querySelector('img')?.getAttribute('src')).toBe(`https://sb.test/storage/v1/object/public/comic-assets/pub/${KEY}/cover-1080.webp`);
    expect(screen.getByRole('link', { name: 'Read Night Raid' })).toHaveAttribute('href', `/c/BbCdEfGhIjKlMnOpQ`);
    expect(screen.getByRole('img', { name: 'Rated PG' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Rated PG-13' })).toBeInTheDocument();
    expect(screen.queryByText('Old Classic')).toBeNull();
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(2);
    // A counted read shows; a zero does not.
    expect(screen.getAllByText('Views:')).toHaveLength(1);
    expect(screen.getByText('Views:').parentElement).toHaveTextContent('Views: 12');
    // A plain click follows the share link (a full page the reader owns); the in-app reader is not asked.
    fireEvent.click(lake);
    expect(onReadComic).not.toHaveBeenCalled();
  });

  it('asks the database for listed comics only, with the count, one page at a time', async () => {
    render(<PublicGallery onReadComic={() => undefined} />);
    await screen.findByRole('link', { name: 'Read The Lake' });
    const [query] = fakeSupabase.queriesOn('projects');
    expect(query.filters).toEqual([...LISTING_FILTERS, 'order=likes_count.desc', 'order=id.asc', 'range=0-47']);
    expect(query.count).toBe('exact');
    // The rows that come back are listed ones only: the older comic never leaves the database.
    const shipped = rows.value.filter((r) => r.id !== 'classic-1').map((r) => projectRow(r, query.columns));
    expect(JSON.stringify(shipped)).not.toContain('classic');
  });

  it('drops an older comic the database returned anyway, and does not count it', async () => {
    fakeSupabase.state.ignoredFilterColumns = new Set(['state->>studioVersion', 'state->>shareSlug', 'content_rating']);
    rows.value = [
      ...rows.value,
      // An older comic that copied the studio keys into its own state: the server-set rating is still missing.
      row('copycat', 'Copycat', { studioVersion: 4, shareSlug: 'CbCdEfGhIjKlMnOpQ' })
    ];
    render(<PublicGallery onReadComic={() => undefined} />);
    await screen.findByRole('link', { name: 'Read The Lake' });
    expect(screen.queryByText('Old Classic')).toBeNull();
    expect(screen.queryByText('Copycat')).toBeNull();
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(2);
    expect(screen.getByRole('status')).toHaveTextContent(/^2 comics$/);
  });

  it('never lists a comic held by moderation, even when the database returns it', async () => {
    fakeSupabase.state.ignoredFilterColumns = new Set(['is_forced_private']);
    rows.value = [...rows.value, row('held', 'Held Comic', { studioVersion: 4, shareSlug: 'CbCdEfGhIjKlMnOpQ', publicCover: `pub/${KEY}/cover.webp` }, { content_rating: 'G', is_forced_private: true })];
    render(<PublicGallery onReadComic={() => undefined} />);
    await screen.findByRole('link', { name: 'Read The Lake' });
    expect(screen.queryByRole('link', { name: 'Read Held Comic' })).toBeNull();
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(2);
  });

  it('a listed comic never shows an owner-written cover (first or fallback), and signs no draft', async () => {
    const owner = { coverImageUrl: 'https://evil.test/c.jpg', coverImageId: 'u/u1/p/v4/img/draft.webp', panels: [{ id: 'p', imageUrl: 'https://evil.test/p.jpg' }, { id: 'q', imageId: 'u/u1/p/v4/img/q.webp' }], styleVariants: [{ id: 's', imageUrl: 'https://evil.test/s.jpg' }] };
    rows.value = [
      row('v4-a', 'No Cover Yet', { studioVersion: 4, shareSlug: 'BbCdEfGhIjKlMnOpQ', ...owner }, { content_rating: 'G', cover_image_url: 'https://evil.test/x.jpg' }),
      row('v4-b', 'With Cover', { studioVersion: 4, shareSlug: SLUG, publicCover: `pub/${KEY}/cover-1080.webp`, ...owner }, { content_rating: 'PG', cover_image_url: 'https://evil.test/x.jpg' })
    ];
    render(<PublicGallery onReadComic={() => undefined} />);
    const noCover = await screen.findByRole('link', { name: 'Read No Cover Yet' });
    const withCover = screen.getByRole('link', { name: 'Read With Cover' });
    const seen = [noCover, withCover].map((a) => {
      const img = a.querySelector('img');
      return `${img?.getAttribute('src') ?? ''} ${img?.getAttribute('data-fallbacks') ?? ''}`;
    });
    expect(seen.join(' ')).not.toContain('evil.test');
    expect(withCover.querySelector('img')?.getAttribute('src')).toBe(`https://sb.test/storage/v1/object/public/comic-assets/pub/${KEY}/cover-1080.webp`);
    expect(noCover.querySelector('img')?.getAttribute('src')).toBeNull();
    expect(db.getImageUrl).not.toHaveBeenCalled();
  });

  it('reads cards: no `*`, no bare `state`, no `versions`', async () => {
    rows.value = [listed(1, 'Big', {}), ...rows.value];
    (rows.value[0].state as Record<string, unknown>).versions = Array.from({ length: 5 }, (_, i) => ({ id: `v${i}`, state: { script: 'draft '.repeat(2_000) } }));
    render(<PublicGallery onReadComic={() => undefined} />);
    await screen.findByRole('link', { name: 'Read Big' });
    const [query] = fakeSupabase.queriesOn('projects');
    const items = query.columns.split(',');
    expect(items).not.toContain('*');
    expect(items).not.toContain('state');
    expect(query.columns).not.toMatch(/versions|script/);
    for (const item of items) if (columnsRead(item)[0] === 'state') expect(item).toMatch(/^[A-Za-z]+:state->[A-Za-z]+$/);
    // A card has no use for an owner id, so the listing never asks for one.
    expect(columnsRead(query.columns)).not.toContain('user_id');
    const shipped = rows.value.map((r) => projectRow(r, query.columns));
    expect(shipped.some((r) => 'user_id' in r)).toBe(false);
    expect(JSON.stringify(shipped)).not.toContain('draft draft');
    expect(jsonBytes(shipped)).toBeLessThan(jsonBytes(rows.value) / 10);
  });

  it('the trending fallback keeps the same projection and the listing rule', async () => {
    fakeSupabase.state.failures.push({ when: (q) => q.table === 'projects' && q.filters.includes('order=likes_count.desc'), error: { code: '42703', message: 'no likes_count' } });
    render(<PublicGallery onReadComic={() => undefined} />);
    await screen.findByRole('link', { name: 'Read The Lake' });
    const [failed, fallback] = fakeSupabase.queriesOn('projects');
    expect(fallback.columns).toBe(failed.columns);
    expect(fallback.filters).toEqual([...LISTING_FILTERS, 'order=created_at.desc', 'order=id.asc', 'range=0-47']);
  });
});

describe('a small Library looks deliberate', () => {
  it('one comic: the comic first, then the samples; no search, sort, filter, visible count or sign-in prompt', async () => {
    rows.value = [rows.value[0]];
    const onRequireAuth = vi.fn();
    const { container } = render(<PublicGallery onReadComic={vi.fn()} onBack={vi.fn()} onRequireAuth={onRequireAuth} />);
    await screen.findByRole('link', { name: 'Read The Lake' });
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument();
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('button', { name: /Kids-friendly/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /sign in|log in|back home/i })).toBeNull();
    // The count is still announced to a screen reader, but not shown.
    expect(screen.getByRole('status')).toHaveTextContent(/^1 comic$/);
    expect(screen.getByRole('status')).toHaveClass('sr-only');
    // Real comics come before the two short samples.
    const comics = screen.getByRole('region', { name: 'All comics' });
    const samples = screen.getByRole('region', { name: 'Studio samples' });
    expect(comics.compareDocumentPosition(samples) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A visitor sees likes, but no button that leads to a sign-in page.
    const card = screen.getByTestId('gallery-card');
    expect(within(card).queryByRole('button')).toBeNull();
    expect(within(card).getByText('Likes:')).toBeInTheDocument();
    // A zero read count is left out (current-studio reads are counted with the publication, not on the row).
    expect(within(card).queryByText('Views:')).toBeNull();
    expect(onRequireAuth).not.toHaveBeenCalled();
    // No maker stand-in ("by user-…") under the title.
    expect(card.textContent).not.toMatch(/\bby\b|user-/);
    expect(container.innerHTML).not.toMatch(/border-black|shadow-comic|font-comic|(?<![\w-])font-display|brand-(?:yellow|blue|red)|bg-slate-50|text-white|orange|#[0-9a-f]{6}\b/i);
  });

  it('one or two comics read as wide cards like the samples (cover, title, date, a read link), never a near-empty row', async () => {
    for (const count of [1, 2]) {
      fakeSupabase.reset();
      rows.value = manyRows(count);
      const view = render(<PublicGallery onReadComic={vi.fn()} />);
      await screen.findByText('Story 000');
      const list = screen.getByRole('list');
      expect(list).toHaveAttribute('data-layout', 'few');
      const cards = screen.getAllByTestId('gallery-card');
      expect(cards).toHaveLength(count);
      for (const card of cards) {
        expect(card).toHaveAttribute('data-layout', 'wide');
        // One link per card, holding the cover and saying where it goes, with the date and likes beside it.
        const link = within(card).getByRole('link', { name: /^Read Story/ });
        expect(link.querySelector('img')).not.toBeNull();
        expect(within(link).getByText('Read comic')).toBeInTheDocument();
        expect(within(card).getByText('Likes:')).toBeInTheDocument();
        expect(within(card).getByText(/\d{4}/)).toBeInTheDocument();
      }
      view.unmount();
    }
  });

  it('three comics or more keep the cover grid', async () => {
    rows.value = manyRows(3);
    render(<PublicGallery onReadComic={vi.fn()} />);
    await screen.findByText('Story 000');
    expect(screen.getByRole('list')).not.toHaveAttribute('data-layout');
    for (const card of screen.getAllByTestId('gallery-card')) expect(card).not.toHaveAttribute('data-layout');
  });

  it('an empty Library shows no comics section, no "0 comics" and no empty shelf: just the samples', async () => {
    rows.value = [rows.value[2]];
    render(<PublicGallery onReadComic={vi.fn()} />);
    await waitFor(() => expect(fakeSupabase.queriesOn('projects')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'All comics' })).toBeNull());
    expect(screen.queryByText(/0 comics/)).toBeNull();
    expect(screen.queryByRole('heading', { level: 3, name: /next story|No matching/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Read The Paper Boat' })).toBeInTheDocument();
  });

  it(`up to the threshold (${6}) the tools stay hidden; above it they appear with the visible count`, async () => {
    expect(LIBRARY_TOOLS_MIN).toBe(6);
    rows.value = manyRows(LIBRARY_TOOLS_MIN);
    const first = render(<PublicGallery onReadComic={vi.fn()} />);
    await screen.findByText('Story 000');
    expect(screen.queryByRole('search')).toBeNull();
    first.unmount();
    fakeSupabase.reset();
    rows.value = manyRows(LIBRARY_TOOLS_MIN + 1);
    render(<PublicGallery onReadComic={vi.fn()} />);
    await screen.findByText('Story 000');
    expect(await screen.findByRole('searchbox', { name: 'Search comic titles' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Sort the Library' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/^7 comics$/);
    expect(screen.getByRole('status')).not.toHaveClass('sr-only');
    // There is no creator search: makers' names are not public.
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

describe('Library discovery and recovery', { timeout: 15000 }, () => {
  it('searches titles beyond the first page and keeps the listing rule on the search', async () => {
    rows.value = manyRows(65);
    render(<PublicGallery onReadComic={vi.fn()} />);
    await findTitle('Story 000');
    expect(grid().queryByText('Story 064')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('65 comics');
    submitSearch('Story 064');
    expect(await findTitle('Story 064')).toBeInTheDocument();
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(1);
    const searched = fakeSupabase.queriesOn('projects').at(-1)!;
    expect(searched.filters).toEqual(expect.arrayContaining([...LISTING_FILTERS, 'name=ilike.%Story 064%', 'range=0-47']));
    expect(screen.getByRole('status')).toHaveTextContent('1 comic for “Story 064”');
  });

  it('loads the next stable page once, preserves existing cards, and focuses its first comic', async () => {
    rows.value = manyRows(65).reverse();
    render(<PublicGallery onReadComic={vi.fn()} />);
    await findTitle('Story 000');
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(48);
    expect(screen.getByText('Showing 48 of 65 comics.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more comics' }));
    const next = (await findTitle('Story 048')).closest('a');
    await waitFor(() => expect(next).toHaveFocus());
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(65);
    expect(screen.queryByRole('button', { name: 'Load more comics' })).toBeNull();
    // The Library's set shelves (PUB-3) ask once after the first page: the next page is the last ranged query.
    const later = fakeSupabase.queriesOn('projects').filter((q) => q.filters.some((f) => f.startsWith('range='))).at(-1)!;
    expect(later.filters).toEqual(expect.arrayContaining([...LISTING_FILTERS, 'order=likes_count.desc', 'order=id.asc', 'range=48-95']));
    expect(later.count).toBeUndefined();
  });

  it('filters kids-friendly comics in the query and on the client', async () => {
    rows.value = [...manyRows(8), listed(90, 'Safe Story', { content_rating: 'G' }), listed(91, 'Older Teen', { content_rating: 'PG-13' })];
    render(<PublicGallery onReadComic={vi.fn()} />);
    await findTitle('Story 000');
    const toggle = await screen.findByRole('button', { name: /Kids-friendly \(G\/PG\)/ });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(await findCard('Read Safe Story')).toBeInTheDocument();
    await waitFor(() => expect(queryCard('Read Older Teen')).toBeNull());
    expect(fakeSupabase.queriesOn('projects').at(-1)?.filters).toContain('content_rating=in.(G,PG)');
  });

  it('says so when no comic is kids-friendly yet, and the tools stay while filtering', async () => {
    rows.value = Array.from({ length: 8 }, (_, i) => listed(i, `Teen ${i}`, { content_rating: 'PG-13' }));
    render(<PublicGallery onReadComic={vi.fn()} />);
    await findTitle('Teen 0');
    fireEvent.click(await screen.findByRole('button', { name: /Kids-friendly/ }));
    expect(await screen.findByText('No kids-friendly comics yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Kids-friendly/ })).toBeInTheDocument();
  });

  it('treats wildcard punctuation as literal text', async () => {
    rows.value = [...manyRows(7), listed(80, '100%_done'), listed(81, '100 percent done')];
    render(<PublicGallery onReadComic={vi.fn()} />);
    await findCard('Read 100%_done');
    submitSearch('%_');
    expect(await findCard('Read 100%_done')).toBeInTheDocument();
    await waitFor(() => expect(queryCard('Read 100 percent done')).toBeNull());
  });

  it('reports a failed first request with retry instead of an empty collection', async () => {
    fakeSupabase.state.failures.push({ when: (q) => q.table === 'projects', error: { code: '503', message: 'Unavailable' } });
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The Library could not be loaded.');
    expect(fakeSupabase.queriesOn('projects')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await findCard('Read The Lake')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('preserves the first page when loading more fails, then retries the same range', async () => {
    rows.value = manyRows(65);
    fakeSupabase.state.failures.push({ when: (q) => q.filters.includes('range=48-95'), error: { code: '503', message: 'Unavailable' } });
    render(<PublicGallery onReadComic={vi.fn()} />);
    await findTitle('Story 000');
    fireEvent.click(screen.getByRole('button', { name: 'Load more comics' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your place is saved.');
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(48);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await findTitle('Story 064');
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(65);
  });

  it('does not replace a newer search with an older slow result', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    fakeSupabase.state.gates.push({ when: (q) => q.filters.includes('name=ilike.%Slow%'), release: gate });
    rows.value = [...manyRows(7), listed(70, 'Slow Story'), listed(71, 'The Lake')];
    render(<PublicGallery onReadComic={vi.fn()} />);
    await findCard('Read The Lake');
    submitSearch('Slow');
    await waitFor(() => expect(fakeSupabase.queriesOn('projects').some((q) => q.filters.includes('name=ilike.%Slow%'))).toBe(true));
    submitSearch('Lake');
    await waitFor(() => expect(queryCard('Read Story 000')).toBeNull());
    await act(async () => { release(); await gate; });
    expect(grid().getByRole('link', { name: 'Read The Lake' })).toBeInTheDocument();
    expect(queryCard('Read Slow Story')).toBeNull();
  });

  it('distinguishes a search with no matches and clears it without leaving the Library', async () => {
    rows.value = manyRows(7);
    render(<PublicGallery onReadComic={vi.fn()} />);
    await findTitle('Story 000');
    submitSearch('Does not exist');
    expect(await screen.findByRole('heading', { name: 'No matching comics.' })).toBeInTheDocument();
    const empty = document.querySelector<HTMLElement>('.library-empty')!;
    fireEvent.click(within(empty).getByRole('button', { name: 'Clear search' }));
    expect(await findTitle('Story 000')).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });
});

describe('Library sample reading', () => {
  it('opens the selected story at a real URL, turns a page and restores focus to its card', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<PublicGallery onReadComic={vi.fn()} />);
    await screen.findByText('The Lake');
    const card = screen.getByRole('link', { name: 'Read The Paper Boat' });
    expect(card).toHaveAttribute('href', '/?view=gallery&sample=paper-boat');
    fireEvent.click(card);
    expect(screen.getByRole('heading', { name: 'The Paper Boat', level: 1 })).toHaveFocus();
    expect(window.location.search).toBe('?view=gallery&sample=paper-boat');
    fireEvent.click(screen.getByRole('button', { name: 'Next sample page' }));
    expect(screen.getAllByRole('status').some((el) => /Page 2 of 2/.test(el.textContent ?? ''))).toBe(true);
    fireEvent.click(screen.getByRole('link', { name: 'Back to Library' }));
    await waitFor(() => expect(card).toHaveFocus());
    expect(window.location.search).toBe('?view=gallery');
    expect(screen.getByRole('link', { name: 'Read The Lake' })).toBeInTheDocument();
  });

  it('restores accepted sample deep links and handles browser navigation back to the shelf', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    window.history.replaceState({}, '', '/?view=gallery&sample=last-tram');
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'The Last Tram', level: 1 })).toHaveFocus();
    act(() => {
      window.history.replaceState({}, '', '/?view=gallery');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const title = screen.getByRole('heading', { name: 'Library', level: 1 });
    await waitFor(() => expect(title).toHaveFocus());
    await screen.findByText('The Lake');
  });

  it('ignores an unknown sample id and keeps the Library usable', async () => {
    window.history.replaceState({}, '', '/?view=gallery&sample=unknown');
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Library', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back to Library' })).toBeNull();
    await screen.findByText('The Lake');
  });
});

describe('Library discovery from real listed publications', () => {
  const seedSlug = 'Slug0000000000001';
  const setLibrary = () => {
    rows.value = Array.from({length:8}, (_,i)=>listed(i, ['Harbor','Star Route','Cold Horizon','Foxtail','Garden Wall','Bookbinder','Sky Pier','Kitchen Table'][i],{user_id:'author-'+i}));
    (rows.value[1].state as Record<string,unknown>).overview = 'An astronomer spots starships in orbit.';
    (rows.value[2].state as Record<string,unknown>).overview = 'Two starships rendezvous in orbit.';
  };
  it('opens a real page deep link, explains its related pick and removes both when history is cleared',async()=>{
    setLibrary();
    rememberLibraryPage({slug:seedSlug,visibility:'public'},3,6);
    render(<PublicGallery onReadComic={vi.fn()}/>);
    const resume = await findCard('Continue Star Route from page 3');
    expect(resume).toHaveAttribute('href','/c/'+seedSlug+'?p=3');
    const recommendation = screen.getByText('Because you read “Star Route”').closest('li')!;
    expect(within(recommendation).getByRole('link',{name:'Read Cold Horizon'})).toHaveAttribute('href','/c/Slug0000000000002');
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(8);
    // The row of its own leads there too, and carries the guest's one control.
    expect(within(screen.getByRole('region',{name:'Continue reading'})).getByRole('link',{name:'Continue Star Route from page 3'})).toHaveAttribute('href','/c/'+seedSlug+'?p=3');
    await openSettings();
    expect(screen.getByText('Reading progress stays in this tab.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Clear reading history'}));
    expect(screen.queryByText('Because you read “Star Route”')).toBeNull();
    expect(libraryReads()).toHaveLength(0);
  });
  it('ranks after a real like, then discards that member’s recommendations when another account opens the library', async()=>{
    setLibrary();viewer.id='member-a';
    const current=render(<PublicGallery onReadComic={vi.fn()}/>);
    fireEvent.click(await screen.findByRole('button',{name:/^Like Star Route/}));
    expect(await screen.findByText('Because you liked “Star Route”')).toBeVisible();
    // No owner id travels with a card: the like finds the owner it notifies itself (services/db.ts).
    expect(db.toggleProjectLike).toHaveBeenCalledWith('comic-001',undefined,'member-a');
    viewer.id='member-b';current.rerender(<PublicGallery onReadComic={vi.fn()}/>);
    await findCard('Read Star Route');
    expect(screen.queryByText('Because you liked “Star Route”')).toBeNull();
  });
  it('checks older reads against current listing rules without exposing a removed or held publication',async()=>{
    rows.value=manyRows(60);
    const older=rows.value[55].state as Record<string,string>;
    const held=rows.value[56].state as Record<string,string>;
    const unlisted=rows.value[57].state as Record<string,string>;
    rows.value[56].is_forced_private=true;
    rows.value[57].is_public=false;
    const gone='Deleted1234567890';
    for (const slug of [older.shareSlug,held.shareSlug,unlisted.shareSlug,gone]) rememberLibraryPage({slug,visibility:'public'},2,8);
    render(<PublicGallery onReadComic={vi.fn()}/>);
    expect(await screen.findByRole('link',{name:'Continue Story 055 from page 2'},WAIT)).toHaveAttribute('href','/c/'+older.shareSlug+'?p=2');
    expect(screen.queryByText('Story 056')).toBeNull();
    expect(screen.queryByText('Story 057')).toBeNull();
    expect(document.body.textContent).not.toContain(gone);
    const historyQuery=fakeSupabase.queriesOn('projects').find(q=>q.filters.some(f=>f.startsWith('state->>shareSlug=in.')));
    expect(historyQuery?.filters).toEqual(expect.arrayContaining(LISTING_FILTERS));
  });
});

describe('member reading sync controls', () => {
  const slug = 'Slug0000000000001';
  const existing = { enabled: true, epoch: 'consent-a', reads: [{ slug, page: 2, lastPage: 5, revision: 2, at: Date.now() }] };

  it('restores signed-in positions from a second device, clears them, and can opt out across devices', async () => {
    viewer.id = 'member-a';
    rows.value = manyRows(8);
    settings.mockImplementation(async (owner, action) => {
      expect(owner).toBe('member-a');
      if (action === 'clear') return { enabled: true, epoch: 'consent-b', reads: [] };
      if (action === 'disable') return { enabled: false, epoch: 'consent-c', reads: [] };
      return existing;
    });
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await findCard('Continue Story 001 from page 2')).toHaveAttribute('href', '/c/'+slug+'?p=2');
    await openSettings();
    expect(screen.getByText('Sync is on')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{ name: 'Clear reading history' }));
    expect(await findCard('Read Story 001')).toBeVisible();
    expect(settings).toHaveBeenCalledWith('member-a','clear','consent-a');
    // Nothing left to continue: the row goes, its menu with it, and the same controls are in Arrange.
    expect(screen.queryByRole('region', { name: 'Continue reading' })).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Arrange' })).toHaveFocus());
    await openSettings();
    fireEvent.click(screen.getByRole('button',{name:'Turn off sync and delete progress'}));
    expect(await screen.findByRole('button',{name:'Sync my reading progress'})).toBeVisible();
    expect(settings).toHaveBeenCalledWith('member-a','disable','consent-b');
    expect(localStorage.length).toBe(0);
  });

  it('does not save member progress before consent or reuse a previous account’s restored positions', async () => {
    rows.value = manyRows(8);
    viewer.id = 'member-a';
    settings.mockImplementation(async (owner,action) => owner === 'member-a' || action === 'enable' ? { ...existing, reads: owner === 'member-a' ? existing.reads : [] } : {enabled:false,epoch:null,reads:[]});
    const result=render(<PublicGallery onReadComic={vi.fn()} />);
    await findCard('Continue Story 001 from page 2');
    viewer.id = 'member-b';
    result.rerender(<PublicGallery onReadComic={vi.fn()}/>);
    expect(screen.queryByRole('link',{name:/Continue Story/})).toBeNull();
    await openSettings();
    await screen.findByRole('button',{name:'Sync my reading progress'});
    expect(settings.mock.calls.filter(c=>c[0]==='member-b' && c[1]!=='get')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button',{name:'Sync my reading progress'}));
    expect(await screen.findByText('Sync is on')).toBeVisible();
    expect(settings).toHaveBeenCalledWith('member-b','enable',null);
  });

  it('revalidates the public catalog after browser Back when a previously listed story has been removed', async () => {
    rows.value = manyRows(8);
    rememberLibraryPage({slug,visibility:'public'},2,5);
    render(<PublicGallery onReadComic={vi.fn()}/>);
    await findCard('Continue Story 001 from page 2');
    rows.value[1].is_forced_private=true;
    act(()=>window.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true})));
    await waitFor(()=>expect(screen.getAllByTestId('gallery-card')).toHaveLength(7));
    expect(screen.queryByText('Story 001')).toBeNull();
  });
});

describe('first-party editions in the public Library', () => {
  const orchard = { slug:'DSOriginalTree001',title:'The Last Orchard on Six',description:'A pear tree aboard an orbital habitat.',
    creator:'DreamStream Studio Originals',rating:'G',pageCount:15,publishedAt:1780000000000,updatedAt:1780000000000,coverPath:`pub/${KEY}/cover-1080.webp` };
  it('opens the independently listed Harbor book while its held predecessor is absent',async()=>{
    const harbor={...orchard,slug:'DSOriginalPort001',title:'The Harbor That Listened',rating:'PG'};
    originalsRpc.mockResolvedValue({data:[orchard,harbor]});
    render(<PublicGallery onReadComic={vi.fn()}/>);
    expect(await screen.findByRole('link',{name:'Read The Harbor That Listened'})).toHaveAttribute('href','/c/DSOriginalPort001');
    expect(screen.queryByRole('link',{name:/When the Tide Clock Stopped/})).toBeNull();
  });
  it('opens Hat Shop and its lettering technique while excluding stale records for held books', async () => {
    const hats = { ...orchard, slug: 'DSOriginalHats001', title: 'Four Letters and a Hat Shop', rating: 'PG' };
    const pip = { ...orchard, slug: 'DSOriginalBubl001', title: 'Pip and the Unsent Bubble' };
    const tide = { ...orchard, slug: 'DSOriginalTide001', title: 'When the Tide Clock Stopped' };
    originalsRpc.mockResolvedValue({ data: [hats, pip, tide, orchard] });
    const useLook = vi.fn();
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={useLook} />);
    expect(await screen.findByRole('link', { name: 'Read Four Letters and a Hat Shop' })).toHaveAttribute('href', '/c/DSOriginalHats001');
    expect(screen.queryByRole('link', { name: /Read Pip|Read When the Tide/ })).toBeNull();
    submitSearch('bubble');
    await waitFor(() => expect(screen.queryByRole('link', { name: /Read The Last Orchard/ })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Start a comic like Four Letters and a Hat Shop' }));
    expect(useLook).toHaveBeenCalledWith(hats.slug);
  });

  it('shows the registered thirty-page manga and omits a truncated landscape edition', async () => {
    const manga = { ...orchard, slug: 'DSOriginalMarg001', title: 'The Girl in the Margin', pageCount: 30 };
    const partial = { ...orchard, slug: 'DSOriginalWest001', title: 'West of the Glass Hills', pageCount: 15 };
    originalsRpc.mockResolvedValue({ data: [manga, partial] });
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await screen.findByRole('link', { name: 'Read The Girl in the Margin' })).toHaveAttribute('href', '/c/DSOriginalMarg001');
    expect(metaOf(screen.getByRole('link', { name: 'Read The Girl in the Margin' }).closest('li')!)).toBe('Studio Original · 30 pages');
    expect(screen.queryByRole('link', { name: 'Read West of the Glass Hills' })).toBeNull();
  });
  it('finds a landscape technique and sends only its public style identifier to the creator', async () => {
    const west = { ...orchard, slug: 'DSOriginalWest001', title: 'West of the Glass Hills', pageCount: 20 };
    const useLook = vi.fn();
    originalsRpc.mockResolvedValue({ data: [orchard, west] });
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={useLook} />);
    const link = await screen.findByRole('link', { name: 'Read West of the Glass Hills' });
    expect(link.querySelector('[data-orientation="landscape"]')).toBeInTheDocument();
    // One 2:3 frame for every card (publicGallery.css): the landscape art sits whole inside it, not in a wider frame.
    expect(link.querySelector('img')).toHaveClass('object-contain');
    expect(screen.getByRole('link', { name: 'Read The Last Orchard on Six' }).querySelector('img')).toHaveClass('object-cover');
    // One line of facts, the technique as a chip, the format only where it is not portrait, and no date.
    const westCard = link.closest('li')!;
    expect(metaOf(westCard)).toBe('Studio Original · 20 pages');
    expect(within(westCard).getByText('Western travel poster')).toHaveClass('library-chip');
    expect(within(westCard).getByText('Landscape')).toHaveClass('library-chip');
    expect(within(westCard).queryByText(/2026/)).toBeNull();
    const orchardCard = screen.getByRole('link', { name: 'Read The Last Orchard on Six' }).closest('li')!;
    expect(within(orchardCard).getByText('Ligne claire')).toHaveClass('library-chip');
    expect(within(orchardCard).queryByText(/Portrait/)).toBeNull();
    submitSearch('LANDSCAPE');
    await waitFor(() => expect(screen.queryByRole('link', { name: /Read The Last Orchard/ })).toBeNull());
    const start = screen.getByRole('button', { name: 'Start a comic like West of the Glass Hills' });
    expect(start.closest('a')).toBeNull();
    fireEvent.click(start);
    expect(useLook).toHaveBeenCalledWith(west.slug);
  });
  it('discovers a live Original, counts it once, and searches it without a member project or likes', async () => {
    viewer.id = 'reader';
    originalsRpc.mockResolvedValue({ data:[orchard,orchard,{...orchard,slug:SLUG},{...orchard,slug:'DSOriginalFox0001',coverPath:'u/owner/private.webp'}] });
    render(<PublicGallery onReadComic={vi.fn()} />);
    const link = await screen.findByRole('link',{name:'Read The Last Orchard on Six'});
    expect(link).toHaveAttribute('href','/c/DSOriginalTree001');
    const card = link.closest('li')!;
    expect(metaOf(card)).toBe('Studio Original · 15 pages');
    expect(within(card).queryByRole('button',{name:/Like/})).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/^3 comics$/);
    submitSearch('ORCHARD');
    await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('1 comic for “ORCHARD”'));
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(1);
    expect(screen.getByRole('link',{name:'Read The Last Orchard on Six'})).toHaveAttribute('href','/c/DSOriginalTree001');
    expect(originalsRpc).toHaveBeenCalledWith('comic_originals_catalog');
  });
  it('revalidates an Original for guest recommendations and removes it if the public catalog withdraws it', async () => {
    rememberLibraryPage({slug:orchard.slug,visibility:'public'},6,15);
    originalsRpc.mockResolvedValue({ data:[orchard] });
    const {unmount}=render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await findCard('Continue The Last Orchard on Six from page 6')).toHaveAttribute('href','/c/DSOriginalTree001?p=6');
    unmount();
    originalsRpc.mockResolvedValue({data:[]});
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await screen.findByRole('link',{name:'Read The Lake'})).toBeVisible();
    expect(screen.queryByRole('link',{name:/Orchard/})).toBeNull();
  });
});

// fx-library: one error when nothing loads, one like record per comic, the search on a 320 px phone, and Continue
// Reading for a member in the Studio Originals.
describe('Library fixes (fx-library)', { timeout: 20000 }, () => {
  // A long page renders slowly on a loaded machine: give each wait room (WAIT) rather than the 1 s default.
  const orchard = { slug:'DSOriginalTree001',title:'The Last Orchard on Six',description:'A pear tree aboard an orbital habitat.',
    creator:'DreamStream Studio Originals',rating:'G',pageCount:15,publishedAt:1780000000000,updatedAt:1780000000000,coverPath:`pub/${KEY}/cover-1080.webp` };

  it('when neither the comics nor the Originals load, it shows one error with one Try again that reloads both', async () => {
    originalsRpc.mockResolvedValueOnce({ data: null, error: { message: 'Unavailable' } }).mockResolvedValue({ data: [orchard], error: null });
    fakeSupabase.state.failures.push({ when: (q) => q.table === 'projects', error: { code: '503', message: 'Unavailable' } });
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await screen.findByRole('alert', {}, WAIT)).toHaveTextContent('The Library could not be loaded.');
    await waitFor(() => expect(originalsRpc).toHaveBeenCalledTimes(1), WAIT);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText('Studio Originals could not be loaded.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try Originals again' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Read The Lake' }, WAIT)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Read The Last Orchard on Six' }, WAIT)).toBeInTheDocument();
    expect(originalsRpc).toHaveBeenCalledTimes(2);
    expect(fakeSupabase.queriesOn('projects').filter((q) => q.filters.includes('range=0-47'))).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('when only the Originals fail, the comics show and the Originals retry is a real button', async () => {
    originalsRpc.mockResolvedValueOnce({ data: null, error: { message: 'Unavailable' } }).mockResolvedValue({ data: [orchard], error: null });
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await screen.findByRole('link', { name: 'Read The Lake' }, WAIT)).toBeInTheDocument();
    expect(await screen.findByText('Studio Originals could not be loaded.', {}, WAIT)).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Try Originals again' });
    expect(retry).toHaveAttribute('data-slot', 'button');
    expect(retry).toHaveAttribute('data-variant', 'outline');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByRole('link', { name: 'Read The Last Orchard on Six' }, WAIT)).toBeInTheDocument();
    expect(screen.queryByText('Studio Originals could not be loaded.')).toBeNull();
  });

  it('an empty listing with only the Originals failing shows the Originals notice alone, never a filter the reader did not use', async () => {
    rows.value = [];
    originalsRpc.mockResolvedValue({ data: null, error: { message: 'Unavailable' } });
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await screen.findByText('Studio Originals could not be loaded.', {}, WAIT)).toBeInTheDocument();
    expect(await screen.findByText('0 comics', {}, WAIT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try Originals again' })).toBeInTheDocument();
    expect(screen.queryByText(/kids-friendly/i)).toBeNull();
    expect(screen.queryByText(/rated G or PG/)).toBeNull();
    expect(document.querySelector('.library-empty')).toBeNull();
  });

  it('a heart whose like is still in flight stays busy across a new sort, and frees up once the like settles', async () => {
    viewer.id = 'member-a';
    rows.value = manyRows(8);
    let settle!: (value: { liked: boolean; persisted: boolean }) => void;
    vi.mocked(db.toggleProjectLike).mockReturnValueOnce(new Promise((resolve) => { settle = resolve; }));
    render(<PublicGallery onReadComic={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Like Story 003, 1 likes' }, WAIT));
    expect(screen.getByRole('button', { name: 'Unlike Story 003, 2 likes' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Recent' }));
    // The listing reloads for the new sort; the comic's one like record (and its busy heart) carries over.
    await waitFor(() => expect(fakeSupabase.queriesOn('projects').filter((q) => q.filters.includes('range=0-47'))).toHaveLength(2), WAIT);
    expect(await screen.findByRole('button', { name: 'Unlike Story 003, 2 likes' }, WAIT)).toBeDisabled();
    await act(async () => { settle({ liked: true, persisted: true }); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unlike Story 003, 2 likes' })).not.toBeDisabled(), WAIT);
    expect(db.toggleProjectLike).toHaveBeenCalledTimes(1);
  });

  it('a comic liked and partly read is on Continue reading once, and its card keeps its filled heart; a tap updates it and a second tap undoes that', async () => {
    viewer.id = 'member-a';
    rows.value = manyRows(60);
    const far = rows.value[55];
    const farSlug = (far.state as Record<string, string>).shareSlug;
    fakeSupabase.state.tables.project_likes = [{ project_id: far.id, user_id: 'member-a', created_at: '2026-11-01T00:00:00Z' }];
    settings.mockResolvedValue({ enabled: true, epoch: 'consent-a', reads: [{ slug: farSlug, page: 2, lastPage: 8, revision: 1, at: Date.now() }] });
    vi.mocked(db.toggleProjectLike).mockResolvedValueOnce({ liked: false, persisted: true }).mockResolvedValueOnce({ liked: true, persisted: true });
    render(<PublicGallery onReadComic={vi.fn()} />);
    // Beyond the first page: earlier reading brings it to the row, once.
    expect(await screen.findByRole('link', { name: 'Continue Story 055 from page 2' }, WAIT)).toHaveAttribute('href', `/c/${farSlug}?p=2`);
    expect(screen.getAllByRole('link', { name: /Story 055/ })).toHaveLength(1);
    vi.mocked(db.getProjectLikeMap).mockResolvedValue({ [String(far.id)]: true });
    submitSearch('Story 055');
    const card = (await findCard('Continue Story 055 from page 2')).closest('li')!;
    const heart = () => within(card).getByRole('button', { name: /Story 055/ });
    expect(heart()).toHaveAttribute('aria-pressed', 'true');
    expect(heart()).toHaveAccessibleName('Unlike Story 055, 1 likes');
    fireEvent.click(heart());
    await waitFor(() => expect(heart()).toHaveAccessibleName('Like Story 055, 0 likes'), WAIT);
    expect(heart()).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(heart()).not.toBeDisabled(), WAIT);
    // The second tap starts from the unliked state: it likes again, on purpose.
    fireEvent.click(heart());
    await waitFor(() => expect(heart()).toHaveAccessibleName('Unlike Story 055, 1 likes'), WAIT);
    expect(db.toggleProjectLike).toHaveBeenNthCalledWith(1, far.id, undefined, 'member-a');
    expect(db.toggleProjectLike).toHaveBeenNthCalledWith(2, far.id, undefined, 'member-a');
  });

  it('a failed like puts the heart back and says so', async () => {
    viewer.id = 'member-a';
    rows.value = manyRows(8);
    vi.mocked(db.toggleProjectLike).mockRejectedValueOnce(new Error('offline'));
    render(<PublicGallery onReadComic={vi.fn()} />);
    const like = await screen.findByRole('button', { name: 'Like Story 003, 1 likes' }, WAIT);
    fireEvent.click(like);
    expect(await screen.findByRole('alert', {}, WAIT)).toHaveTextContent('Your like for “Story 003” could not be saved.');
    expect(screen.getByRole('button', { name: 'Like Story 003, 1 likes' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('the search submit keeps its name when it is the magnifier alone (below 360 px)', async () => {
    rows.value = manyRows(8);
    render(<PublicGallery onReadComic={vi.fn()} />);
    const submit = await screen.findByRole('button', { name: 'Search' }, WAIT);
    expect(submit).toHaveAttribute('type', 'submit');
    expect(submit.querySelector('svg.library-search-submit-icon')).not.toBeNull();
    expect(within(submit).getByText('Search')).toHaveClass('library-search-submit-label');
    expect(screen.getByRole('search')).toContainElement(submit);
  });

  it('a signed-in member with sync on gets Continue reading for an Original from this tab, and Clear removes it', async () => {
    viewer.id = 'member-a';
    rows.value = manyRows(8);
    originalsRpc.mockResolvedValue({ data: [orchard], error: null });
    settings.mockImplementation(async (_owner, action) => ({ enabled: true, epoch: action === 'clear' ? 'consent-b' : 'consent-a', reads: [] }));
    rememberLibraryPage({ slug: orchard.slug, visibility: 'public' }, 6, 15, { owner: 'member-a', epoch: 'consent-a' });
    // Another account's and the guest's places in this tab are not this member's.
    rememberLibraryPage({ slug: 'DSOriginalFox0001', visibility: 'public' }, 3, 15, { owner: 'member-b', epoch: 'consent-a' });
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await findCard('Continue The Last Orchard on Six from page 6')).toHaveAttribute('href', '/c/DSOriginalTree001?p=6');
    await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Clear reading history' }));
    expect(await findCard('Read The Last Orchard on Six')).toBeInTheDocument();
    expect(libraryReads(Date.now(), { owner: 'member-a', epoch: 'consent-a' })).toEqual([]);
    expect(libraryReads(Date.now(), { owner: 'member-b', epoch: 'consent-a' })).toHaveLength(1);
  });

  it('a clear or opt-out on another device retires this tab’s Original places at the next refresh', async () => {
    viewer.id = 'member-a';
    rows.value = manyRows(8);
    originalsRpc.mockResolvedValue({ data: [orchard], error: null });
    let epoch = 'consent-a';
    settings.mockImplementation(async () => ({ enabled: true, epoch, reads: [] }));
    rememberLibraryPage({ slug: orchard.slug, visibility: 'public' }, 6, 15, { owner: 'member-a', epoch: 'consent-a' });
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await findCard('Continue The Last Orchard on Six from page 6')).toBeInTheDocument();
    // The phone pressed Clear reading history: the account answers with a new consent epoch and no places.
    epoch = 'consent-b';
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(await findCard('Read The Last Orchard on Six')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continue The Last Orchard/ })).toBeNull();
  });

  it('with sync off, a member’s tab places are not used, and turning sync on does not bring back places read before', async () => {
    viewer.id = 'member-a';
    rows.value = manyRows(8);
    originalsRpc.mockResolvedValue({ data: [orchard], error: null });
    settings.mockImplementation(async (_owner, action) => action === 'enable'
        ? { enabled: true, epoch: 'consent-new', reads: [] }
        : { enabled: false, epoch: 'consent-off', reads: [] });
    // Without a confirmed epoch nothing is kept at all.
    rememberLibraryPage({ slug: orchard.slug, visibility: 'public' }, 6, 15, { owner: 'member-a' });
    expect(sessionStorage.getItem('ds.library.reads.v1.originals.member-a')).toBeNull();
    // Rows an earlier build kept with no epoch, or under an earlier consent, belong to no current consent.
    const at = Date.now();
    sessionStorage.setItem('ds.library.reads.v1.originals.member-a', JSON.stringify([
      { slug: orchard.slug, page: 6, lastPage: 15, at },
      { slug: 'DSOriginalFox0001', page: 3, lastPage: 15, at, epoch: 'consent-off' }
    ]));
    render(<PublicGallery onReadComic={vi.fn()} />);
    expect(await findCard('Read The Last Orchard on Six')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continue The Last Orchard/ })).toBeNull();
    await openSettings();
    fireEvent.click(await screen.findByRole('button', { name: 'Sync my reading progress' }, WAIT));
    expect(await screen.findByText('Sync is on', {}, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Continue / })).toBeNull();
  });
});

describe('Use this look on a Studio Original (STY-5)', { timeout: 20000 }, () => {
  const west = { slug: 'DSOriginalWest001', title: 'West of the Glass Hills', description: 'Two riders cross the hills.', creator: 'DreamStream Studio Originals',
    rating: 'PG', pageCount: 20, publishedAt: 1780000000000, updatedAt: 1780000000000, coverPath: `pub/${KEY}/cover-1080.webp` };
  /** The reader's own Comic Studio comics, as App holds them (synthetic). */
  const mine = Array.from({ length: 8 }, (_, i) => ({ id: `mine-${i + 1}`, name: `My comic ${i + 1}`, updatedAt: 1000 + i, createdAt: 1, state: { studioVersion: 4 } })) as never[];
  const westCard = async () => (await screen.findByRole('link', { name: 'Read West of the Glass Hills' })).closest('li')!;

  it('signed out: the card offers Start a comic like this alone', async () => {
    originalsRpc.mockResolvedValue({ data: [west] });
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} myComics={null} />);
    const card = await westCard();
    expect(within(card).getByRole('button', { name: 'Start a comic like West of the Glass Hills' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Use the look of/ })).toBeNull();
  });

  it('signed in: Use this look sits in the same row as Start a comic like this, and asks where the look goes', async () => {
    viewer.id = 'reader';
    originalsRpc.mockResolvedValue({ data: [west] });
    const start = vi.fn();
    const useIn = vi.fn();
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={start} onUseLookIn={useIn} myComics={mine} />);
    const card = await westCard();
    const row = card.querySelector('[data-look-actions]')!;
    const use = within(card).getByRole('button', { name: 'Use the look of West of the Glass Hills' });
    expect(use).toHaveTextContent('Use this look');
    expect(use.closest('[data-look-actions]')).toBe(row);
    expect(within(row as HTMLElement).getByRole('button', { name: 'Start a comic like West of the Glass Hills' })).toBeInTheDocument();
    expect(use.closest('a')).toBeNull();
    expect(use).toHaveAttribute('aria-expanded', 'false');
    use.focus();
    fireEvent.click(use);
    const sheet = await screen.findByRole('dialog', { name: 'Use the look of West of the Glass Hills' }, WAIT);
    expect(use).toHaveAttribute('aria-expanded', 'true');
    // New comic, the newest 6, then More… for the other 2.
    const rows = within(sheet).getAllByRole('button').filter((b) => b.hasAttribute('data-use-look-row')).map((b) => b.getAttribute('data-use-look-row'));
    expect(rows).toEqual(['new', 'mine-8', 'mine-7', 'mine-6', 'mine-5', 'mine-4', 'mine-3', 'more']);
    fireEvent.click(within(sheet).getByText('My comic 5'));
    expect(useIn).toHaveBeenCalledWith('DSOriginalWest001', 'mine-5');
    expect(screen.queryByRole('dialog')).toBeNull();
    // New comic is Start a comic like this.
    fireEvent.click(use);
    fireEvent.click(within(await screen.findByRole('dialog', {}, WAIT)).getByRole('button', { name: /New comic/ }));
    expect(start).toHaveBeenCalledWith('DSOriginalWest001');
  });

  it('Escape closes the sheet and hands focus back to Use this look', async () => {
    viewer.id = 'reader';
    originalsRpc.mockResolvedValue({ data: [west] });
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} myComics={mine} />);
    const use = within(await westCard()).getByRole('button', { name: 'Use the look of West of the Glass Hills' });
    use.focus();
    fireEvent.click(use);
    await screen.findByRole('dialog', {}, WAIT);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(use);
  });

  it('an End card link (?uselook=) opens that book\'s sheet once, signed in; the address forgets it', async () => {
    viewer.id = 'reader';
    window.history.replaceState({}, '', '/?view=gallery&uselook=DSOriginalWest001');
    originalsRpc.mockResolvedValue({ data: [west] });
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} myComics={mine} />);
    expect(await screen.findByRole('dialog', { name: 'Use the look of West of the Glass Hills' }, WAIT)).toBeInTheDocument();
    expect(window.location.search).toBe('?view=gallery');
    await waitFor(() => expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('new'));
  });

  it('signed out, an End card link changes nothing (the card keeps Start a comic like this)', async () => {
    window.history.replaceState({}, '', '/?view=gallery&uselook=DSOriginalWest001');
    originalsRpc.mockResolvedValue({ data: [west] });
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} myComics={null} />);
    await westCard();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.search).toBe('?view=gallery');
  });
});

describe('Use this page design on a Studio Original (LAY-5)', { timeout: 20000 }, () => {
  const west = { slug: 'DSOriginalWest001', title: 'West of the Glass Hills', description: 'Two riders cross the hills.', creator: 'DreamStream Studio Originals',
    rating: 'PG', pageCount: 20, publishedAt: 1780000000000, updatedAt: 1780000000000, coverPath: `pub/${KEY}/cover-1080.webp` };
  const westCard = async () => (await screen.findByRole('link', { name: 'Read West of the Glass Hills' })).closest('li')!;
  const design = (card: HTMLElement) => within(card).queryByRole('button', { name: "Use West of the Glass Hills's page design" });

  it('signed in with composed pages: the third button in the same row opens New comic with the book\'s page design', async () => {
    viewer.id = 'reader';
    fetchCaps.mockResolvedValue({ composedPages: true });
    originalsRpc.mockResolvedValue({ data: [west] });
    const useDesign = vi.fn();
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} onUseOriginalDesign={useDesign} myComics={[]} />);
    const card = await westCard();
    const button = await waitFor(() => {
      const found = design(card);
      expect(found).not.toBeNull();
      return found!;
    }, WAIT);
    expect(button).toHaveTextContent('Use this page design');
    expect(button.closest('[data-look-actions]')).toBe(card.querySelector('[data-look-actions]'));
    expect(within(card.querySelector('[data-look-actions]') as HTMLElement).getAllByRole('button')).toHaveLength(3);
    fireEvent.click(button);
    expect(useDesign).toHaveBeenCalledWith('DSOriginalWest001');
    expect(fetchCaps).toHaveBeenCalledWith('reader');
    expect(card.textContent).not.toMatch(/\$\s?\d|cents?\b/i);
  });

  it('composed pages off: no page design button (the caps are read once, nothing on a timer)', async () => {
    viewer.id = 'reader';
    fetchCaps.mockResolvedValue({ composedPages: false });
    originalsRpc.mockResolvedValue({ data: [west] });
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} onUseOriginalDesign={vi.fn()} myComics={[]} />);
    const card = await westCard();
    await waitFor(() => expect(fetchCaps).toHaveBeenCalledTimes(1), WAIT);
    expect(design(card)).toBeNull();
    expect(within(card).getByRole('button', { name: 'Use the look of West of the Glass Hills' })).toBeInTheDocument();
  });

  it('reads the caps only once an Original\'s look actions come into view; a page of community comics never does', async () => {
    // Every observer on the page, with what it watches (other parts of the page may observe too).
    const observers: FakeObserver[] = [];
    const rowsWatched = () => observers.flatMap((o) => o.els.filter((el) => el.matches('[data-look-actions]')));
    class FakeObserver {
      els: Element[] = [];
      disconnected = false;
      cb: (entries: Array<{ isIntersecting: boolean; target: Element }>) => void;
      constructor(cb: (entries: Array<{ isIntersecting: boolean; target: Element }>) => void) { this.cb = cb; observers.push(this); }
      observe(el: Element) { this.els.push(el); }
      unobserve() {}
      disconnect() { this.disconnected = true; }
      takeRecords() { return []; }
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    try {
      viewer.id = 'reader';
      fetchCaps.mockResolvedValue({ composedPages: true });
      // Community comics only: no Original, nothing watched, no read.
      render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} onUseOriginalDesign={vi.fn()} myComics={[]} />);
      await screen.findByRole('link', { name: 'Read The Lake' });
      expect(rowsWatched()).toHaveLength(0);
      cleanup();
      originalsRpc.mockResolvedValue({ data: [west] });
      render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} onUseOriginalDesign={vi.fn()} myComics={[]} />);
      const card = await westCard();
      const row = card.querySelector('[data-look-actions]')!;
      await waitFor(() => expect(rowsWatched()).toContain(row), WAIT);
      await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
      expect(fetchCaps).not.toHaveBeenCalled();
      expect(design(card)).toBeNull();
      // The row scrolls into view: one read, then the button; the observer lets go.
      const watcher = observers.find((o) => o.els.includes(row))!;
      act(() => watcher.cb([{ isIntersecting: true, target: row }]));
      await waitFor(() => expect(design(card)).not.toBeNull(), WAIT);
      expect(fetchCaps).toHaveBeenCalledTimes(1);
      expect(watcher.disconnected).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('signed out, or with nowhere to start a comic: no page design button and no caps read', async () => {
    fetchCaps.mockResolvedValue({ composedPages: true });
    originalsRpc.mockResolvedValue({ data: [west] });
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} onUseOriginalDesign={vi.fn()} myComics={null} />);
    expect(design(await westCard())).toBeNull();
    cleanup();
    viewer.id = 'reader';
    render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} onUseLookIn={vi.fn()} myComics={[]} />);
    expect(design(await westCard())).toBeNull();
    expect(fetchCaps).not.toHaveBeenCalled();
  });
});
