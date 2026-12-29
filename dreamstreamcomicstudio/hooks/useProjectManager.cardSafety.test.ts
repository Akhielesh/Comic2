// EGRESS-DB E1 review findings: a library card (a state subset) must never become the source of a saved change.
// - A comic that failed to open is shown by App from its card: every change computed there is refused, and no load
//   is started that would let it land on the full state (review: safety 1, security 1).
// - A reload never replaces a full comic with its card, keeps one this tab is still saving, and takes the row
//   columns the server writes (safety 2, 4).
// - An update queued on a card that sets a key the card lacks to a value computed from the card is dropped.
// - The notice is placed by a fixed element (security 2).
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../types';
import { fakeSupabase } from '../services/projectRows.testkit';
import { assignImageTags, collectStateImageEntries } from '../services/imageTags';
import { TOAST } from '../components/chat/studioDesign';

vi.mock('../services/supabase', async () => ({ supabase: (await import('../services/projectRows.testkit')).fakeSupabase.client, getAuthPersistMode: () => 'session' }));
vi.mock('../services/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/db')>()),
  getImageUrl: vi.fn(async (id: string) => `https://signed.test/${id}`),
  createGenerationNotification: vi.fn(async () => undefined)
}));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: fakeSupabase.state.userId }, loading: false }) }));
vi.mock('../services/generationManager', () => ({ startBackgroundGeneration: vi.fn(), cancelGeneration: vi.fn() }));

const { useProjectManager, STATE_LOAD_FAILED, STATE_NOT_OPENED_SAVE, PROJECT_NOTICE_ID, OPEN_RETRY_DELAYS_MS } = await import('./useProjectManager');
const { isCardOnly, isCardState } = await import('../services/db');
const { getImageUrl } = await import('../services/db');
const { ProjectStateLoadError, resolveProjectOpen } = await import('../services/projectOpen');

const VERSIONS = [{ id: 'v1', name: 'Old', createdAt: 1, state: { script: 'an older draft' } }];
const TAGS = { 'user-1/p1.png': { imageId: 'user-1/p1.png', tag: 'PANEL-0007', category: 'PANEL', createdAt: 1 } };
const STYLE = { source: 'image', referenceDataUrl: 'data:image/png;base64,AAAA', brief: 'ink', tags: ['noir'], confirmed: true };
const fullState = {
  pipelineMode: 'classic', flowVersion: 4, step: 6, maxStepReached: 7, script: 'Script', scenes: [], overview: '', comments: [],
  isFeatured: false, panels: [{ id: 'p1', imageId: 'user-1/p1.png' }], styleVariants: [], characters: [], items: [], locations: [],
  layoutType: 'grid', textLayout: 'caption', styleCategory: 'noir', styleAspectRatio: '2:3', imageResolution: '2K',
  agentRun: { events: [] }, imageTags: TAGS, imageTagCounters: { PANEL: 7 }, versions: VERSIONS,
  pageStudio: { stage: 'edit', style: STYLE, layout: { source: 'preset' }, pages: [{ id: 'pg1', imageId: 'user-1/pg1.png' }], activePageId: 'pg1' }
};
const OLD = '2026-10-05T00:00:00.000Z';
const row = (over: Record<string, unknown> = {}) => ({
  id: 'c1', user_id: 'user-1', name: 'Comic', cover_image_url: null, is_public: true, is_forced_private: false, content_rating: null,
  likes_count: 0, views_count: 0, created_at: '2026-10-01T00:00:00.000Z', updated_at: OLD, state: fullState, ...over
});
const stored = () => fakeSupabase.state.tables.projects[0] as Record<string, any>;
const saves = () => fakeSupabase.state.writes.filter((u) => u.table === 'projects').map((u) => u.row as Record<string, any>);
const stateLoads = () => fakeSupabase.queriesOn('projects').filter((q) => q.columns === 'state,updated_at');
const isStateLoad = (q: { columns: string }) => q.columns === 'state,updated_at';
const failStateLoads = (times: number) => {
  for (let i = 0; i < times; i += 1) fakeSupabase.state.failures.push({ when: isStateLoad, error: { code: '57014', message: 'statement timeout' } });
};
const gate = (when: (q: { table: string; columns: string }) => boolean) => {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  fakeSupabase.state.gates.push({ when, release: released });
  return release;
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const notice = () => document.getElementById(PROJECT_NOTICE_ID);
const ALL_ATTEMPTS = OPEN_RETRY_DELAYS_MS.length + 1;
const RETRIES_MS = OPEN_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);

