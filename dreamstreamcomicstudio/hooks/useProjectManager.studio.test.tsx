import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from '../types';

const db = vi.hoisted(() => {
  const mock = {
    loadProjects: vi.fn(),
    // The list as the library reads it (EGRESS-DB E1). These rows stand for comics already held in full
    // (isCardOnly is false, and no state carries the card marker), so this suite pins the v4 rules alone; the card
    // rules have their own tests (useProjectManager.test.ts, services/db.projectCards.test.ts).
    loadProjectCards: vi.fn(async () => mock.loadProjects()),
    loadProjectState: vi.fn(),
    isCardOnly: vi.fn(() => false),
    isCardState: vi.fn(() => false),
    markCardOnly: vi.fn(),
    markStateLoaded: vi.fn(),
    CARD_STATE: Symbol.for('dreamstream.projectCardState'),
    PROJECT_CARD_STATE_KEYS: ['studioVersion', 'pipelineMode', 'panels'],
    saveProject: vi.fn(),
    deleteProject: vi.fn(),
    getImageUrl: vi.fn(),
    saveImage: vi.fn(),
    createGenerationNotification: vi.fn()
  };
  return mock;
});

vi.mock('../services/db', () => db);
vi.mock('../services/generationManager', () => ({ startBackgroundGeneration: vi.fn(), cancelGeneration: vi.fn() }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-1' }, loading: false }) }));

import { useProjectManager } from './useProjectManager';

const NOW = Date.UTC(2026, 9, 21);

/** The listing state the server mirrors onto a v4 projects row (store.ts buildLegacyProjectState). */
const studioRow = (): Project => ({
  id: 'studio-1',
  name: 'Spice Market',
  createdAt: NOW,
  updatedAt: NOW,
  state: {
    studioVersion: 4,
    pipelineMode: 'classic',
    step: 0,
    maxStepReached: 0,
    script: '',
    scenes: [],
    panels: [],
    characters: [],
    items: [],
    locations: [],
    styleVariants: [],
    stylePrompt: 'ink wash',
    styleCategory: 'Ink',
    styleAspectRatio: '2:3',
    imageResolution: '2K',
    layoutType: 'classic',
    overview: 'Rivals cook.',
    studioPages: 6,
    studioRendered: 2,
    coverImageId: 'u/user-1/p/studio-1/img/page1.webp'
  } as unknown as ComicState
});

const classicRow = (): Project => ({
  id: 'classic-1',
  name: 'Old Wizard Comic',
  createdAt: NOW,
  updatedAt: NOW,
  state: {
    step: 0,
    maxStepReached: 0,
    script: 'Once upon a time.',
    scenes: [],
    panels: [],
    characters: [],
    items: [],
    locations: [],
    styleVariants: [],
    stylePrompt: '',
    styleCategory: '',
    styleAspectRatio: '1:1',
    imageResolution: '1K',
    layoutType: 'grid'
  }
});

beforeEach(() => {
  vi.clearAllMocks();
  db.loadProjects.mockResolvedValue([studioRow(), classicRow()]);
  db.saveProject.mockResolvedValue(undefined);
  db.deleteProject.mockResolvedValue(undefined);
  db.getImageUrl.mockImplementation(async (path: string) => `https://signed.example/${path}`);
});

const loaded = async () => {
  const hook = renderHook(() => useProjectManager());
  await waitFor(() => expect(hook.result.current.projectsLoaded).toBe(true));
  await waitFor(() => expect(hook.result.current.projects).toHaveLength(2));
  return hook;
};

describe('useProjectManager: the library shows before its covers', () => {
  const cover = 'u/user-1/p/studio-1/img/page1.webp';
  const studioOf = (hook: { result: { current: ReturnType<typeof useProjectManager> } }) => hook.result.current.projects.find((p) => p.id === 'studio-1')!;

  it('lists the comics, loaded and fresh, while no cover has been signed', async () => {
    db.getImageUrl.mockReturnValue(new Promise(() => undefined));
    const hook = await loaded();
    expect(hook.result.current.libraryState).toBe('fresh');
    expect(studioOf(hook).name).toBe('Spice Market');
    expect(studioOf(hook).state.coverImageUrl).toBeUndefined();
  });

  it('lays a cover over its card when it lands, whatever happened to the title meanwhile, but not over another picture', async () => {
    let sign!: (url: string) => void;
    db.getImageUrl.mockReturnValue(new Promise((resolve) => { sign = resolve; }));
    const hook = await loaded();
    act(() => hook.result.current.updateProject('studio-1', { name: 'Renamed' }));
    await act(async () => { sign('https://signed.example/late'); });
    await waitFor(() => expect(studioOf(hook).state.coverImageUrl).toBe('https://signed.example/late'));
    expect(studioOf(hook).name).toBe('Renamed');

    // Its picture changed while the next link was being signed: that link is for the old one, and is dropped.
    db.getImageUrl.mockReturnValue(new Promise((resolve) => { sign = resolve; }));
    await act(async () => { await hook.result.current.reloadProjects(); });
    act(() => hook.result.current.updateProject('studio-1', (prev) => ({ state: { ...prev.state, coverImageId: 'u/user-1/p/studio-1/img/other.webp', coverImageUrl: undefined } })));
    await act(async () => { sign('https://signed.example/wrong'); });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(studioOf(hook).state.coverImageUrl).toBeUndefined();
  });

  it('keeps the covers on screen while a reload signs them again', async () => {
    const hook = await loaded();
    await waitFor(() => expect(studioOf(hook).state.coverImageUrl).toContain(cover));
    db.getImageUrl.mockReturnValue(new Promise(() => undefined));
    await act(async () => { await hook.result.current.reloadProjects(); });
    expect(studioOf(hook).state.coverImageUrl).toContain(cover);
  });

  it('says the list could not be read instead of looking empty', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.loadProjects.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useProjectManager());
    await waitFor(() => expect(result.current.projectsLoaded).toBe(true));
    expect(result.current.libraryState).toBe('offline');
  });
});

