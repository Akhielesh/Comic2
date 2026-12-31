// @vitest-environment node
// dr-chatlink: the two free Chat tools. Synthetic rows only; no real memory or comic rows.
import { describe, expect, it, vi } from 'vitest';
import { buildComicStatusTool, comicIdeaFromArgs, pickComic, startComicIdeaTool } from './comicLink.js';
import { resolveTools } from './registry.js';
import { selectRelevantTools, ROUTABLE_TOOL_NAMES } from '../../../../toolCatalog.js';

const stage = { v: 1, stage: 'draw', done: ['story', 'style', 'plan'], pages: 12, planned: 12, drawn: 6, current: 6, outOfDate: 0, drawing: 0, withheld: 0, failed: 0, looks: 0, paused: false, next: 'draw_rest' };

/** A PostgREST look-alike that records every filter, so the owner scope is checked. */
const fakeDb = (rows: unknown[]) => {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'select', 'eq', 'order', 'limit']) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return method === 'limit' ? Promise.resolve({ data: rows, error: null }) : builder;
    };
  }
  return { db: () => builder as never, calls };
};

describe('start_comic_idea', () => {
  it('clips the idea into a card and creates nothing', async () => {
    const out = await startComicIdeaTool.execute({ title: 'Moon Fox', logline: 'A fox chases the moon across a frozen lake.', format: 'Storybook', look: 'Ink wash', pages: 8, cast: [{ name: 'Fox', role: 'hero' }, { name: '' }, { role: 'no name' }] });
    expect(out.artifacts).toEqual([{ type: 'comic_idea', data: { title: 'Moon Fox', logline: 'A fox chases the moon across a frozen lake.', format: 'Storybook', look: 'Ink wash', pages: 8, cast: [{ name: 'Fox', role: 'hero' }] } }]);
    expect(out.content).toMatch(/Nothing was created, planned or drawn/);
    expect(out.content).toMatch(/never spends, publishes or shares/);
  });

  it('asks again without a title or a logline, and caps every field', () => {
    expect(comicIdeaFromArgs({ title: 'x' })).toBeNull();
    const idea = comicIdeaFromArgs({ title: 'T'.repeat(500), logline: 'L'.repeat(900), pages: 9999, cast: Array.from({ length: 20 }, (_, i) => ({ name: `N${i}` })) })!;
    expect(idea.title.length).toBeLessThanOrEqual(80);
    expect(idea.logline.length).toBeLessThanOrEqual(280);
    expect(idea.pages).toBeUndefined();
    expect(idea.cast).toHaveLength(8);
  });
});

describe('the story of an idea', () => {
  it('keeps what happens in at most six short parts, and drops a single one', () => {
    const beats = Array.from({ length: 9 }, (_, i) => `Part ${i} ${'x'.repeat(400)}`);
    const idea = comicIdeaFromArgs({ title: 'Moon Fox', logline: 'A fox chases the moon.', beats: ['', 7, ...beats], feel: 'Cozy' })!;
    expect(idea.beats).toHaveLength(6);
    expect(idea.beats!.every((b) => b.length <= 160)).toBe(true);
    expect(idea.feel).toBe('Cozy');
    expect(comicIdeaFromArgs({ title: 'Moon Fox', logline: 'A fox chases the moon.', beats: ['Only one'] })!.beats).toBeUndefined();
  });
});