const mount = async () => {
  const hook = renderHook(() => useProjectManager());
  await waitFor(() => expect(hook.result.current.projects).toHaveLength(1));
  return hook;
};
type Hook = Awaited<ReturnType<typeof mount>>;
const listed = (hook: Hook) => hook.result.current.projects[0];

/** Opens the comic the way App does; returns what App then shows (the card, after a failed open). */
const openFails = async (hook: Hook) => {
  failStateLoads(ALL_ATTEMPTS);
  await act(async () => {
    await hook.result.current.hydrateProjectAssets('c1').catch(() => undefined);
  });
  return listed(hook);
};
/** Opens the comic and waits for the save its flow migration makes on open (hydrateProject). */
const openAndSettle = async (hook: Hook) => {
  await act(async () => {
    await hook.result.current.hydrateProjectAssets('c1');
  });
  await waitFor(() => expect(saves()).toHaveLength(1));
  await sleep(20);
};

beforeEach(() => {
  fakeSupabase.reset();
  fakeSupabase.state.tables.projects = [row()];
  fakeSupabase.state.tables.profiles = [];
});
afterEach(() => notice()?.remove());

describe('a comic that failed to open (App shows its card in the workspace)', () => {
  it('an open retries a failed load while the app shows its loader: a blip opens the full comic', async () => {
    const hook = await mount();
    failStateLoads(1);
    let opened: Project | undefined;
    await act(async () => {
      opened = await hook.result.current.hydrateProjectAssets('c1');
    });
    expect(stateLoads()).toHaveLength(2);
    expect((opened!.state as any).versions).toEqual(VERSIONS);
    expect(isCardState(listed(hook).state)).toBe(false);
    expect(notice()).toBeNull();
  });

  it('after every retry fails it says so and keeps the card', async () => {
    const hook = await mount();
    const card = await openFails(hook);
    expect(stateLoads()).toHaveLength(ALL_ATTEMPTS);
    expect(isCardState(card.state)).toBe(true);
    expect(notice()).toHaveTextContent(STATE_LOAD_FAILED);
  }, 10_000);

  it('the image-tag rebuild, Save version, Next step and a Page Studio style patch made on the card are refused, start no load, and say so', async () => {
    const hook = await mount();
    const card = await openFails(hook);
    const cardState = card.state as any;
    // ComicEditor's image-tag effect: tags assigned from the card's (absent) map.
    const { tags, counters } = assignImageTags(cardState.imageTags || {}, cardState.imageTagCounters || {}, collectStateImageEntries(card.state));
    // ComicEditor's Save version (appendVersion reads `state.versions || []`) and Next step (Math.max on a missing key).
    const versions = [...(cardState.versions || []), { id: 'v2', name: 'New', createdAt: 2, state: {} }];
    const maxStepReached = Math.max(cardState.maxStepReached, 7);
    // PageStudio's patchStyle: `{ ...ps.style, ...next }` with ps from DEFAULT_STATE on a card.
    const ps = { style: {}, ...(cardState.pageStudio || {}) };
    act(() => {
      hook.result.current.updateProject('c1', (prev) => ({ state: { ...prev.state, imageTags: tags, imageTagCounters: counters } }));
      hook.result.current.updateProject('c1', (prev) => ({ state: { ...prev.state, versions } as any }));
      hook.result.current.updateProject('c1', (prev) => ({ state: { ...prev.state, step: 7, maxStepReached } }));
      hook.result.current.updateProject('c1', (prev) => ({
        state: { ...prev.state, pageStudio: { ...(prev.state.pageStudio || {}), style: { ...ps.style, prompt: 'brush' } } as any }
      }));
    });
    expect(notice()).toHaveTextContent(STATE_NOT_OPENED_SAVE);
    await sleep(800);
    expect(stateLoads()).toHaveLength(ALL_ATTEMPTS);
    expect(saves()).toHaveLength(0);
    expect(stored().state).toEqual(fullState);
  }, 10_000);

  it('a stale closure from the card landing later is refused too: nothing in between loaded the full state', async () => {
    const hook = await mount();
    const card = await openFails(hook);
    const ps = { style: {}, ...((card.state as any).pageStudio || {}) }; // captured when an analysis started on the card
    act(() => hook.result.current.updateProject('c1', { name: 'Renamed' }));
    await sleep(300);
    act(() => hook.result.current.updateProject('c1', (prev) => ({
      state: { ...prev.state, pageStudio: { ...(prev.state.pageStudio || {}), style: { ...ps.style, brief: 'new brief' } } as any }
    })));
    await sleep(800);
    expect(saves()).toHaveLength(0);
    expect(stateLoads()).toHaveLength(ALL_ATTEMPTS);
    expect(stored().state.pageStudio.style).toEqual(STYLE);
  }, 10_000);

  it('opening it again loads it; changes then save over the full comic', async () => {
    const hook = await mount();
    await openFails(hook);
    let opened: Project | undefined;
    await act(async () => {
      opened = await hook.result.current.hydrateProjectAssets('c1');
    });
    expect((opened!.state as any).versions).toEqual(VERSIONS);
    const before = saves().length;
    act(() => hook.result.current.updateProject('c1', (prev) => ({
      state: { ...prev.state, versions: [...((prev.state as any).versions || []), { id: 'v2', name: 'New', createdAt: 2, state: {} }] } as any
    })));
    await waitFor(() => expect(saves().length).toBeGreaterThan(before), { timeout: 2000 });
    const saved = saves()[saves().length - 1];
    expect(saved.state.versions.map((v: { id: string }) => v.id)).toEqual(['v1', 'v2']);
    expect(saved.state.imageTags).toEqual(TAGS);
    expect(saved.state.pageStudio.style).toEqual(STYLE);
    expect(saved.state.maxStepReached).toBe(7);
  }, 10_000);
});

