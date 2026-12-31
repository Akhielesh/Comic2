import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeckStory } from '../../../../packages/platform-core/src/models/deck';
import { changeDeck, findDeck, forgetDecks, storyOf, useDeck, useDeckNamed } from './deckStore';

const KEY = 'ds.decks.v1';
const story = (title: string, more: Partial<DeckStory> = {}): DeckStory => ({ v: 1, title, size: '16:9', look: 'studio', slides: [{ id: 's1', title }], ...more });
const kept = (): Record<string, unknown> => JSON.parse(localStorage.getItem(KEY) ?? '{}');

beforeEach(() => {
  forgetDecks();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the decks on the page', () => {
  it('are one deck for every copy of a card, and typing in one field is one step back', () => {
    const first = story('Bikes');
    const a = renderHook(() => useDeck('d1', first)).result;
    const b = renderHook(() => useDeck('d1', first)).result;
    act(() => a.current.change({ ...first, title: 'B' }, 'title'));
    act(() => a.current.change({ ...first, title: 'Bi' }, 'title'));
    act(() => b.current.change({ ...first, title: 'Bi', look: 'poster' }));
    expect(a.current.story).toMatchObject({ title: 'Bi', look: 'poster' });
    act(() => a.current.undo());
    expect(b.current.story).toMatchObject({ title: 'Bi', look: 'studio' });
    act(() => b.current.undo());
    expect(a.current).toMatchObject({ story: first, canUndo: false, canRedo: true, changed: false });
    act(() => a.current.redo());
    expect(a.current.story.title).toBe('Bi');
  });

  it('are read again when another account is in this browser', () => {
    const first = story('Bikes');
    const a = renderHook(() => useDeck('d1', first)).result;
    act(() => a.current.change({ ...first, title: 'Mine' }));
    localStorage.removeItem(KEY);
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: null })));
    expect(a.current.story.title).toBe('Bikes');
  });

  it('keep a change in this browser, and nothing of a deck that was not changed or of a sample', () => {
    const first = story('Bikes');
    const a = renderHook(() => useDeck('d1', first)).result;
    expect(kept()).toEqual({});
    act(() => a.current.change({ ...first, title: 'Trams' }));
    expect(kept()).toHaveProperty('d1');
    act(() => a.current.undo());
    expect(kept()).toEqual({});
    const sample = renderHook(() => useDeck('draft-demo', first)).result;
    act(() => sample.current.change({ ...first, title: 'Trams' }));
    expect(kept()).toEqual({});
  });

  it('start again when the card says something else now, and survive a store that is broken or full', () => {
    localStorage.setItem(KEY, '{"d1": {"at": 1, "from": "other", "story": {"v": 1}}}');
    const first = story('Bikes');
    const a = renderHook(() => useDeck('d1', first)).result;
    expect(a.current.story).toBe(first);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    act(() => a.current.change({ ...first, title: 'Trams' }));
    expect(a.current.story.title).toBe('Trams');
    localStorage.clear();
    forgetDecks();
    vi.restoreAllMocks();
    localStorage.setItem(KEY, 'not json');
    expect(renderHook(() => useDeck('d2', first)).result.current.story).toBe(first);
  });

  it('keep the newest twelve and let the oldest go', () => {
    for (let i = 0; i < 14; i++) {
      vi.spyOn(Date, 'now').mockReturnValue(1000 + i);
      const first = story(`Deck ${i}`);
      const a = renderHook(() => useDeck(`d${i}`, first)).result;
      act(() => a.current.change({ ...first, look: 'poster' }));
    }
    expect(Object.keys(kept()).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `d${i + 2}`).sort());
  });

  it('are found by title, the newest first, never the card that asks', () => {
    const bikes = renderHook(() => useDeck('d1', story('The bike plan'))).result;
    const part = renderHook(() => useDeck('part:p1', story('The bike plan', { slides: [{ id: 'x', title: 'New' }] }))).result;
    expect(findDeck('  “the bike plan” ', part.current.key)).toBe(bikes.current.key);
    expect(findDeck('Another plan', part.current.key)).toBeNull();
    const wait = renderHook(() => useDeckNamed('Trams', part.current.key)).result;
    expect(wait.current).toBeNull();
    const trams = renderHook(() => useDeck('d2', story('Trams'))).result;
    expect(wait.current?.key).toBe(trams.current.key);
    act(() => changeDeck(trams.current.key, { ...trams.current.story, title: 'Trams and buses' }));
    // It still answers to the name the chat knows it by.
    expect(wait.current?.story.title).toBe('Trams and buses');
    expect(storyOf('nothing')).toBeNull();
  });
});
