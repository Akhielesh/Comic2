// The Library as a page of sections (docs/features/public-library.md): the featured comic, the shelves and their See
// all, the search in their place, and what a person arranges. What each shelf holds is decided and tested in
// services/libraryShelves.test.ts, the arrangement in services/libraryLayout.test.ts; here is the page around them.
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { rememberLibraryPage } from '../services/libraryDiscovery';
import { layoutKey, readLayout } from '../services/libraryLayout';
import { dayNumber } from '../services/libraryShelves';
import { fakeSupabase } from '../services/projectRows.testkit';
import { ORIGINAL_SLUGS } from '../shared/comic/originals';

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
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: viewer.id ? { id: viewer.id } : null, loading: false }) }));

const { PublicGallery } = await import('./PublicGallery');

const WAIT = { timeout: 5000 };
const KEY = 'A'.repeat(22);
const slugOf = (n: number) => `Slug${String(n).padStart(13, '0')}`;
/** A published member comic, newest last. */
const comic = (n: number, state: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: `comic-${String(n).padStart(3, '0')}`, name: `Story ${String(n).padStart(3, '0')}`, user_id: 'u1',
  created_at: new Date(Date.UTC(2026, 9, 1) + n * 3_600_000).toISOString(), updated_at: '2026-10-02T00:00:00Z', is_public: true,
  content_rating: 'PG', likes_count: 100 - n,
  state: { panels: [], styleVariants: [], studioVersion: 4, shareSlug: slugOf(n), publicCover: `pub/${KEY}/cover-${n}.webp`, studioPages: 12, ...state }, ...extra
});
const TITLES: Partial<Record<keyof typeof ORIGINAL_SLUGS, [string, number]>> = {
  orchard: ['The Last Orchard on Six', 15], fox: ['The Fox Who Borrowed Tomorrow', 15], harbor: ['The Harbor That Listened', 15], parrots: ['The Weaver and the Seventh Parrot', 20]
};
const originals = Object.entries(TITLES).map(([key, [title, pageCount]], i) => ({
  slug: ORIGINAL_SLUGS[key as keyof typeof ORIGINAL_SLUGS], title, description: `The first words of ${title} say what happens. The rest waits.`, creator: 'DreamStream Studio Originals',
  rating: 'PG', pageCount, publishedAt: 1780000000000 - i, updatedAt: 1780000000000, coverPath: `pub/${KEY}/cover-${key}.webp`
}));
const setRows = (rows: Record<string, unknown>[]) => { fakeSupabase.state.tables.projects = rows; };
const show = (props: Partial<React.ComponentProps<typeof PublicGallery>> = {}) => render(<PublicGallery onReadComic={vi.fn()} onUseOriginalLook={vi.fn()} {...props} />);
const shelf = (name: string) => screen.findByRole('region', { name }, WAIT);
const titlesIn = (region: HTMLElement) => within(region).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const openArrange = async () => {
  const button = screen.getByRole('button', { name: 'Arrange' });
  button.focus();
  fireEvent.click(button);
  return within(await screen.findByRole('dialog', { name: 'Arrange this page' }, WAIT));
};