describe('an update queued on a library card (the dashboard, the info modal)', () => {
  it('an image-tag map computed from the card is dropped; a change computed from the comic applies', async () => {
    const hook = await mount();
    const card = listed(hook);
    expect(isCardState(card.state)).toBe(true);
    // ProjectInfoModal's effect: tags assigned from the card's (absent) map, outside the updater.
    const { tags, counters } = assignImageTags(card.state.imageTags || {}, card.state.imageTagCounters || {}, collectStateImageEntries(card.state));
    const comment = { id: 'n1', text: 'Nice', createdAt: 3, likes: 0, dislikes: 0 };
    act(() => {
      hook.result.current.updateProject('c1', (prev) => ({ state: { ...prev.state, imageTags: tags, imageTagCounters: counters } }));
      hook.result.current.updateProject('c1', (prev) => ({ state: { ...prev.state, comments: [...(prev.state.comments || []), comment] } }));
      hook.result.current.updateProject('c1', (prev) => ({ state: { ...prev.state, isFeatured: !prev.state.isFeatured } }));
    });
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 2000 });
    const saved = saves()[0].state;
    expect(saved.imageTags).toEqual(TAGS);
    expect(saved.imageTagCounters).toEqual({ PANEL: 7 });
    expect(saved.comments).toEqual([comment]);
    expect(saved.isFeatured).toBe(true);
    expect(saved.versions).toEqual(VERSIONS);
  });
});

