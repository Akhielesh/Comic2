// The list this device kept from last time: on screen while the current one loads, replaced by it, and never saved from.
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../types';

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  kept: vi.fn(),
  write: vi.fn(),
  list: vi.fn(),
  save: vi.fn(async () => undefined)
}));
vi.mock('../services/supabase', () => ({ supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }) } }, isStoredSession: () => true, getStoredSessionOwnerId: () => 'user-1' }));
vi.mock('../services/libraryCache', () => ({ readLibraryCache: h.kept, writeLibraryCache: h.write }));
vi.mock('../services/db', async (original) => ({ ...(await original<object>()), loadProjectCards: h.list, saveProject: h.save, getImageUrls: vi.fn(async () => new Map()), getImageUrl: vi.fn(async () => undefined) }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, loading: false }) }));
vi.mock('../services/generationManager', () => ({ startBackgroundGeneration: vi.fn(), cancelGeneration: vi.fn() }));

const { useProjectManager } = await import('./useProjectManager');
const { isCardOnly } = await import('../services/db');
const { CARD_STATE } = await import('../services/projectCardState');

const card = (id: string, name: string): Project =>
  ({ id, name, createdAt: 1, updatedAt: 2, userId: 'user-1', state: { panels: [], styleVariants: [], characters: [], items: [], locations: [], scenes: [], comments: [], script: '', studioVersion: 4, [CARD_STATE]: true } }) as unknown as Project;
const names = (projects: Project[]) => projects.map((p) => p.name);
const later = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('My comics, kept on this device', () => {
  it('shows at once, then becomes the current list; only the current one is kept again', async () => {
    const list = later<Project[]>();
    h.kept.mockResolvedValue([card('a', 'As it was')]);
    h.list.mockReturnValue(list.promise);
    const { result } = renderHook(() => useProjectManager());
    await waitFor(() => expect(names(result.current.projects)).toEqual(['As it was']));
    expect(result.current.libraryState).toBe('cached');
    expect(isCardOnly('a')).toBe(true);
    expect(h.write).not.toHaveBeenCalled();

    await act(async () => list.resolve([card('b', 'New since'), card('a', 'As it is')]));
    await waitFor(() => expect(result.current.libraryState).toBe('fresh'));
    expect(names(result.current.projects)).toEqual(['New since', 'As it is']);
    await waitFor(() => expect(h.write).toHaveBeenCalled());
    expect(names(h.write.mock.lastCall![1])).toEqual(['New since', 'As it is']);
    expect(h.save).not.toHaveBeenCalled();
  });

  it('a comic deleted elsewhere is gone once the current list is in, even when the kept one is read late', async () => {
    const kept = later<Project[]>();
    h.kept.mockReturnValue(kept.promise);
    h.list.mockResolvedValue([card('a', 'Still here')]);
    const { result } = renderHook(() => useProjectManager());
    await waitFor(() => expect(result.current.libraryState).toBe('fresh'));
    await act(async () => kept.resolve([card('gone', 'Deleted'), card('a', 'Still here')]));
    expect(names(result.current.projects)).toEqual(['Still here']);
  });

  it('stays, and says it is not current, when the list cannot be read', async () => {
    h.kept.mockResolvedValue([card('a', 'As it was')]);
    const list = later<Project[]>();
    h.list.mockReturnValue(list.promise);
    const { result } = renderHook(() => useProjectManager());
    await waitFor(() => expect(result.current.libraryState).toBe('cached'));
    await act(async () => list.reject(new Error('offline')));
    await waitFor(() => expect(result.current.libraryState).toBe('offline'));
    expect(names(result.current.projects)).toEqual(['As it was']);
    expect(h.write).not.toHaveBeenCalled();
  });
});
