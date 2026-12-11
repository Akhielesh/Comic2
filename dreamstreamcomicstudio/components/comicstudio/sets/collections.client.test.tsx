// Collections on the client (PUB-3): the Library's set shelves and issue labels, Follow surviving storage failures, the
// story link's `?in=` leaving the address bar, the Director's card, and My comics' collection card. Synthetic data.

import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { foldLine, issueLabels, setCardLine, setCardOf, setShelves } from '../library/setShelves';
import { followedSeries, setFollowed } from '../../../services/seriesFollow';
import { takeInParam, useStoryPlace } from '../reader/sets/seriesReader';
import { CollectionCard } from './CollectionCard';
import { collectionCardModel, familyShelves, groupSeries } from './setsModel';

const SLUG = (c: string) => c.repeat(17);
const row = (id: string, kind: unknown, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Set ${id}`,
  content_rating: 'PG',
  shareSlug: SLUG(id.toUpperCase().slice(0, 1)),
  setKind: kind,
  setCount: 3,
  setMembers: [{ s: SLUG('a'), n: 1 }, { s: SLUG('b'), n: 2 }, { s: 'bad', n: 3 }],
  ...extra
});

afterEach(() => vi.restoreAllMocks());

describe('the Library set shelves', () => {
  it('reads only well-formed public set rows; splits them; Kids-friendly keeps G and PG; issue labels come from series', () => {
    const cards = [row('s', 'series'), row('c', 'collection', { content_rating: 'PG-13' }), row('x', 'magazine'), row('y', 'series', { shareSlug: 'short' })].map((r) => setCardOf({ ...r, state: r })).filter(Boolean) as NonNullable<ReturnType<typeof setCardOf>>[];
    expect(cards.map((c) => c.id)).toEqual(['s', 'c']);
    expect(cards[0].members).toEqual([{ s: SLUG('a'), n: 1 }, { s: SLUG('b'), n: 2 }]);
    const all = setShelves(cards, [cards[0]]);
    expect(all.series.map((c) => c.id)).toEqual(['s']);
    expect(all.collections.map((c) => c.id)).toEqual(['c']);
    expect(all.following.map((c) => c.id)).toEqual(['s']);
    expect(setShelves(cards, [], true).collections).toEqual([]); // a PG-13 story keeps the set out of Kids-friendly
    expect(issueLabels(cards).get(SLUG('b'))).toBe('Issue 2 · Set s');
    expect(setCardLine(cards[0])).toBe('Series · 3 issues');
    expect(foldLine(cards[0])).toBe('+2 issues');
    expect(foldLine(cards[1])).toBe('');
  });
});

describe('Follow on this device', () => {
  it('survives storage that throws: nothing followed, and following says it did not stick', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(followedSeries()).toEqual([]);
    expect(setFollowed(SLUG('a'), true)).toBe(false);
  });
  it('keeps at most 24, newest first, and drops what is not a slug', () => {
    vi.restoreAllMocks();
    window.localStorage.setItem('ds.series.follow.v1', JSON.stringify(['bad', SLUG('a')]));
    expect(followedSeries()).toEqual([SLUG('a')]);
    for (let i = 0; i < 30; i += 1) setFollowed(String(i).padStart(17, 'x'), true);
    expect(followedSeries()).toHaveLength(24);
    window.localStorage.removeItem('ds.series.follow.v1');
  });
});

describe('a story read from a collection', () => {
  it('takes `?in=` out of the address bar at once (a copied story link never carries the shelf)', () => {
    window.history.replaceState(null, '', `/c/${SLUG('a')}?p=2&in=${SLUG('c')}`);
    expect(takeInParam()).toBe(SLUG('c'));
    expect(window.location.search).toBe('?p=2');
    window.history.replaceState(null, '', `/c/${SLUG('a')}?in=nope`);
    expect(takeInParam()).toBeNull();
  });

  it('reads the collection once, on opening, and only a collection that lists the story counts', async () => {
    const load = vi.fn(async () => ({ doc: { brief: { title: 'Room 4' }, series: { kind: 'collection', members: [{ slug: SLUG('a'), n: 1, title: 'One', pageCount: 2 }, { slug: SLUG('b'), n: 2, title: 'Two', pageCount: 2 }] } }, urls: {} }));
    const Probe: React.FC<{ slug: string }> = ({ slug }) => {
      const place = useStoryPlace(slug, SLUG('c'), load as never);
      return <p>{place ? `Story ${place.n} of ${place.count} · next ${place.next?.title ?? 'none'}` : 'no place'}</p>;
    };
    const { rerender } = render(<Probe slug={SLUG('a')} />);
    await screen.findByText('Story 1 of 2 · next Two');
    expect(load).toHaveBeenCalledTimes(1);
    rerender(<Probe slug={SLUG('z')} />);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});

describe('the Director’s collection card', () => {
  it('one tap makes it with the stories and the chosen masthead, then opens it', async () => {
    const create = vi.fn(async () => ({ setId: 'set-9' }));
    const open = vi.fn(() => true);
    render(<CollectionCard card={{ type: 'collection', id: 'k', stories: [{ projectId: 'a', title: 'Dragon Days' }, { projectId: 'b', title: 'Night Bus' }], wrapper: 'magazine', mastheads: ['Dragon Days & More', 'Tales of Mira'] }} api={{ create, open }} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Tales of Mira' }));
    fireEvent.click(screen.getByRole('button', { name: /Make the magazine/ }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('set-9'));
    expect(create).toHaveBeenCalledWith({ projectIds: ['a', 'b'], wrapper: 'magazine', family: false, masthead: 'Tales of Mira' });
  });
});

describe('My comics', () => {
  it('a collection is a stack of its stories; its stories keep their own cards; family shelves are found', () => {
    const rows = new Map<string, never>([
      ['c', { set: { kind: 'collection', count: 3, family: true } } as never],
      ['a', { series: undefined } as never]
    ]);
    const { top, groups } = groupSeries([{ id: 'c' }, { id: 'a' }], rows);
    expect(top.map((p) => p.id)).toEqual(['c', 'a']);
    expect(groups.size).toBe(0);
    const model = collectionCardModel({ stage: {}, pending: true, stageWord: '', status: '', next: null, canRead: true }, { count: 3, family: true });
    expect(model).toMatchObject({ stageWord: 'Family shelf', status: '3 stories', canRead: false, series: { count: 3 } });
    expect(familyShelves([{ id: 'c' }, { id: 'a' }], rows).map((p) => p.id)).toEqual(['c']);
  });
});
