// The Library's set shelves (PUB-3), rendered: one query that names only columns every Library list already reads
// (projects has no published_at), loading and error states with Retry, and the shelves once the rows arrive.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GALLERY_CARD_SELECT } from '../../../services/db';
import { SET_SELECT, SetShelves } from './SetShelves';
import type { SetShelfCard } from './setShelves';

afterEach(() => cleanup());
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const SLUG = (c: string) => c.repeat(17);

describe('the set query', () => {
  it('reads plain columns the gallery already reads, and the publish time from the mirrored state', () => {
    const plain = (select: string) => select.split(',').filter((c) => !c.includes(':')).map((c) => c.trim());
    const known = new Set(plain(GALLERY_CARD_SELECT));
    for (const column of plain(SET_SELECT)) expect(known.has(column), column).toBe(true);
    expect(SET_SELECT).not.toMatch(/published_at/);
    expect(SET_SELECT).toContain('publishedAt:state->publishedAt');
  });
});

describe('SetShelves', () => {
  it('shows its error with Retry, then the shelves', async () => {
    const card = (id: string, kind: 'series' | 'collection', name: string): SetShelfCard => ({ id, slug: SLUG(id), name, kind, count: 2, members: [{ s: SLUG('x'), n: 1 }], rating: 'G' });
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ rows: [card('s', 'series', 'Moon Pirates'), card('c', 'collection', 'Room 4 Monthly')], followed: [] });
    render(<SetShelves load={load} />);
    await flush();
    fireEvent.click(screen.getAllByRole('button', { name: /Retry|Try again/ })[0]);
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading', { level: 2, name: 'Series and collections' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Moon Pirates' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Room 4 Monthly' })).toBeInTheDocument();
  });

  it('with few of either kind is one row, each card with its words beside the cover; with enough of both it is two', async () => {
    const card = (n: number, kind: 'series' | 'collection'): SetShelfCard => ({ id: `${kind}-${n}`, slug: SLUG(String.fromCharCode(97 + n)), name: `${kind} ${n}`, kind, count: 2, members: [{ s: SLUG('x'), n: 1 }], rating: 'G' });
    const of = (series: number, collections: number) => ({ rows: [...Array.from({ length: series }, (_, n) => card(n, 'series')), ...Array.from({ length: collections }, (_, n) => card(n, 'collection'))], followed: [] });
    const rows = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    const first = render(<SetShelves load={vi.fn().mockResolvedValue(of(2, 1))} />);
    await flush();
    expect(rows()).toEqual(['Series and collections']);
    expect(document.querySelectorAll('a.library-pick .library-pick-words h3')).toHaveLength(3);
    first.unmount();
    const second = render(<SetShelves load={vi.fn().mockResolvedValue(of(4, 1))} />);
    await flush();
    expect(rows()).toEqual(['Series and collections']);
    expect(document.querySelector('.library-pick')).toBeNull();
    second.unmount();
    render(<SetShelves load={vi.fn().mockResolvedValue(of(4, 4))} />);
    await flush();
    expect(rows()).toEqual(['Series', 'Collections and magazines']);
  });
});
