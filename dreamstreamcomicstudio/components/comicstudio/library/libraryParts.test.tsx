// The Library's small parts: a cover that falls back and never moves the page, a shelf's card, and the covers' sizes.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/supabase', () => ({ supabase: { storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://sb.test/${path}` } }) }) } } }));

import { COVER_SIZES } from '../../../services/libraryLayout';
import { ORIGINAL_SLUGS } from '../../../shared/comic/originals';
import { fitCards } from '../../ds/Shelf';
import { LibraryArt } from './LibraryArt';
import { LibraryFeatured } from './LibraryFeatured';
import { LibraryTile } from './LibraryTile';
import { publicCards, type LibraryCard, type PublicProject } from './libraryCards';
import { isLargeText, SHELF_COVER_PX, SHELF_LOOK, textScale } from './shelfLook';

const SLUG = 'AbCdEfGhIjKlMnOpQ';
const row = (extra: Record<string, unknown> = {}): PublicProject =>
  publicCards([{ id: 'c1', name: 'Night Raid', created_at: '2026-10-01T12:00:00Z', updated_at: '2026-10-01T12:00:00Z', is_public: true, content_rating: 'PG', studioVersion: 4, shareSlug: SLUG, publicCover: `pub/${'A'.repeat(22)}/cover.webp`, studioPages: 12, styleCategory: 'noir INK', ...extra }])[0];

describe('a cover', () => {
  it('walks to the next candidate when one fails, then shows the book icon', () => {
    const { container } = render(<LibraryArt sources={['https://sb.test/a.webp', undefined, 'https://sb.test/b.webp']} />);
    const first = container.querySelector('img')!;
    expect(first).toHaveAttribute('src', 'https://sb.test/a.webp');
    expect(first).toHaveAttribute('loading', 'lazy');
    fireEvent.error(first);
    const second = container.querySelector('img')!;
    expect(second).toHaveAttribute('src', 'https://sb.test/b.webp');
    fireEvent.error(second);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.library-no-art svg')).not.toBeNull();
  });

  it('with no candidate is the book icon at once', () => {
    const { container } = render(<LibraryArt sources={[]} />);
    expect(container.querySelector('[data-no-art]')).not.toBeNull();
  });
});

describe('a shelf’s card', () => {
  it('is one link that says the title, with the rating, pages and style beside the art, never on it', () => {
    const { container } = render(<LibraryTile card={row()} onReadComic={vi.fn()} />);
    const link = screen.getByRole('link', { name: 'Read Night Raid' });
    expect(link).toHaveAttribute('href', `/c/${SLUG}`);
    expect(link).toHaveAccessibleDescription('Rated PG · 12 pages · Noir ink');
    expect(container.querySelector('img')!.closest('span')!.textContent).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('continues at the saved page, with how far the reader is', () => {
    const { container } = render(<LibraryTile card={row()} progress resume={{ page: 6, pages: 12 }} onReadComic={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'Continue Night Raid from page 6' })).toHaveAccessibleDescription('Page 6 of 12');
    expect(container.querySelector<HTMLElement>('.library-place > span')!.style.inlineSize).toBe('50%');
  });

  it('says the day it came out when its row says neither pages nor style, and no rating for an unrated one', () => {
    render(<LibraryTile card={{ ...row({ studioPages: 'many', styleCategory: null }), contentRating: undefined }} onReadComic={vi.fn()} />);
    expect(screen.getByRole('link')).toHaveAccessibleDescription(new Date('2026-10-01T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }));
  });

  it('shows landscape art whole', () => {
    const west = { editorial: true, slug: ORIGINAL_SLUGS['glass-hills'], id: 'w', name: 'West', publicOverview: '', authorName: '', pageCount: 20, contentRating: 'PG', publishedAt: 1, createdAt: 1, updatedAt: 1, coverImage: 'https://sb.test/w.webp' } as LibraryCard;
    const { container } = render(<LibraryTile card={west} onReadComic={vi.fn()} />);
    expect(container.querySelector('img')!.className).toContain('object-contain');
  });
});

describe('For you’s card', () => {
  it('says why it is here, then its facts, and shows the overview between them', () => {
    const card = { ...row(), publicOverview: 'A lamp that never goes out.' };
    const { container } = render(<LibraryTile card={card} beside line="Because you read “Moth”" onReadComic={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'Read Night Raid' })).toHaveAccessibleDescription('Because you read “Moth” Rated PG · 12 pages · Noir ink');
    expect(container.querySelector('.library-pick-words')!.lastElementChild).toHaveClass('library-pick-facts');
  });

  it('without a reason is described by its facts, in the same place', () => {
    const { container } = render(<LibraryTile card={row()} beside onReadComic={vi.fn()} />);
    expect(screen.getByRole('link')).toHaveAccessibleDescription('Rated PG · 12 pages · Noir ink');
    expect(container.querySelector('.library-pick-line')).toBeNull();
    expect(container.querySelector('.library-pick-words')!.lastElementChild).toHaveClass('library-pick-facts');
  });
});

describe('the featured comic', () => {
  const book = (key: keyof typeof ORIGINAL_SLUGS) => ({ editorial: true, slug: ORIGINAL_SLUGS[key], id: key, name: key, publicOverview: '', authorName: '', pageCount: 15, contentRating: 'PG', publishedAt: 1, createdAt: 1, updatedAt: 1, coverImage: `https://sb.test/${key}.webp` }) as LibraryCard;

  it.each([['fox', '4/5'], ['table-nine', '40/63'], ['orchard', '']] as const)('%s has its frame in the cover’s own shape before the picture is there', (key, shape) => {
    const { container } = render(<LibraryFeatured card={book(key)} onReadComic={vi.fn()} />);
    expect(container.querySelector<HTMLElement>('.library-featured-frame')!.style.getPropertyValue('--featured-shape')).toBe(shape);
  });
});

describe('larger text', () => {
  afterEach(() => { document.documentElement.style.fontSize = ''; });

  it('makes a shelf’s cards wider with it, never so wide that the next one is out of sight', () => {
    const px = SHELF_LOOK.medium.cardPx as (row: number) => number;
    const usual = px(1200);
    document.documentElement.style.fontSize = '32px';
    expect(textScale()).toBe(2);
    expect(isLargeText()).toBe(true);
    expect(px(1200)).toBeGreaterThan(usual);
    for (const width of [280, 350, 700]) expect(px(width)).toBeLessThan(width);
    document.documentElement.style.fontSize = '18px';
    expect(isLargeText()).toBe(false);
  });
});

describe('the covers’ sizes', () => {
  it('a larger choice is a larger cover at every width, and the next cover always peeks in', () => {
    const at = (size: (typeof COVER_SIZES)[number], width: number) => fitCards(width, (SHELF_LOOK[size].cardPx as (row: number) => number)(width), SHELF_LOOK[size].gapPx!, 20).cardPx;
    // Every row from a 320 px phone's to the widest page's.
    for (let width = 280; width <= 1460; width += 5) {
      expect(at('small', width)).toBeLessThan(at('medium', width));
      expect(at('medium', width)).toBeLessThan(at('large', width));
      expect(at('large', width)).toBeLessThan(width);
    }
    expect(Object.keys(SHELF_COVER_PX)).toEqual([...COVER_SIZES]);
  });
});