describe('a reload never replaces a full comic with its card', () => {
  it('keeps remote edits and lets the creator save their conflicting version separately in private', async () => {
    const hook = await mount();
    await openAndSettle(hook);
    Object.assign(stored(), { name: 'On the tablet', updated_at: '2026-11-23T12:21:00.123456Z' });
    act(() => hook.result.current.updateProject('c1', { name: 'On this tab' }));
    await waitFor(() => expect(hook.result.current.saveIssue?.conflict).toBe(true));
    expect(stored().name).toBe('On the tablet');
    await act(async () => { await hook.result.current.recoverSave('c1'); });
    expect(fakeSupabase.state.tables.projects).toHaveLength(2);
    expect(stored().name).toBe('On the tablet');
    expect(fakeSupabase.state.tables.projects[1]).toMatchObject({ name: 'On this tab (recovered edits)', is_public: false, user_id: 'user-1' });
    expect(hook.result.current.saveIssue).toBeNull();
  });

  it('recovers a failed write on reconnect and keeps only the latest local edits', async () => {
    const hook = await mount();
    await openAndSettle(hook);
    fakeSupabase.state.failures.push({ when: q => q.table === 'projects' && q.columns === '', error: { message: 'offline' } });
    act(() => hook.result.current.updateProject('c1', { name: 'Offline edit' }));
    await waitFor(() => expect(hook.result.current.saveIssue?.conflict).toBe(false));
    expect(stored().name).toBe('Comic');
    act(() => window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(stored().name).toBe('Offline edit'));
    expect(hook.result.current.saveIssue).toBeNull();
  });

  it('drops the previous account’s delayed library response after a switch', async () => {
    const hook = await mount();
    const release = gate(q => q.table === 'projects' && q.columns.includes('state->'));
    let first!: Promise<void>;
    act(() => { first = hook.result.current.reloadProjects(); });
    await waitFor(() => expect(fakeSupabase.queriesOn('projects').filter(q => q.columns.includes('state->')).length).toBeGreaterThan(1));
    fakeSupabase.state.userId = 'user-2';
    fakeSupabase.state.tables.projects.push(row({ id: 'second-comic', user_id: 'user-2', name: 'Second account' }));
    hook.rerender();
    expect(hook.result.current.projects).toEqual([]);
    release();
    await act(async () => { await first; });
    await waitFor(() => expect(hook.result.current.projects.map(p => p.name)).toEqual(['Second account']));
  });
  it('a list asked for before this tab\'s save landed keeps the comic full: no stale flag, no second load', async () => {
    const hook = await mount();
    await openAndSettle(hook);
    const loadsBefore = stateLoads().length;
    const releaseList = gate((q) => q.table === 'projects' && q.columns.includes('state->'));
    let reload: Promise<void> | undefined;
    act(() => {
      reload = hook.result.current.reloadProjects();
    });
    act(() => hook.result.current.updateProject('c1', { name: 'Typed' }));
    await waitFor(() => expect(saves()).toHaveLength(2), { timeout: 2000 });
    await sleep(20);
    // The list's snapshot predates that save: the row it returns still has the older time.
    const savedRevision = stored().updated_at;
    stored().updated_at = OLD;
    releaseList();
    await act(async () => {
      await reload;
    });
    // Only the list response was stale. The next conditional write sees the committed row.
    stored().updated_at = savedRevision;
    expect(isCardOnly('c1')).toBe(false);
    expect(listed(hook).name).toBe('Typed');
    expect((listed(hook).state as any).versions).toEqual(VERSIONS);
    act(() => hook.result.current.updateProject('c1', { name: 'Again' }));
    await waitFor(() => expect(saves()).toHaveLength(3), { timeout: 2000 });
    expect(stateLoads()).toHaveLength(loadsBefore);
  });

  it('a save still in flight during a reload keeps the comic full, so no edit is lost to a reload of the older row', async () => {
    const hook = await mount();
    await openAndSettle(hook);
    const releaseSave = gate((q) => q.table === 'projects' && q.columns === '');
    act(() => hook.result.current.updateProject('c1', (prev) => ({ state: { ...prev.state, overview: 'First edit' } })));
    await sleep(650); // the debounce has fired: the upsert is on the wire (held by the gate)
    await act(async () => {
      await hook.result.current.reloadProjects();
    });
    expect(isCardOnly('c1')).toBe(false);
    expect(isCardState(listed(hook).state)).toBe(false);
    act(() => hook.result.current.updateProject('c1', (prev) => ({ state: { ...prev.state, script: 'Second edit' } })));
    releaseSave();
    await waitFor(() => expect(saves()).toHaveLength(3), { timeout: 2000 });
    expect(stored().state.overview).toBe('First edit');
    expect(stored().state.script).toBe('Second edit');
    expect(stored().state.versions).toEqual(VERSIONS);
  });
});