beforeEach(() => {
  viewer.id = null;
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/?view=gallery');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  fakeSupabase.reset();
  originalsRpc.mockReset().mockResolvedValue({ data: originals, error: null });
  settings.mockReset().mockResolvedValue({ enabled: false, epoch: null, reads: [] });
  setRows(Array.from({ length: 14 }, (_, n) => comic(n, n < 4 ? { styleCategory: 'manga' } : n < 7 ? { styleCategory: 'Noir  Ink' } : {}, n > 9 ? { content_rating: 'PG-13' } : {})));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('the sections', { timeout: 20000 }, () => {
  it('stand in the page’s order, each with something to show, and All comics has every comic', async () => {
    show();
    await shelf('New comics');
    const [featured, ...rest] = headings();
    expect(originals.map((o) => o.title)).toContain(featured);
    expect(rest).toEqual(['For you', 'New comics', 'Studio Originals', 'Kids-friendly', 'Browse by style', 'All comics', 'Studio samples'].filter((name) => rest.includes(name)));
    expect(rest).toEqual(expect.arrayContaining(['For you', 'New comics', 'Studio Originals', 'Browse by style', 'All comics', 'Studio samples']));
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(18);
    // One request for the listing, whatever the shelves show.
    expect(fakeSupabase.queriesOn('projects').filter((q) => q.filters.some((f) => f.startsWith('range=')))).toHaveLength(1);
  });

  it('three picks for the day, each with its reason or its facts, and never the featured comic again', async () => {
    show();
    const row = await shelf('For you');
    expect(within(row).getAllByRole('listitem')).toHaveLength(3);
    expect(titlesIn(row)).not.toContain(headings()[0]);
  });

  it('a small Library has the comics and no shelf that repeats them', async () => {
    originalsRpc.mockResolvedValue({ data: [], error: null });
    setRows([comic(0), comic(1), comic(2), comic(3)]);
    show();
    await waitFor(() => expect(screen.getAllByTestId('gallery-card')).toHaveLength(4), WAIT);
    expect(headings()).toEqual(['All comics', 'Studio samples']);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('nothing claims a place while the page loads: no comic, no "0 comics"', async () => {
    let release!: () => void;
    fakeSupabase.state.gates.push({ when: (q) => q.table === 'projects', release: new Promise<void>((resolve) => { release = resolve; }) });
    show();
    expect(screen.getByRole('button', { name: 'Arrange' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Studio Originals' })).toBeNull();
    expect(screen.queryByText(/0 comics/)).toBeNull();
    await act(async () => { release(); });
    await shelf('Studio Originals');
  });
});

describe('the featured comic', { timeout: 20000 }, () => {
  const featured = () => document.querySelector<HTMLElement>('.library-featured:not([aria-hidden])')!;

  it('is the day’s Original, the same for everybody on that day and another one the next', async () => {
    const day = Date.UTC(2026, 10, 3, 9);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(day);
    const first = show();
    await shelf('New comics');
    const expected = originals[dayNumber(day) % originals.length];
    expect(within(featured()).getByRole('heading', { level: 2 })).toHaveTextContent(expected.title);
    expect(featured()).toHaveTextContent(`${expected.pageCount} pages`);
    expect(featured()).toHaveTextContent('Rated PG');
    // The first sentence of its overview, not the whole of it.
    expect(within(featured()).getByText(`The first words of ${expected.title} say what happens.`)).toBeInTheDocument();
    expect(within(featured()).getByRole('link')).toHaveAttribute('href', `/c/${expected.slug}`);
    first.unmount();
    clock.mockReturnValue(day + 86_400_000);
    show();
    await shelf('New comics');
    expect(within(featured()).getByRole('heading', { level: 2 })).toHaveTextContent(originals[dayNumber(day + 86_400_000) % originals.length].title);
  });

  it('continues at the saved page, and starts a comic like it', async () => {
    const today = originals[dayNumber(Date.now()) % originals.length];
    rememberLibraryPage({ slug: today.slug, visibility: 'public' }, 7, today.pageCount);
    const start = vi.fn();
    show({ onUseOriginalLook: start });
    await shelf('Continue reading');
    const read = within(featured()).getByRole('link');
    expect(read).toHaveTextContent('Continue from page 7');
    expect(read).toHaveAttribute('href', `/c/${today.slug}?p=7`);
    fireEvent.click(within(featured()).getByRole('button', { name: `Start a comic like ${today.title}` }));
    expect(start).toHaveBeenCalledWith(today.slug);
  });
});

describe('Continue reading', { timeout: 20000 }, () => {
  it('has the saved places, the one read last first, with "Page 7 of 15" and no finished comic', async () => {
    const at = vi.spyOn(Date, 'now');
    const now = Date.UTC(2026, 10, 3);
    at.mockReturnValue(now);
    rememberLibraryPage({ slug: slugOf(2), visibility: 'public' }, 3, 9);
    at.mockReturnValue(now + 1000);
    rememberLibraryPage({ slug: slugOf(5), visibility: 'public' }, 7, 15);
    at.mockReturnValue(now + 2000);
    rememberLibraryPage({ slug: slugOf(6), visibility: 'public' }, 12, 12);
    show();
    const row = await shelf('Continue reading');
    expect(titlesIn(row)).toEqual(['Story 005', 'Story 002']);
    const [first] = within(row).getAllByRole('link');
    expect(first).toHaveAttribute('href', `/c/${slugOf(5)}?p=7`);
    expect(first).toHaveAccessibleDescription('Page 7 of 15');
    // Nobody's picks repeat the row.
    expect(titlesIn(await shelf('For you'))).not.toContain('Story 005');
  });

  it('is absent with nothing saved, and a member still finds the sync setting in Arrange', async () => {
    viewer.id = 'member-a';
    show();
    await shelf('New comics');
    expect(screen.queryByRole('region', { name: 'Continue reading' })).toBeNull();
    const panel = await openArrange();
    expect(panel.getByRole('heading', { name: 'Reading progress' })).toBeInTheDocument();
    expect(await panel.findByRole('button', { name: 'Sync my reading progress' }, WAIT)).toBeInTheDocument();
  });
});

describe('See all, and a style', { timeout: 20000 }, () => {
  it('opens the whole topic in place of the shelves; Back to Library returns to the button that opened it', async () => {
    setRows(Array.from({ length: 14 }, (_, n) => comic(n)));
    show();
    const row = await shelf('New comics');
    const all = within(row).getByRole('button', { name: 'See all New comics' });
    all.focus();
    fireEvent.click(all);
    const title = await screen.findByRole('heading', { level: 2, name: 'New comics' });
    expect(title).toHaveFocus();
    await waitFor(() => expect(screen.getAllByTestId('gallery-card')).toHaveLength(14), WAIT);
    // Newest first, and no Original among them.
    expect(within(screen.getAllByTestId('gallery-card')[0]).getByRole('heading')).toHaveTextContent('Story 013');
    expect(headings().filter((name) => name === 'Studio Originals')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Back to Library' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'See all New comics' })).toHaveFocus(), WAIT);
    expect(screen.getByRole('region', { name: 'All comics' })).toBeInTheDocument();
  });

  it('the browser’s Back leaves a topic too', async () => {
    show();
    const browse = await shelf('Browse by style');
    fireEvent.click(within(browse).getByRole('button', { name: /^Manga/ }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Manga' })).toHaveFocus();
    act(() => { window.history.back(); });
    await shelf('Browse by style');
    expect(screen.queryByRole('heading', { level: 2, name: 'Manga' })).toBeNull();
  });

  it('a style’s tile shows that style’s comics', async () => {
    show();
    const browse = await shelf('Browse by style');
    const tile = within(browse).getByRole('button', { name: /^Manga/ });
    expect(tile).toHaveTextContent('4 comics');
    fireEvent.click(tile);
    await screen.findByRole('heading', { level: 2, name: 'Manga' });
    expect(screen.getAllByTestId('gallery-card').map((card) => within(card).getByRole('heading').textContent)).toEqual(['Story 000', 'Story 001', 'Story 002', 'Story 003']);
  });
});

describe('a row’s style and page count', { timeout: 20000 }, () => {
  const cardOf = async (name: string) => (await waitFor(() => within(screen.getByRole('region', { name: 'All comics' })).getByRole('link', { name: `Read ${name}` }), WAIT)).closest('li')!;

  it('are asked for in the one listing request, and only by the Library', async () => {
    show();
    await shelf('New comics');
    const [query] = fakeSupabase.queriesOn('projects');
    expect(query.columns.split(',')).toEqual(expect.arrayContaining(['styleCategory:state->styleCategory', 'studioPages:state->studioPages']));
    const { GALLERY_CARD_SELECT } = await import('../services/db');
    expect(GALLERY_CARD_SELECT).not.toContain('styleCategory');
  });

  it('a known name is the app’s own spelling everywhere; a typed one is that card’s plain text and never a shelf, a tile or a chip', async () => {
    setRows([...Array.from({ length: 9 }, (_, n) => comic(n, { styleCategory: ' MANGA ' })), ...[20, 21, 22, 23].map((n) => comic(n, { styleCategory: 'My cousin’s crayons' }))]);
    show();
    const browse = await shelf('Browse by style');
    expect(within(browse).getByRole('button', { name: /^Manga/ })).toHaveTextContent('9 comics');
    expect(within(browse).queryByText(/crayons/)).toBeNull();
    expect(screen.queryByRole('heading', { name: /crayons/ })).toBeNull();
    expect(await cardOf('Story 020')).toHaveTextContent('12 pages · My cousin’s crayons');
    const panel = await openArrange();
    const chips = within(panel.getByRole('group', { name: 'Styles I like' }));
    expect(chips.getByRole('button', { name: 'Manga' })).toBeInTheDocument();
    expect(chips.queryByRole('button', { name: /crayons/ })).toBeNull();
  });

  it('an odd value counts as absent, and so does a row without them', async () => {
    setRows([
      comic(0, { studioPages: '12', styleCategory: 7 }), comic(1, { studioPages: 0, styleCategory: 'see https://example.test/x' }), comic(2, { studioPages: 100_000, styleCategory: 'x'.repeat(200) }),
      comic(3, { studioPages: undefined, styleCategory: undefined }), comic(4, { studioPages: 1.5, styleCategory: { name: 'Manga' } })
    ]);
    originalsRpc.mockResolvedValue({ data: [], error: null });
    show();
    for (const n of [0, 1, 2, 3, 4]) expect((await cardOf(`Story 00${n}`)).querySelector('.library-card-facts')).toBeNull();
    expect(document.body.textContent).not.toMatch(/example\.test|xxxx|100000/);
  });

  it('a database that lacks the ordering column still lists the comics with both', async () => {
    fakeSupabase.state.failures.push({ when: (q) => q.table === 'projects' && q.filters.includes('order=likes_count.desc'), error: { code: '42703', message: 'no likes_count' } });
    show();
    expect(await cardOf('Story 000')).toHaveTextContent('12 pages · Manga');
  });
});

describe('the search', { timeout: 20000 }, () => {
  it('shows the results in place of the shelves while there are words, and brings the shelves back when they go', async () => {
    show();
    await shelf('New comics');
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value: 'Story 003' } });
    expect(await screen.findByRole('region', { name: 'Search results' }, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'New comics' })).toBeNull();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 comic for “Story 003”'), WAIT);
    expect(screen.getAllByTestId('gallery-card')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(field).toHaveFocus();
    await shelf('New comics');
    await waitFor(() => expect(screen.getAllByTestId('gallery-card')).toHaveLength(18), WAIT);
  });
});

describe('Kids-friendly', { timeout: 20000 }, () => {
  it('narrows every shelf and the featured comic with the grid', async () => {
    originalsRpc.mockResolvedValue({ data: originals.map((o, i) => ({ ...o, rating: i ? 'PG-13' : 'PG' })), error: null });
    show();
    await shelf('New comics');
    expect(titlesIn(await shelf('New comics'))).toContain('Story 013');
    fireEvent.click(screen.getByRole('button', { name: /Kids-friendly \(G\/PG\)/ }));
    await waitFor(() => expect(titlesIn(screen.getByRole('region', { name: 'New comics' }))).not.toContain('Story 013'));
    expect(headings()[0]).toBe('The Last Orchard on Six');
    // Every shelf is that one now, so it has no shelf of its own.
    expect(headings()).not.toContain('Kids-friendly');
  });

  it('starts on when it was arranged so, and the first request already asks for it', async () => {
    localStorage.setItem(layoutKey(null), JSON.stringify({ kids: true }));
    show();
    await shelf('New comics');
    expect(screen.getByRole('button', { name: /Kids-friendly \(G\/PG\)/ })).toHaveAttribute('aria-pressed', 'true');
    expect(fakeSupabase.queriesOn('projects')[0].filters).toContain('content_rating=in.(G,PG)');
    expect(screen.queryByText('Story 013')).toBeNull();
  });
});

describe('Arrange', { timeout: 20000 }, () => {
  const order = () => Array.from(document.querySelectorAll('[data-library-section]')).map((el) => el.getAttribute('data-library-section'));

  it('moves a section with the buttons, at once, and keeps the focus on the button that moved it', async () => {
    show();
    await shelf('New comics');
    const panel = await openArrange();
    const up = panel.getByRole('button', { name: 'Move All comics up' });
    fireEvent.click(up);
    expect(order().slice(-3)).toEqual(['all', 'styles', 'samples']);
    expect(panel.getByRole('button', { name: 'Move All comics up' })).toHaveFocus();
    expect(readLayout(null).order.slice(-3)).toEqual(['all', 'styles', 'samples']);
    expect(panel.getByText('Saved on this device.')).toBeInTheDocument();
    // At an end the button that cannot go on gives the focus to the other one.
    fireEvent.click(panel.getByRole('button', { name: 'Move Continue reading up' }));
    expect(panel.getByRole('button', { name: 'Move Continue reading up' })).toBeDisabled();
    expect(panel.getByRole('button', { name: 'Move Continue reading down' })).toHaveFocus();
    expect(order()[0]).toBe('reading');
  });

  it('hides a section and shows it again; the heading, the search and All comics have no switch', async () => {
    show();
    await shelf('New comics');
    const panel = await openArrange();
    const show_ = panel.getByRole('switch', { name: 'Show New comics' });
    fireEvent.click(show_);
    expect(screen.queryByRole('region', { name: 'New comics' })).toBeNull();
    fireEvent.click(show_);
    await shelf('New comics');
    expect(panel.queryByRole('switch', { name: 'Show All comics' })).toBeNull();
    expect(panel.getByText('Always shown')).toBeInTheDocument();
    // A section that is on with nothing in it says so.
    expect(panel.getAllByText('Nothing to show right now').length).toBeGreaterThan(0);
  });

  it('sets the cover size, the featured comic and the styles that come first', async () => {
    show();
    await shelf('New comics');
    const panel = await openArrange();
    fireEvent.click(within(panel.getByRole('radiogroup', { name: 'Cover size' })).getByRole('radio', { name: 'Large' }));
    expect(document.querySelector('.library-content')).toHaveAttribute('data-covers', 'large');
    const mode = within(panel.getByRole('radiogroup', { name: 'Featured comic' }));
    fireEvent.click(mode.getByRole('radio', { name: 'My choice' }));
    fireEvent.click(within(panel.getByRole('radiogroup', { name: 'Choose your featured comic' })).getByRole('radio', { name: 'The Harbor That Listened' }));
    expect(headings()[0]).toBe('The Harbor That Listened');
    expect(screen.getByText('Your featured comic')).toBeInTheDocument();
    fireEvent.click(mode.getByRole('radio', { name: 'Off' }));
    expect(document.querySelector('.library-featured')).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Noir ink' }));
    expect(panel.getByRole('button', { name: 'Noir ink' })).toHaveAttribute('aria-pressed', 'true');
    // First in All comics and among the styles.
    expect(within(screen.getAllByTestId('gallery-card')[0]).getByRole('heading')).toHaveTextContent('Story 004');
    expect(within(screen.getByRole('region', { name: 'Browse by style' })).getAllByRole('button')[0]).toHaveTextContent('Noir ink');
  });

  it('hides finished comics, says how many, and never hides them from a search', async () => {
    rememberLibraryPage({ slug: slugOf(3), visibility: 'public' }, 12, 12);
    show();
    await shelf('New comics');
    const panel = await openArrange();
    fireEvent.click(panel.getByRole('switch', { name: 'Hide comics I have finished' }));
    expect(screen.queryByRole('link', { name: 'Read Story 003' })).toBeNull();
    expect(screen.getByText('17 comics. 1 you have finished is hidden.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Story 003' } });
    expect(await screen.findByRole('link', { name: 'Read Story 003' }, WAIT)).toBeInTheDocument();
  });

  it('puts everything back with an Undo, and leaves nothing stored', async () => {
    localStorage.setItem(layoutKey(null), JSON.stringify({ covers: 'small', hidden: ['samples'], kids: true }));
    show();
    await shelf('New comics');
    const panel = await openArrange();
    fireEvent.click(panel.getByRole('button', { name: 'Put everything back' }));
    expect(document.querySelector('.library-content')).toHaveAttribute('data-covers', 'medium');
    expect(screen.getByRole('button', { name: /Kids-friendly \(G\/PG\)/ })).toHaveAttribute('aria-pressed', 'false');
    expect(localStorage.getItem(layoutKey(null))).toBeNull();
    const undo = panel.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveFocus();
    fireEvent.click(undo);
    expect(readLayout(null)).toMatchObject({ covers: 'small', hidden: ['samples'], kids: true });
    await waitFor(() => expect(panel.getByRole('button', { name: 'Put everything back' })).toHaveFocus());
  });

  it('belongs to the account: a member does not get the guest’s page, nor the other way round', async () => {
    localStorage.setItem(layoutKey(null), JSON.stringify({ covers: 'small' }));
    localStorage.setItem(layoutKey('member-a'), JSON.stringify({ covers: 'large' }));
    const page = show();
    expect(document.querySelector('.library-content')).toHaveAttribute('data-covers', 'small');
    viewer.id = 'member-a';
    page.rerender(<PublicGallery onReadComic={vi.fn()} />);
    expect(document.querySelector('.library-content')).toHaveAttribute('data-covers', 'large');
    viewer.id = 'member-b';
    page.rerender(<PublicGallery onReadComic={vi.fn()} />);
    expect(document.querySelector('.library-content')).toHaveAttribute('data-covers', 'medium');
    await shelf('New comics');
  });

  it('follows another tab of the same account', async () => {
    show();
    await shelf('New comics');
    localStorage.setItem(layoutKey(null), JSON.stringify({ covers: 'small' }));
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: layoutKey(null) })); });
    expect(document.querySelector('.library-content')).toHaveAttribute('data-covers', 'small');
  });

  it('a device that keeps nothing still arranges the page for the visit, and the panel says so', async () => {
    show();
    await shelf('New comics');
    const panel = await openArrange();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    fireEvent.click(within(panel.getByRole('radiogroup', { name: 'Cover size' })).getByRole('radio', { name: 'Small' }));
    expect(document.querySelector('.library-content')).toHaveAttribute('data-covers', 'small');
    expect(panel.getByText('This device does not keep changes, so they last until you leave.')).toBeInTheDocument();
  });

  it('a broken stored copy reads as nothing arranged', async () => {
    localStorage.setItem(layoutKey(null), '{"order":["nope",7],"covers":"huge","featured":{"mode":"mine","slug":"../x"}');
    show();
    await shelf('New comics');
    expect(document.querySelector('.library-content')).toHaveAttribute('data-covers', 'medium');
  });

  it('Escape closes it and gives the focus back to Arrange', async () => {
    show();
    await shelf('New comics');
    await openArrange();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Arrange' })).toHaveFocus();
  });
});
