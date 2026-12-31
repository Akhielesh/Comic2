// Test kit (not a test): the comics the public Library's page tests list, and how those tests read the page
// (PublicGallery.sections.test.tsx, PublicGallery.pages.test.tsx).
import { fireEvent, screen, within } from '@testing-library/react';

import { fakeSupabase } from '../services/projectRows.testkit';
import { ORIGINAL_SLUGS, originalStoryPages, PUBLISHABLE_ORIGINAL_KEYS } from '../shared/comic/originals';

export const WAIT = { timeout: 5000 };
export const KEY = 'A'.repeat(22);
export const slugOf = (n: number) => `Slug${String(n).padStart(13, '0')}`;
export const nameOf = (n: number) => `Story ${String(n).padStart(3, '0')}`;
/** A published member comic: the most liked first, the newest last. */
export const comic = (n: number, state: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: `comic-${String(n).padStart(3, '0')}`, name: nameOf(n), user_id: 'u1',
  created_at: new Date(Date.UTC(2026, 9, 1) + n * 3_600_000).toISOString(), updated_at: '2026-10-02T00:00:00Z', is_public: true,
  content_rating: 'PG', likes_count: 1000 - n,
  state: { panels: [], styleVariants: [], studioVersion: 4, shareSlug: slugOf(n), publicCover: `pub/${KEY}/cover-${n}.webp`, studioPages: 12, ...state }, ...extra
});
const TITLES: Partial<Record<keyof typeof ORIGINAL_SLUGS, [string, number]>> = {
  orchard: ['The Last Orchard on Six', 15], fox: ['The Fox Who Borrowed Tomorrow', 15], harbor: ['The Harbor That Listened', 15], parrots: ['The Weaver and the Seventh Parrot', 20]
};
const original = (key: string, title: string, pageCount: number, i: number) => ({
  slug: ORIGINAL_SLUGS[key as keyof typeof ORIGINAL_SLUGS], title, description: `The first words of ${title} say what happens. The rest waits.`, creator: 'DreamStream Studio Originals',
  rating: 'PG', pageCount, publishedAt: 1780000000000 - i, updatedAt: 1780000000000, coverPath: `pub/${KEY}/cover-${key}.webp`
});
/** Four Studio Originals. */
export const originals = Object.entries(TITLES).map(([key, [title, pageCount]], i) => original(key, title, pageCount, i));
/** Every Studio Original there is, as today's Library has them. */
export const everyOriginal = PUBLISHABLE_ORIGINAL_KEYS.map((key, i) => original(key, TITLES[key]?.[0] ?? `The Book of ${key}`, originalStoryPages(key), i));

export const setRows = (rows: Record<string, unknown>[]) => { fakeSupabase.state.tables.projects = rows; };
/** How often a page of the listing was asked for. */
export const listingRequests = () => fakeSupabase.queriesOn('projects').filter((q) => q.filters.some((f) => f.startsWith('range=')));
export const shelf = (name: string) => screen.findByRole('region', { name }, WAIT);
export const titlesIn = (region: HTMLElement) => within(region).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
export const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
/** The titles in the grid (All comics, a topic, a search), in order. */
export const gridTitles = () => screen.queryAllByTestId('gallery-card').map((card) => within(card).getByRole('heading').textContent);
export const openArrange = async () => {
  const button = screen.getByRole('button', { name: 'Arrange' });
  button.focus();
  fireEvent.click(button);
  return within(await screen.findByRole('dialog', { name: 'Arrange this page' }, WAIT));
};