describe('a kept full comic takes the row columns the server writes', () => {
  it('a moderation hold (is_public false, no updated_at bump) is not undone by the next save', async () => {
    const hook = await mount();
    await openAndSettle(hook);
    // safety/store.ts forcePrivate: update({ is_public: false, is_forced_private: true }) without updated_at.
    Object.assign(stored(), { is_public: false, is_forced_private: true });
    await act(async () => {
      await hook.result.current.reloadProjects();
    });
    expect(listed(hook).isPublic).toBe(false);
    act(() => hook.result.current.updateProject('c1', { name: 'Edit after hold' }));
    await waitFor(() => expect(saves()).toHaveLength(2), { timeout: 2000 });
    // In production projects_guard_client_writes refuses is_public true on a held row (42501), every save after it.
    expect(saves()[1].is_public).toBe(false);
  });

  it('a row made public elsewhere (an older public comic, another tab), and new counters, are kept', async () => {
    fakeSupabase.state.tables.projects = [row({ is_public: false })];
    const hook = await mount();
    await openAndSettle(hook);
    Object.assign(stored(), { is_public: true, likes_count: 4, views_count: 9 });
    await act(async () => {
      await hook.result.current.reloadProjects();
    });
    expect(listed(hook)).toMatchObject({ isPublic: true, likesCount: 4, viewsCount: 9 });
    act(() => hook.result.current.updateProject('c1', { name: 'Edit after share' }));
    await waitFor(() => expect(saves()).toHaveLength(2), { timeout: 2000 });
    // The stale private copy would have sent is_public: false and unpublished it; the save leaves it as stored (a
    // classic save never sends true).
    expect('is_public' in saves()[1]).toBe(false);
    expect(stored().is_public).toBe(true);
  });

  it('a visibility change made here and not yet saved wins over the list (Make private)', async () => {
    fakeSupabase.state.tables.projects = [row({ is_public: true })];
    const hook = await mount();
    await openAndSettle(hook);
    act(() => hook.result.current.updateProject('c1', { isPublic: false }));
    await act(async () => {
      await hook.result.current.reloadProjects();
    });
    expect(listed(hook).isPublic).toBe(false);
    await waitFor(() => expect(saves()).toHaveLength(2), { timeout: 2000 });
    expect(saves()[1].is_public).toBe(false);
    expect(stored().is_public).toBe(false);
  });
});

describe('App after a failed open (resolveProjectOpen on the real hook): it stays on the library with the error', () => {
  /** The open as App runs it (handleOpenProject / navigateToReader). */
  const openAsApp = (hook: Hook) => resolveProjectOpen(() => hook.result.current.hydrateProjectAssets('c1'), () => listed(hook));

  it('the full state did not load: nothing is opened, the error is on screen, the card stays, nothing is saved', async () => {
    const hook = await mount();
    failStateLoads(ALL_ATTEMPTS);
    let opened: Awaited<ReturnType<typeof openAsApp>> | undefined;
    await act(async () => {
      opened = await openAsApp(hook);
    });
    // No project is handed to the app, so it has nothing to open: it stays where it was (the library).
    expect(opened).toEqual({ outcome: 'stayed' });
    expect(notice()).toHaveTextContent(STATE_LOAD_FAILED);
    expect(notice()!.firstElementChild!.getAttribute('role')).toBe('alert');
    expect(isCardState(listed(hook).state)).toBe(true);
    expect(saves()).toHaveLength(0);
  }, 10_000);

  it('the hook rejects that open with ProjectStateLoadError (the comic, the cause, the words on screen)', async () => {
    const hook = await mount();
    failStateLoads(ALL_ATTEMPTS);
    let thrown: unknown;
    await act(async () => {
      thrown = await hook.result.current.hydrateProjectAssets('c1').then(() => undefined, (error: unknown) => error);
    });
    expect(thrown).toBeInstanceOf(ProjectStateLoadError);
    expect((thrown as InstanceType<typeof ProjectStateLoadError>).projectId).toBe('c1');
    expect((thrown as InstanceType<typeof ProjectStateLoadError>).message).toBe(STATE_LOAD_FAILED);
    expect((thrown as InstanceType<typeof ProjectStateLoadError>).cause).toMatchObject({ code: '57014' });
  }, 10_000);

  it('opening it again retries: once the state loads, the whole comic opens', async () => {
    const hook = await mount();
    failStateLoads(ALL_ATTEMPTS);
    await act(async () => {
      await openAsApp(hook);
    });
    let opened: Awaited<ReturnType<typeof openAsApp>> | undefined;
    await act(async () => {
      opened = await openAsApp(hook);
    });
    expect(opened!.outcome).toBe('opened');
    const project = (opened as { project: Project }).project;
    expect(isCardState(project.state)).toBe(false);
    expect((project.state as any).versions).toEqual(VERSIONS);
  }, 10_000);

  it('only the image signing failed: the comic is whole, so it still opens (best-effort), with no "could not load" error', async () => {
    const hook = await mount();
    vi.mocked(getImageUrl).mockRejectedValueOnce(new Error('sign failed'));
    let opened: Awaited<ReturnType<typeof openAsApp>> | undefined;
    await act(async () => {
      opened = await openAsApp(hook);
    });
    expect(opened!.outcome).toBe('opened-best-effort');
    // What the workspace then shows is the full comic the hook holds, never the card.
    expect(isCardState(listed(hook).state)).toBe(false);
    expect((listed(hook).state as any).versions).toEqual(VERSIONS);
    expect(notice()).toBeNull();
  });
});

