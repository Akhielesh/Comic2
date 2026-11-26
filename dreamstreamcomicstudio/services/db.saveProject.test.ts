// P0-SEC: a Comic Studio (v4) projects upsert never carries is_public — visibility of v4
// comics is server-owned (studio Share sheet), and the database guard refuses client
// is_public changes on them. A classic comic is never made public: its save carries is_public
// only as false (a new comic, Make private), never true.
// EGRESS-DB E1: a comic listed as a card (a state subset) is never upserted over its full row,
// whatever object carries its id, until its full state has been loaded.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from '../types';
import { fakeSupabase } from './projectRows.testkit';

vi.mock('./supabase', async () => ({ supabase: (await import('./projectRows.testkit')).fakeSupabase.client }));

const { CardSaveRefusedError, isCardOnly, loadProjectState, loadProjects, markCardOnly, markStateLoaded, saveProject } = await import('./db');

const sb = {
  get upserts() {
    return fakeSupabase.state.upserts.map((u) => u.row);
  }
};

const baseState = {
  step: 0,
  maxStepReached: 0,
  script: '',
  scenes: [],
  panels: [],
  characters: [],
  items: [],
  locations: [],
  styleVariants: [],
  stylePrompt: '',
  styleCategory: '',
  styleAspectRatio: '2:3',
  imageResolution: '2K',
  layoutType: 'classic'
} as unknown as ComicState;

const project = (state: Partial<ComicState> & Record<string, unknown>, isPublic: boolean): Project => ({
  id: 'p-1',
  name: 'Comic',
  createdAt: 1,
  updatedAt: 2,
  isPublic,
  state: { ...baseState, ...state } as ComicState
});

beforeEach(() => {
  fakeSupabase.reset();
});

describe('saveProject visibility', () => {
  it('omits is_public (and never stamps publishedAt) for a v4 studio row', async () => {
    await saveProject(project({ studioVersion: 4 }, true));
    expect(sb.upserts).toHaveLength(1);
    expect('is_public' in sb.upserts[0]).toBe(false);
    expect((sb.upserts[0].state as Record<string, unknown>).publishedAt).toBeUndefined();
  });

  it('never sends is_public: true for a classic row; a private one sends false', async () => {
    // An older public comic saved again: the column is left as it is stored (an omitted column is untouched).
    await saveProject(project({}, true));
    expect('is_public' in sb.upserts[0]).toBe(false);
    // A new comic, or Make private.
    await saveProject(project({}, false));
    expect(sb.upserts[1].is_public).toBe(false);
  });

  it('an older public comic keeps its stored visibility through a save', async () => {
    fakeSupabase.state.tables.projects = [{ id: 'p-1', user_id: 'user-1', name: 'Comic', is_public: true, state: baseState, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z' }];
    await saveProject(project({ overview: 'Edited' }, true));
    expect(fakeSupabase.state.tables.projects[0].is_public).toBe(true);
    expect((fakeSupabase.state.tables.projects[0].state as Record<string, unknown>).overview).toBe('Edited');
  });

  it('never makes up a publish date: an older public comic without one is saved without one; a stored one is kept', async () => {
    await saveProject(project({ overview: 'Edited' }, true));
    expect('publishedAt' in (sb.upserts[0].state as Record<string, unknown>)).toBe(false);
    await saveProject(project({ publishedAt: 1_690_000_000_000 }, true));
    expect((sb.upserts[1].state as Record<string, unknown>).publishedAt).toBe(1_690_000_000_000);
  });
});

describe('saveProject never writes a card over a full row (EGRESS-DB E1)', () => {
  const fullState = {
    ...baseState,
    script: 'The whole script',
    panels: [{ id: 'p1', imageId: 'user-1/p1.png' }],
    versions: [{ id: 'v1', state: { script: 'an older draft' } }]
  } as unknown as ComicState;

  beforeEach(() => {
    fakeSupabase.state.tables.projects = [
      {
        id: 'card-1',
        user_id: 'user-1',
        name: 'Listed',
        is_public: false,
        created_at: '2026-10-01T00:00:00.000Z',
        updated_at: '2026-10-02T00:00:00.000Z',
        state: fullState
      }
    ];
  });

  // The project manager flags the cards it holds (markCardOnly) in the same step as it holds them.
  const listCards = async () => {
    const cards = await loadProjects();
    for (const card of cards) markCardOnly(card.id);
    return cards;
  };
  const loadFull = async (id: string) => {
    const loaded = await loadProjectState(id);
    markStateLoaded(id);
    return loaded;
  };

  it('refuses a listed card, and a state rebuilt from it, without any upsert', async () => {
    const [card] = await listCards();
    expect(isCardOnly('card-1')).toBe(true);
    await expect(saveProject(card)).rejects.toBeInstanceOf(CardSaveRefusedError);
    await expect(saveProject({ ...card, name: 'Renamed' })).rejects.toMatchObject({ code: 'CARD_ONLY', projectId: 'card-1' });
    // A brand-new state object (spread, edited, even "complete-looking") is still the card's: refused by id.
    const rebuilt = { ...card, state: { ...card.state, script: 'edited', panels: [...card.state.panels] } };
    await expect(saveProject(rebuilt)).rejects.toBeInstanceOf(CardSaveRefusedError);
    expect(sb.upserts).toHaveLength(0);
    // The stored row is untouched: versions and all.
    expect((fakeSupabase.state.tables.projects[0].state as Record<string, unknown>).versions).toEqual(fullState.versions);
  });

  it('saves once the full state is loaded, with the full state', async () => {
    const [card] = await listCards();
    const { state, updatedAt } = await loadFull('card-1');
    await saveProject({ ...card, state, updatedAt, name: 'Renamed' });
    expect(sb.upserts).toHaveLength(1);
    expect(sb.upserts[0]).toMatchObject({ id: 'card-1', name: 'Renamed' });
    expect((sb.upserts[0].state as Record<string, unknown>).versions).toEqual(fullState.versions);
    expect((sb.upserts[0].state as Record<string, unknown>).script).toBe('The whole script');
  });

  it('a reload flags the id card-only again', async () => {
    await listCards();
    await loadFull('card-1');
    expect(isCardOnly('card-1')).toBe(false);
    const [card] = await listCards();
    expect(isCardOnly('card-1')).toBe(true);
    await expect(saveProject(card)).rejects.toBeInstanceOf(CardSaveRefusedError);
    expect(sb.upserts).toHaveLength(0);
  });

  it('refuses a state built from a card even after the full state is loaded (the marker survives a spread)', async () => {
    const [card] = await listCards();
    await loadFull('card-1');
    expect(isCardOnly('card-1')).toBe(false);
    const derived = { ...card, state: { ...card.state, isFeatured: true } };
    await expect(saveProject(derived)).rejects.toBeInstanceOf(CardSaveRefusedError);
    expect(sb.upserts).toHaveLength(0);
    // The marker never reaches JSON (nor storage).
    expect(JSON.stringify(card.state)).not.toContain('CardState');
    expect(Object.keys(card.state)).not.toContain('Symbol(dreamstream.projectCardState)');
  });

  it('never refuses a project that was never listed (a new comic)', async () => {
    await saveProject({ ...project({}, false), id: 'brand-new' });
    expect(sb.upserts.map((r) => r.id)).toEqual(['brand-new']);
  });
});
