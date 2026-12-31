// @vitest-environment node
// A rewrite that lands on a comic whose panels moved while it was written (planMerge.ts landRewrite), through the real
// writer step and the real patch action: no panel is in the comic twice, and what the person arranged stays.
import { describe, expect, it } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { planPlaced, type PlacedEdit } from '../../../shared/comic/structure/edit.js';
import { planPages, runAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { landRewrite } from './planMerge.js';

const rawPage = (n: number, panels: number) => ({
  n, summary: `New page ${n}.`, layout: '', turnHook: '',
  panels: Array.from({ length: panels }, (_, i) => ({ n: i + 1, size: 'medium', shot: i ? 'medium' : 'wide', angle: '', action: `New beat ${i + 1}.`, castIds: ['Maya'], placeId: 'Spice Market', mood: '', lines: [] }))
});
/** Page 2 has four panels, pages 1 and 3 what they had. */
const book = (): ComicDoc => {
  const doc = plannedDoc();
  const p = doc.pages[1];
  p.panels = [1, 2, 3, 4].map((n) => ({ ...p.panels[0], id: `pn_2_${n}`, n, action: `Old beat ${n}.`, lines: [] }));
  p.balloons = [];
  return doc;
};
const beats = (doc: ComicDoc, ids = /^pn_2_/) => Object.fromEntries(doc.pages.flatMap((p) => p.panels.filter((x) => ids.test(x.id)).map((x) => [x.id, x.action])));
const where = (doc: ComicDoc) => doc.pages.map((p) => p.panels.map((x) => x.id));

/** "Rewrite page 2", with a tap in the studio while it is written. */
const rewriteWhile = async (meanwhile: (doc: ComicDoc) => DocOp[], panels = 4) => {
  const session = newSession(book());
  let mine: ComicDoc | undefined;
  let ctx: ReturnType<typeof testContext>;
  const llm = scriptedLlm({
    writer: Array.from({ length: 4 }, () => async () => {
      if (!mine) {
        await runAction(ctx, { type: 'patch', ops: meanwhile(session.doc) } as never, { origin: 'user' } as never);
        mine = session.doc;
      }
      const json = { pages: [rawPage(2, panels)], newCast: [] };
      return { json, text: JSON.stringify(json) };
    }) as never
  });
  ctx = testContext(session, { llm });
  const out = await planPages(ctx, { pageIds: ['pg_2'], instructions: 'more tense' });
  const ids = session.doc.pages.flatMap((p) => p.panels.map((x) => x.id));
  expect(ids).toHaveLength(new Set(ids).size);
  return { out, mine: mine!, doc: session.doc, said: session.doc.conversation.at(-1)!.text };
};
const placed = (...edits: PlacedEdit[]) => (doc: ComicDoc): DocOp[] => {
  let i = 0;
  const plan = planPlaced(doc, edits, { now: 5, newId: (k: string) => `${k}_new${++i}` } as never);
  if (plan.ok === false) throw new Error(plan.reason);
  return plan.ops;
};
const NEW = { pn_2_1: 'New beat 1.', pn_2_2: 'New beat 2.', pn_2_3: 'New beat 3.', pn_2_4: 'New beat 4.' };

describe('a page rewritten while the person arranges its panels', () => {
  it.each<[string, PlacedEdit]>([
    ['a panel gets a page of its own', { do: 'make_splash', pageId: 'pg_2', panelId: 'pn_2_2', rest: 'new_page' }],
    ['the page is split in two', { do: 'split_page', pageId: 'pg_2', panelId: 'pn_2_3' }],
    ['a panel moves to page 3', { do: 'move_panel', pageId: 'pg_2', panelId: 'pn_2_4', toPageId: 'pg_3', to: 1 }],
    ['two panels change places', { do: 'swap_panels', pageId: 'pg_2', a: 'pn_2_1', b: 'pn_2_3' }]
  ])('%s: every panel is where they put it, once, with its new words', async (_what, edit) => {
    const t = await rewriteWhile(placed(edit));
    expect(where(t.mine)).not.toEqual(where(book()));
    expect(where(t.doc)).toEqual(where(t.mine));
    expect(beats(t.doc)).toEqual(NEW);
    expect(t.said).toContain('You moved panels while I was writing, so each one has its new words where you put it.');
    expect(t.out.message).toContain('You moved panels while I was writing');
  });

  it('page 3 joins page 2: its panels are not lost', async () => {
    const t = await rewriteWhile(placed({ do: 'join_pages', pageId: 'pg_2', withId: 'pg_3' }));
    expect(where(t.doc)).toEqual(where(t.mine));
    expect(beats(t.doc)).toEqual(NEW);
    expect(beats(t.doc, /^pn_3|^pn_c/)).toEqual(beats(t.mine, /^pn_3|^pn_c/));
  });

  it('two panels made one, and a panel reworded on a page that changed, stay as the person made them', async () => {
    const merged = await rewriteWhile(placed({ do: 'merge_panels', pageId: 'pg_2', panelIds: ['pn_2_1', 'pn_2_2'] }));
    expect(where(merged.doc)).toEqual(where(merged.mine));
    expect(beats(merged.doc)).toEqual({ ...beats(merged.mine), pn_2_3: NEW.pn_2_3, pn_2_4: NEW.pn_2_4 });
    expect(merged.said).toContain('You changed panels while I was writing. Those stay as you made them');
  });

  it('a panel they rewrote meanwhile keeps their words; somebody taken out of the comic is no such change', async () => {
    const t = await rewriteWhile(() => [{ op: 'panel', pageId: 'pg_2', id: 'pn_2_3', patch: { action: 'Mine.' } }]);
    expect(beats(t.doc)).toEqual({ ...NEW, pn_2_3: 'Mine.' });
    expect(t.said).toContain('You changed panels while I was writing. Those stay as you made them');
    const who = book().pages[1].panels[0].castIds[0];
    const gone = await rewriteWhile(() => [{ op: 'character_remove', id: who }]);
    expect(beats(gone.doc)).toEqual(NEW);
    expect(gone.said).not.toContain('while I was writing. Those');
  });

  it('a panel deleted meanwhile does not come back, and one the writer adds joins the page', async () => {
    const t = await rewriteWhile(placed({ do: 'remove_panel', pageId: 'pg_2', panelId: 'pn_2_4', lines: 'move' }), 5);
    const page = t.doc.pages.find((p) => p.id === 'pg_2')!;
    expect(page.panels.map((p) => p.action)).toEqual(['New beat 1.', 'New beat 2.', 'New beat 3.', 'New beat 5.']);
    expect(page.panels.map((p) => p.n)).toEqual([1, 2, 3, 4]);
  });

  it('the page itself is deleted: it stays in Trash, and the reply says nothing was changed', async () => {
    const t = await rewriteWhile(() => [{ op: 'page_delete', id: 'pg_2', deletedAt: 5 }]);
    expect(t.doc.pages.map((p) => p.id)).toEqual(['pg_1', 'pg_3']);
    expect(beats({ ...t.doc, pages: t.doc.trash!.map((x) => x.page) })).toEqual(beats(book()));
    expect(t.said).toContain('were taken out while I was writing, so nothing was changed.');
    expect(t.said).not.toContain('Rewrote');
  });

  it('every panel of the page reworded, or the page drawing by then: it stays, and the reply says why, not that it is gone', async () => {
    const mine = await rewriteWhile((doc) => doc.pages[1].panels.map((x) => ({ op: 'panel', pageId: 'pg_2', id: x.id, patch: { action: `Mine ${x.n}.` } })));
    expect(beats(mine.doc)).toEqual(beats(mine.mine));
    const why = 'You changed those panels while I was writing, so they stay as you made them and nothing was rewritten.';
    // The writer did run: the reply says what that cost.
    expect(mine.said).toBe(`${why} Writing this cost less than $0.01.`);
    expect(mine.out.message).toContain(why);
    expect(mine.out.message).not.toMatch(/taken out|new words/);

    const read = book();
    const placedNow = applyOps(read, placed({ do: 'swap_panels', pageId: 'pg_2', a: 'pn_2_1', b: 'pn_2_3' })(read));
    const drawing = applyOps(placedNow, [{ op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'rendering' } }]);
    const land = landRewrite(drawing, [{ ...read.pages[1], panels: read.pages[1].panels.map((x) => ({ ...x, action: 'New.' })) }], read);
    expect(land.pages).toEqual(drawing.pages);
    expect(land).toMatchObject({ ids: [], nothing: 'You changed those pages while I was writing, so they stay as they are and nothing was rewritten.' });
  });

  it('left alone, the page is rewritten whole, as ever', async () => {
    const t = await rewriteWhile((doc) => [{ op: 'page', id: doc.pages[0].id, patch: { turnHook: 'Mine.' } }], 3);
    expect(t.doc.pages.find((p) => p.id === 'pg_2')!.panels.map((p) => [p.id, p.action])).toEqual([['pn_2_1', 'New beat 1.'], ['pn_2_2', 'New beat 2.'], ['pn_2_3', 'New beat 3.']]);
    expect(t.said).toMatch(/^Rewrote 1 page\./);
    expect(t.said).not.toContain('while I was writing');
  });
});