describe('Make private (Project info) settles with the save that carries it', () => {
  const isSave = (q: { table: string; columns: string; filters: string[] }) =>
    q.table === 'projects' && q.columns === '' && q.filters.some((f) => f.startsWith('updated_at=eq.'));
  const attempt = async (hook: Hook) => {
    let outcome: 'saved' | 'refused' = 'saved';
    await act(async () => {
      await hook.result.current.makeProjectPrivate('c1').catch(() => {
        outcome = 'refused';
      });
    });
    return outcome;
  };

  it('a library card whose state cannot load: it rejects, nothing is saved, and the row stays public', async () => {
    const hook = await mount();
    expect(isCardState(listed(hook).state)).toBe(true);
    failStateLoads(1);
    expect(await attempt(hook)).toBe('refused');
    expect(saves()).toHaveLength(0);
    expect(stored().is_public).toBe(true);
    expect(listed(hook).isPublic).toBe(true);
  });

  it('a library card: it loads the full state, saves at once (no debounce) and resolves once the row is private', async () => {
    const hook = await mount();
    expect(await attempt(hook)).toBe('saved');
    expect(saves()).toHaveLength(1);
    expect(saves()[0].is_public).toBe(false);
    expect(stored().is_public).toBe(false);
    // The whole comic was saved, never its card.
    expect((stored().state as any).versions).toEqual(VERSIONS);
    expect((stored().state as any).pageStudio).toEqual(fullState.pageStudio);
    expect(listed(hook).isPublic).toBe(false);
  });

  it('a save that fails rejects, the row stays public, and the unsaved banner offers its retry', async () => {
    const hook = await mount();
    fakeSupabase.state.failures.push({ when: isSave, error: { code: '57014', message: 'statement timeout' } });
    expect(await attempt(hook)).toBe('refused');
    expect(stored().is_public).toBe(true);
    expect(hook.result.current.saveIssue).toMatchObject({ id: 'c1', conflict: false });
  });
});

describe('the notice', () => {
  it('is placed by a fixed outer element on the toast layer; the TOAST recipe (relative) styles the inner one', async () => {
    const hook = await mount();
    failStateLoads(1);
    act(() => hook.result.current.updateProject('c1', { name: 'Lost' }));
    await waitFor(() => expect(notice()).not.toBeNull());
    const place = notice()!;
    const classes = place.className.split(/\s+/);
    expect(classes).toContain('fixed');
    expect(classes).not.toContain('relative');
    expect(place.className).toContain('z-[var(--ds-z-toast)]');
    const inner = place.firstElementChild as HTMLElement;
    expect(inner.getAttribute('role')).toBe('alert');
    expect(inner.className).toBe(TOAST);
  });
});

it('the retry delays add up to a short wait', () => {
  expect(RETRIES_MS).toBeLessThanOrEqual(3000);
});
