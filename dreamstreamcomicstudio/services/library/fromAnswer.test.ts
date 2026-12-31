// @vitest-environment jsdom
// After an answer: what is saved, in what order, and what is left for the person to say yes to.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const lib = vi.hoisted(() => ({
  state: { owner: 'ann', where: 'account', behind: false, docs: [] as { id: string; fileUrl?: string; kept: string }[], usage: { usedBytes: 0, heldBytes: 0, limitBytes: 5e8, maxFileBytes: 5e7, count: 0 } },
  saves: [] as { url: string; words: Record<string, unknown> }[],
  fail: false
}));
vi.mock('./store', () => {
  class LibraryError extends Error {
    constructor(public why: string, message: string) {
      super(message);
    }
  }
  return {
    saidWhy: (err: unknown, otherwise: string) => (err instanceof LibraryError ? err.message : otherwise),
    library: {
      state: () => lib.state,
      ensure: async () => undefined,
      save: async (r: { url: string; title: string }, words: Record<string, unknown>) => {
        lib.saves.push({ url: r.url, words });
        if (lib.fail) throw new LibraryError('failed', 'This could not be saved right now. Try again in a moment.');
        const doc = { id: `d${lib.saves.length}`, fileUrl: r.url, kept: 'account' };
        lib.state = { ...lib.state, docs: [...lib.state.docs, doc] };
        return { outcome: 'kept', doc };
      }
    }
  };
});

const { __resetFoundForTests, foundIn, keepFromAnswer, saveFound } = await import('./fromAnswer');
const { savedToday, setAutoSave } = await import('./autoSave');

const paper = (n: number) => ({ url: `https://arxiv.org/abs/2101.0000${n}`, title: `Paper ${n}` });
const where = { chatId: 'c', turnId: 't' };
const statuses = () => foundIn('t').map((f) => f.status);

beforeEach(() => {
  localStorage.clear();
  __resetFoundForTests();
  setAutoSave('ann', true);
  lib.state = { ...lib.state, docs: [], where: 'account' };
  lib.saves.length = 0;
  lib.fail = false;
});

describe('after an answer', () => {
  it('saves the first few by itself, asks about the rest, and counts them', async () => {
    await keepFromAnswer({ citations: [1, 2, 3, 4, 5].map(paper) }, where);
    expect(lib.saves.map((s) => s.url)).toEqual(['https://arxiv.org/pdf/2101.00001', 'https://arxiv.org/pdf/2101.00002', 'https://arxiv.org/pdf/2101.00003']);
    expect(lib.saves[0].words).toEqual({ addedBy: 'auto', chatId: 'c', turnId: 't' });
    expect(statuses()).toEqual(['saved', 'saved', 'saved', 'ask', 'ask']);
    expect(savedToday('ann')).toBe(3);
    await saveFound(foundIn('t')[3].resource, where);
    expect(lib.saves[3].words).toMatchObject({ addedBy: 'address' });
    expect(statuses()[3]).toBe('saved');
  });
  it('an answer asked for again saves nothing twice', async () => {
    await keepFromAnswer({ citations: [paper(1)] }, where);
    await keepFromAnswer({ citations: [paper(1)] }, where);
    expect(lib.saves).toHaveLength(1);
  });
  it('nothing by itself when the setting is off, or when the answer read a connected account', async () => {
    setAutoSave('ann', false);
    await keepFromAnswer({ citations: [paper(1)] }, where);
    setAutoSave('ann', true);
    await keepFromAnswer({ citations: [paper(2)] }, { ...where, turnId: 't2', connected: true });
    expect(lib.saves).toEqual([]);
    expect(statuses()).toEqual(['ask']);
    expect(foundIn('t2').map((f) => f.status)).toEqual(['ask']);
  });
  it('nothing at all for an ordinary answer, or signed out', async () => {
    await keepFromAnswer({ citations: [{ title: 'News', url: 'https://news.example.com/a' }] }, where);
    lib.state = { ...lib.state, where: 'device' };
    await keepFromAnswer({ citations: [paper(1)] }, where);
    expect([lib.saves, foundIn('t')]).toEqual([[], []]);
  });
  it('a save that fails is one quiet line, and the next one still runs', async () => {
    lib.fail = true;
    await keepFromAnswer({ citations: [paper(1), paper(2)] }, where);
    expect(statuses()).toEqual(['failed', 'failed']);
    expect(foundIn('t')[0].message).toMatch(/could not be saved/);
  });
});