describe('useProjectManager — Comic Studio v4 rows', () => {
  it('signs only the cover thumbnail and never rewrites the server-mirrored state on load', async () => {
    const { result } = await loaded();
    const studio = result.current.projects.find((p) => p.id === 'studio-1')!;

    expect(studio.state.coverImageUrl).toBe('https://signed.example/u/user-1/p/studio-1/img/page1.webp');
    expect(db.getImageUrl).toHaveBeenCalledWith('u/user-1/p/studio-1/img/page1.webp', expect.objectContaining({ transform: expect.any(Object) }));
    // Untouched mirror: no classic flow migration fields were grafted on.
    const state = studio.state as unknown as Record<string, unknown>;
    expect(state.studioVersion).toBe(4);
    expect(state.studioRendered).toBe(2);
    expect(state.agentRun).toBeUndefined();
    expect(state.flowVersion).toBeUndefined();
    expect(state.layoutType).toBe('classic');

    // Listing saves nothing (EGRESS-DB E1: a classic row migrates, and saves its repaired state, when it is
    // opened); the v4 row is never saved.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(db.saveProject).not.toHaveBeenCalled();
  });

  it('keeps a studio row listed when its cover cannot be signed', async () => {
    db.getImageUrl.mockImplementation(async (path: string) => {
      if (path.includes('/p/studio-1/')) throw new Error('offline');
      return `https://signed.example/${path}`;
    });
    const { result } = await loaded();
    const studio = result.current.projects.find((p) => p.id === 'studio-1')!;
    expect(studio.state.coverImageUrl).toBeUndefined();
  });

  it('skips the heavy asset hydration for studio rows', async () => {
    const { result } = await loaded();
    db.getImageUrl.mockClear();
    let hydrated: Project | undefined;
    await act(async () => {
      hydrated = await result.current.hydrateProjectAssets('studio-1');
    });
    expect(hydrated?.id).toBe('studio-1');
    expect(db.getImageUrl).not.toHaveBeenCalled();
    expect(db.saveProject.mock.calls.map(([p]) => (p as Project).id)).not.toContain('studio-1');
  });

  it('refuses to duplicate a studio comic (its document lives server-side)', async () => {
    const { result } = await loaded();
    await act(async () => {
      await result.current.duplicateProject('studio-1');
    });
    expect(result.current.projects).toHaveLength(2);

    await act(async () => {
      await result.current.duplicateProject('classic-1');
    });
    expect(result.current.projects).toHaveLength(3);
    expect(result.current.projects[0].name).toBe('Old Wizard Comic (Copy)');
  });

  it('deletes studio comics like any project row (comic_docs cascades server-side)', async () => {
    const { result } = await loaded();
    act(() => result.current.deleteProject('studio-1'));
    expect(result.current.projects.map((p) => p.id)).toEqual(['classic-1']);
    expect(db.deleteProject).toHaveBeenCalledWith('studio-1');
  });

  it('never applies a client visibility change to a studio comic (P0-SEC)', async () => {
    const { result } = await loaded();
    act(() => result.current.updateProject('studio-1', { isPublic: true, publishedAt: 123, name: 'Renamed' }));
    const studio = result.current.projects.find((p) => p.id === 'studio-1')!;
    expect(studio.name).toBe('Renamed');
    expect(studio.isPublic).toBeFalsy();
    expect(studio.publishedAt).toBeUndefined();

    act(() => result.current.updateProject('classic-1', (prev) => ({ isPublic: !prev.isPublic })));
    expect(result.current.projects.find((p) => p.id === 'classic-1')!.isPublic).toBe(true);
  });
});