describe('comic_status', () => {
  it('reads nothing while the chat’s DreamStream switch is off', async () => {
    const { db, calls } = fakeDb([]);
    const out = await buildComicStatusTool({ userId: 'u1' }, { db }).execute({});
    expect(calls).toHaveLength(0);
    expect(out.artifacts).toBeUndefined();
    expect(out.content).toMatch(/turn on DreamStream/);
  });

  it('reads only the person’s own comics, a few JSON-path columns, and names where one stands', async () => {
    const { db, calls } = fakeDb([
      { id: 'c1', name: 'Moon Fox', updated_at: '2026-12-01T00:00:00Z', is_public: false, status: { v: 1, stage, needs: 'approval' }, overview: 'A fox chases the moon.' },
      { id: 'c2', name: 'Sea Song', updated_at: '2026-11-01T00:00:00Z', is_public: true, status: null, overview: '' }
    ]);
    const out = await buildComicStatusTool({ userId: 'u1', dreamstream: true }, { db }).execute({});
    expect(calls.find((c) => c.method === 'from')?.args).toEqual(['projects']);
    expect(calls.filter((c) => c.method === 'eq').map((c) => c.args)).toContainEqual(['user_id', 'u1']);
    const select = String(calls.find((c) => c.method === 'select')?.args[0]);
    expect(select).not.toMatch(/\bstate\b(?!->)/);
    expect(select).not.toMatch(/script|cost|spend|cover/i);
    const [artifact] = out.artifacts!;
    expect(artifact.type).toBe('comic_status');
    expect(artifact.data).toMatchObject({ projectId: 'c1', title: 'Moon Fox', others: 1, status: { needs: 'approval' } });
    expect(out.content).toMatch(/6 of 12 pages drawn/);
    expect(out.content).toMatch(/Waiting for your OK/);
  });

  it('a series or a collection is never taken for a comic, nor counted with them', async () => {
    const { db } = fakeDb([
      { id: 's1', name: 'Moon Fox Saga', updated_at: '2026-12-02T00:00:00Z', is_public: false, status: null, setKind: 'series' },
      { id: 'k1', name: 'Bedtime Shelf', updated_at: '2026-12-02T00:00:00Z', is_public: false, status: null, setKind: 'collection' },
      { id: 'c1', name: 'Moon Fox #2', updated_at: '2026-12-01T00:00:00Z', is_public: false, status: { v: 1, stage, needs: null } }
    ]);
    const out = await buildComicStatusTool({ userId: 'u1', dreamstream: true }, { db }).execute({});
    expect(out.artifacts![0].data).toMatchObject({ projectId: 'c1', title: 'Moon Fox #2' });
    expect(out.artifacts![0].data).not.toHaveProperty('others');
    expect(out.content).not.toMatch(/stage shows once/);
  });

  it('a published comic reads as published, with no private stage', async () => {
    const { db } = fakeDb([{ id: 'c2', name: 'Sea Song', is_public: true, status: { v: 1, stage, needs: null } }]);
    const out = await buildComicStatusTool({ userId: 'u1', dreamstream: true }, { db }).execute({ title: 'sea song' });
    expect(out.artifacts![0].data).toMatchObject({ projectId: 'c2', published: true });
    expect(out.artifacts![0].data).not.toHaveProperty('status');
  });

  it('a failed read is said plainly, never invented', async () => {
    const db = () => ({ from: () => { throw new Error('down'); } }) as never;
    const out = await buildComicStatusTool({ userId: 'u1', dreamstream: true }, { db }).execute({});
    expect(out.artifacts).toBeUndefined();
    expect(out.notice?.level).toBe('warn');
  });

  it('picks the named comic, else the one edited last', () => {
    const rows = [{ title: 'Moon Fox' }, { title: 'Sea Song' }, { title: 'The Clockwork Garden' }];
    expect(pickComic(rows, 'sea song')?.title).toBe('Sea Song');
    expect(pickComic(rows, 'my garden comic')?.title).toBe('The Clockwork Garden');
    expect(pickComic(rows, '')?.title).toBe('Moon Fox');
  });
});

describe('routing and the registry', () => {
  it('both tools resolve, and comic_status is built per request with the context', () => {
    const tools = resolveTools(['start_comic_idea', 'comic_status'], { userId: 'u1', dreamstream: true });
    expect(tools.map((t) => t.name)).toEqual(['start_comic_idea', 'comic_status']);
  });

  it('“make this a comic” and “how’s my comic going” reach them', () => {
    vi.useRealTimers();
    expect(selectRelevantTools('can you make this a comic?', ROUTABLE_TOOL_NAMES, 20)).toContain('start_comic_idea');
    expect(selectRelevantTools("how's my comic going?", ROUTABLE_TOOL_NAMES, 20)).toContain('comic_status');
  });
});
