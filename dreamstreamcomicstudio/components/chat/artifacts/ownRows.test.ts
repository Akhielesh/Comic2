// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setBoardSessionUser } from '../../../services/board/owner';
import { evidenceWalks } from '../gallery/evidenceDemos';
import { SAMPLE_GAMES } from '../gallery/gameDemos';
import { SAMPLE_HOMES } from '../gallery/homeDemos';
import { SAMPLE_PRODUCTS } from '../gallery/productDemos';
import { useTripList } from './countdown/useTripList';
import { useMoves } from './evidence/useMoves';
import { useGameChoices } from './games/useGames';
import { usePlan } from './homes/usePlan';
import { ownRows } from './ownRows';
import { useChoices } from './products/choices';

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  setBoardSessionUser(null);
});

// Each card that keeps what a person set, through the hook the card itself uses.
const CARDS: [key: string, use: () => { set: () => void; now: unknown }][] = [
  ['ds.products.v1', () => { const [c, change] = useChoices({ ...SAMPLE_PRODUCTS.compare, id: 'own' }); return { set: () => change({ budget: 77 }), now: c.budget }; }],
  ['ds.games.v1', () => { const [c, change] = useGameChoices({ ...SAMPLE_GAMES.sale, id: 'own' }); return { set: () => change({ most: 77 }), now: c.most }; }],
  ['ds.homes.v1', () => { const p = usePlan({ ...SAMPLE_HOMES.compare, id: 'own', example: undefined }); return { set: () => p.set('price', 777_000), now: p.figures.price }; }],
  ['ds.trip.v1', () => { const l = useTripList('kyoto|2026-10-21'); return { set: () => l.add('Buy a rail pass'), now: l.own }; }],
  ['ds.evidence.v1', () => { const m = useMoves({ ...evidenceWalks, id: 'own', example: undefined }); return { set: () => m.move(evidenceWalks.findings[0].id, 'out'), now: m.moves[evidenceWalks.findings[0].id] }; }]
];

describe('what a person set on a card', () => {
  it.each(CARDS)('%s: the next account on this device sees nothing of it', (key, use) => {
    const { result } = renderHook(use);
    const before = result.current.now;
    act(() => setBoardSessionUser('one'));
    act(() => result.current.set());
    const mine = result.current.now;
    expect(mine).not.toEqual(before);
    const rows = Object.values(JSON.parse(window.localStorage.getItem(key)!)) as { owner: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].owner).toBeTruthy();
    act(() => setBoardSessionUser('two'));
    expect(result.current.now).toEqual(before);
    act(() => setBoardSessionUser(null));
    expect(result.current.now).toEqual(before);
    act(() => setBoardSessionUser('one'));
    expect(result.current.now).toEqual(mine);
  });

  it('is shown to the account that set it, and to no other', () => {
    const rows = ownRows<{ price: number }>('test.rows.a', 5);
    const { result } = renderHook(() => rows.use('card'));
    act(() => setBoardSessionUser('one'));
    act(() => rows.put('card', { price: 1 }));
    expect(result.current?.value).toEqual({ price: 1 });
    act(() => setBoardSessionUser('two'));
    expect(result.current).toBeNull();
    act(() => rows.put('card', { price: 2 }));
    act(() => setBoardSessionUser('one'));
    expect(result.current?.value).toEqual({ price: 1 });
    act(() => setBoardSessionUser(null));
    expect(rows.get('card')).toBeNull();
  });

  it('set while signed out is not handed to the account that signs in next', () => {
    const rows = ownRows<number>('test.rows.b', 5);
    rows.put('card', 7);
    expect(rows.get('card')?.value).toBe(7);
    setBoardSessionUser('one');
    expect(rows.get('card')).toBeNull();
  });

  it('leaves out rows that do not say whose they are, and drops them with the next change', () => {
    window.localStorage.setItem('test.rows.c', JSON.stringify({ card: { at: 1, plan: { own: 1 } }, '|card': { at: 1, value: 3 }, '|other': { at: 2, owner: 'device', value: 4 } }));
    const rows = ownRows<number>('test.rows.c', 5);
    expect(rows.get('card')).toBeNull();
    expect(rows.get('other')?.value).toBe(4);
    rows.put('new', 5);
    expect(Object.keys(JSON.parse(window.localStorage.getItem('test.rows.c')!)).sort()).toEqual(['|new', '|other']);
  });

  it('reads a change from another tab, keeps the latest few, and lets a row go', () => {
    const rows = ownRows<number>('test.rows.d', 2);
    const { result } = renderHook(() => rows.use('x'));
    act(() => {
      window.localStorage.setItem('test.rows.d', JSON.stringify({ '|x': { at: 1, owner: 'device', value: 9 } }));
      window.dispatchEvent(new StorageEvent('storage', { key: 'test.rows.d' }));
    });
    expect(result.current?.value).toBe(9);
    act(() => {
      rows.put('y', 1);
      rows.put('z', 2);
    });
    expect(rows.get('x')).toBeNull();
    rows.put('y', null);
    expect(rows.get('y')).toBeNull();
    expect(rows.get('z')?.value).toBe(2);
  });

  it('keeps a made-up card in the page only, and survives broken storage', () => {
    const rows = ownRows<number>('test.rows.e', 5);
    rows.put('card', 3, { here: true });
    expect(rows.get('card')?.value).toBe(3);
    expect(window.localStorage.getItem('test.rows.e')).toBeNull();
    window.localStorage.setItem('test.rows.e', '[1,');
    expect(rows.get('else')).toBeNull();
  });
});
