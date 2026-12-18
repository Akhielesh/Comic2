// @vitest-environment node
// dr-chatlink: the projects row carries where a comic stands for Chat (stage counts and keys, what waits on the person)
// on a PRIVATE row only, and never the script, the conversation, prices or asset paths. Synthetic data only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Page } from '../../../shared/comic/doc.js';
import { readComicStatus } from '../../../shared/comic/chatLink.js';
import { buildLegacyProjectState, createMemoryDocStore, mergeLegacyProjectState } from './store.js';
import { mirrorState } from './publication/store.js';

const PID = '44444444-4444-4444-8444-444444444444';
const USER = 'user-chatlink';

const page = (n: number, status: Page['render']['status'], path?: string): Page => ({
  id: `pg_${n}`,
  n,
  summary: `SECRET PAGE SUMMARY ${n}`,
  layout: 'Row 1: one wide panel.',
  panels: [{ id: `p${n}`, action: 'SECRET ACTION', lines: [{ id: `l${n}`, kind: 'speech', text: 'SECRET LINE' }] }] as unknown as Page['panels'],
  render: { status, history: [], ...(path ? { asset: { path, source: 'generated', at: 1 } } : {}) },
  balloons: []
});

const docWith = (patch: Partial<ComicDoc> = {}): ComicDoc => ({
  ...createEmptyDoc(PID, 'Moon Fox', 1000),
  brief: { title: 'Moon Fox', logline: 'A fox chases the moon.', notes: [] },
  style: { status: 'locked', name: 'Ink wash', spec: 'SECRET STYLE SPEC', refs: [], options: [] },
  source: { script: 'SECRET SCRIPT TEXT', updatedAt: 1 },
  pages: [page(1, 'ready', 'u/a/p/x/img/p1.webp'), page(2, 'none')],
  spend: { totalUsd: 1.23, byKind: { page: 1.23 }, entries: [] },
  ...patch
});

const PRIVATE_WORDS = ['SECRET', 'u/a/p/x/img', '1.23', 'totalUsd'];

describe('the Chat status on the projects mirror', () => {
  it('a private row carries the stage counts and keys, readable back whole', () => {
    const state = buildLegacyProjectState(docWith());
    const status = readComicStatus(state.studioStatus);
    expect(status).not.toBeNull();
    expect(status!.stage).toMatchObject({ pages: 2, drawn: 1, stage: 'draw' });
    expect(status!.needs).toBeNull();
    const mirrored = JSON.stringify(state.studioStatus);
    for (const word of PRIVATE_WORDS) expect(mirrored).not.toContain(word);
  });

  it('names what waits on the person (an open approval)', () => {
    const doc = docWith({ gate: { id: 'g1', status: 'open', imageCount: 1 } as unknown as ComicDoc['gate'] });
    expect(readComicStatus(buildLegacyProjectState(doc).studioStatus)?.needs).toBe('approval');
  });

  it('a public row never carries it, and a merge onto a public row drops a stored one', () => {
    expect(buildLegacyProjectState(docWith(), { isPublic: true })).not.toHaveProperty('studioStatus');
    const existing = { studioVersion: 4, studioStatus: { v: 1 } };
    expect(mergeLegacyProjectState(existing, buildLegacyProjectState(docWith()), true)).not.toHaveProperty('studioStatus');
  });

  it('a series has no stages: a stale status is removed on the next private save', () => {
    const series = docWith({ set: { kind: 'series', members: [] } as unknown as ComicDoc['set'] });
    const built = buildLegacyProjectState(series);
    expect(built).not.toHaveProperty('studioStatus');
    expect(mergeLegacyProjectState({ studioStatus: { v: 1 } }, built, false)).not.toHaveProperty('studioStatus');
    // It is marked as a set (private or public), so Chat's comic_status never takes it for a comic.
    expect(built.setKind).toBe('series');
    expect(buildLegacyProjectState(series, { isPublic: true }).setKind).toBe('series');
    const shelf = docWith({ set: { kind: 'collection', members: [] } as unknown as ComicDoc['set'] });
    expect(buildLegacyProjectState(shelf).setKind).toBe('collection');
    // A comic carries no marker, and a merge never keeps a stray one.
    expect(buildLegacyProjectState(docWith())).not.toHaveProperty('setKind');
    expect(mergeLegacyProjectState({ setKind: 'series' }, buildLegacyProjectState(docWith()), false)).not.toHaveProperty('setKind');
  });

  it('publishing removes it from the row (publication mirrorState)', () => {
    const state = mirrorState({ studioVersion: 4, studioStatus: { v: 1 } }, { isPublic: true, shareSlug: null, publicCover: null, publishedAt: 1 });
    expect(state).not.toHaveProperty('studioStatus');
  });

  it('the memory store mirrors it on save, and only what the allowlist names', async () => {
    const store = createMemoryDocStore();
    await store.create({ projectId: PID, userId: USER, doc: docWith() });
    await store.save({ projectId: PID, userId: USER, doc: docWith({ rev: 2 }), summary: { title: 'Moon Fox' } });
    const state = store.rows.get(PID)?.state as Record<string, unknown>;
    expect(readComicStatus(state.studioStatus)?.stage.drawn).toBe(1);
    for (const word of PRIVATE_WORDS) expect(JSON.stringify(state.studioStatus)).not.toContain(word);
    store.setVisibility(PID, { isPublic: true });
    await store.save({ projectId: PID, userId: USER, doc: docWith({ rev: 3 }), summary: { title: 'Moon Fox' } });
    expect(store.rows.get(PID)?.state).not.toHaveProperty('studioStatus');
  });
});
