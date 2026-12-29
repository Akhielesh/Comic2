// What the structure cards share (edits.ts): the price on the button is the price of the drawing it starts, and no Undo
// or put-back takes away what the person did after the change.

import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CAPS } from '../../../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import { ideasCard, ideasFor } from '../../../../../shared/comic/ideas/doctor';
import { applyOps, type DocOp } from '../../../../../shared/comic/ops';
import { planPlaced, type PlacedEdit } from '../../../../../shared/comic/structure/edit';
import type { PatchOptions, StudioActOutcome, StudioController } from '../../../types';
import { asset, makeSampleDoc } from '../../../board/__fixtures__/sampleDoc';
import { changeThenDraw, structureOptionsFor, UNDO_WORDS, useEdits } from './edits';
import { IdeasCard } from './IdeasCard';
import { structureGalleryDoc, versionsOf } from './StructureGallery';
import { VariationsCard } from './VariationsCard';

beforeAll(() => {
  if (!window.matchMedia) window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
});
afterEach(cleanup);

const REFUSED: StudioActOutcome = { ok: false, aborted: false, retryable: false, gated: false, refused: true, code: 'PROVIDER_ERROR', error: 'The model is down right now. Nothing was charged.' };
const caps = { ...DEFAULT_CAPS, byok: true };
const timeless = (doc: ComicDoc) => ({ ...doc, updatedAt: 0 });
const drawnBook = (doc: ComicDoc): ComicDoc => ({ ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'ready', asset: { path: `${p.id}.webp` } } })) }) as unknown as ComicDoc;

/** One comic a card works on. `now` is the comic, `land` a change made elsewhere, `failSave` a save that doesn't go through. */
const live = (first: ComicDoc, card: (studio: StudioController) => React.ReactNode) => {
  const at = { now: first, saves: [] as DocOp[][], failSave: false, land: (_f: (d: ComicDoc) => ComicDoc) => undefined as void };
  const Live: React.FC = () => {
    const [doc, setDoc] = React.useState(first);
    at.now = doc;
    at.land = (f) => act(() => setDoc(f));
    const patch = async (ops: DocOp[], opts?: PatchOptions) => {
      at.saves.push(ops);
      if (at.failSave) opts?.onFailed?.(true);
      else setDoc((d) => applyOps(d, ops));
    };
    return <>{card({ doc, caps, byok: true, busy: false, urlFor: () => undefined, patch, act: async () => ({ ...REFUSED, ok: true }), send: async () => 'sent' } as unknown as StudioController)}</>;
  };
  render(<Live />);
  return at;
};
const press = (el: HTMLElement) => act(async () => void fireEvent.click(el));

describe('the price on the button', () => {
  // The server's own quote, loaded when the test runs: the browser's typecheck must not take the whole server in.
  const serverJobs = '../../../../../server/src/comic/jobs.ts';
  let estimateSpendAction: (doc: ComicDoc, action: object, byok: boolean) => { usd: number };
  beforeAll(async () => {
    ({ estimateSpendAction } = await import(/* @vite-ignore */ serverJobs));
  }, 60_000); // The server's comic code is large, and loads slowly on a busy machine.
  const quote = (doc: ComicDoc, edits: PlacedEdit[]) => {
    const { result } = renderHook(() => useEdits({ doc, caps, byok: true, busy: false, urlFor: () => undefined } as unknown as StudioController, doc, edits));
    const plan = result.current.plan!;
    if (plan.ok === false) throw new Error(plan.reason);
    const server = estimateSpendAction(applyOps(doc, plan.ops), { type: 'render_pages', pageIds: plan.draw, force: true }, true).usd;
    return { card: result.current.usd, server, pages: plan.draw.length };
  };
  const book = (sheet: 'none' | 'ready') =>
    makeSampleDoc((d) => {
      d.pages[0].panels.forEach((p) => (p.castIds = [d.cast[0].id]));
      d.cast[0].tier = 'lead';
      d.cast[0].sheet = (sheet === 'none' ? { status: 'none', history: [] } : { status: 'ready', history: [], asset: asset('u/proj/sheets/s.png') }) as never;
    });

  it.each(['none', 'ready'] as const)('is what the run costs when two pages share a character whose sheet is %s', (sheet) => {
    const doc = book(sheet);
    const page = doc.pages[0];
    const q = quote(doc, [{ do: 'split_page', pageId: page.id, panelId: page.panels[1].id }]);
    expect(q.pages).toBe(2);
    expect(q.server).toBeGreaterThan(0);
    expect(q.card).toBe(q.server);
  });

  it('is nothing when nothing needs drawing', () => {
    const doc = structureGalleryDoc([3, 2]);
    expect(quote(doc, [{ do: 'swap_panels', pageId: 'pg_1', a: 'pn_1_1', b: 'pn_1_2' }])).toMatchObject({ card: 0, pages: 0 });
  });
});

describe('an idea’s Undo', () => {
  const doc = structureGalleryDoc([3, 3, 3, 4, 4, 3, 4]);
  const card = ideasCard('t_ideas', ideasFor(doc, { now: 1 }))!;
  const free = card.ideas.flatMap((idea, i) => (idea.edits ? [[idea.title, i] as [string, number]] : []));
  const start = async (i: number, shown = card) => {
    const at = live(doc, (studio) => <IdeasCard card={shown} studio={studio} />);
    const row = () => within(screen.getAllByTestId('idea')[i]);
    await press(row().getByTestId('idea-apply'));
    const was = new Map(doc.pages.map((p) => [p.id, JSON.stringify([p.layout, p.panels])]));
    const changed = at.now.pages.filter((p) => was.get(p.id) !== JSON.stringify([p.layout, p.panels]));
    expect(changed.length).toBeGreaterThan(0);
    return { at, row, changed };
  };

  it('the comic has a free idea to try', () => expect(free.length).toBeGreaterThan(0));

  it.each(free)('%s: untouched since, Undo brings the comic back exactly', async (_title, i) => {
    const { at, row } = await start(i);
    expect(row().getByRole('status').textContent).toBe('Done. Free, nothing was drawn.');
    await press(row().getByTestId('idea-undo'));
    expect(timeless(at.now)).toEqual(timeless(doc));
    // It can be applied again.
    expect(row().getByTestId('idea-apply')).toBeInTheDocument();
  });

  it.each(free)('%s: words written since are never lost', async (_title, i) => {
    const { at, row, changed } = await start(i);
    at.land((d) => applyOps(d, changed.flatMap((p) => p.panels.map((x) => ({ op: 'panel', pageId: p.id, id: x.id, patch: { action: `MINE ${x.id}` } }) as DocOp))));
    const mine = () => at.now.pages.flatMap((p) => p.panels.filter((x) => x.action.startsWith('MINE')).map((x) => x.id)).sort();
    const wrote = mine();
    expect(wrote.length).toBeGreaterThan(0);
    const undo = row().queryByTestId('idea-undo');
    if (undo) await press(undo);
    else expect(row().getByRole('status').textContent).toBe(UNDO_WORDS.changed);
    expect(mine()).toEqual(wrote);
  });

  it('an idea that made a page says that page changed, instead of taking it away', async () => {
    const [, i] = free.find(([, k]) => card.ideas[k].edits!.some((e) => e.do !== 'set_layout'))!;
    const { at, row, changed } = await start(i);
    at.land((d) => applyOps(d, [{ op: 'panel', pageId: changed[0].id, id: changed[0].panels[0].id, patch: { action: 'Mine.' } }]));
    expect(row().queryByTestId('idea-undo')).toBeNull();
    expect(row().getByRole('status').textContent).toBe(UNDO_WORDS.changed);
    // Put back as it was, the change can be undone again.
    at.land((d) => applyOps(d, [{ op: 'panel', pageId: changed[0].id, id: changed[0].panels[0].id, patch: { action: changed[0].panels[0].action } }]));
    expect(row().getByTestId('idea-undo')).toBeInTheDocument();
  });

  it('waits while one of its pages is drawing', async () => {
    const ownPage: PlacedEdit = { do: 'make_splash', pageId: 'pg_1', panelId: 'pn_1_2', rest: 'new_page' };
    const { at, row, changed } = await start(0, { ...card, ideas: [{ ...card.ideas[free[0][1]], edits: [ownPage] }] });
    const made = changed.find((p) => !doc.pages.some((x) => x.id === p.id))!;
    at.land((d) => ({ ...d, pages: d.pages.map((p) => (p.id === made.id ? { ...p, render: { ...p.render, status: 'rendering' } } : p)) }));
    expect(row().queryByTestId('idea-undo')).toBeNull();
    expect(row().getByRole('status').textContent).toBe(UNDO_WORDS.waiting);
  });

  it('taken back with the studio’s own Undo, the idea is offered again', async () => {
    const { at, row } = await start(free[0][1]);
    at.land(() => doc);
    expect(row().queryByTestId('idea-undo')).toBeNull();
    expect(row().getByTestId('idea-apply')).toBeInTheDocument();
  });

  it('an Undo that does not save says so and stays', async () => {
    const { at, row } = await start(free[0][1]);
    at.failSave = true;
    await press(row().getByTestId('idea-undo'));
    expect(row().getByRole('status').textContent).toBe('That didn’t save. Try again.');
    at.failSave = false;
    await press(row().getByTestId('idea-undo'));
    expect(timeless(at.now)).toEqual(timeless(doc));
  });
});

describe('a version’s Undo', () => {
  const doc = structureGalleryDoc([4, 3]);
  const card = versionsOf(doc, 't_versions');
  const start = () => live(doc, (studio) => <VariationsCard card={card} studio={studio} />);
  const tile = (i: number) => screen.getAllByTestId('variation-tile')[i];
  const undo = () => screen.queryByTestId('variation-undo');
  const page = (d: ComicDoc) => d.pages[0];
  /** The person picks this layout on the page's own Layout panel. */
  const byHand = (d: ComicDoc, i: number) => {
    const plan = planPlaced(d, card.takes[i].edits, structureOptionsFor(d, caps));
    if (plan.ok === false) throw new Error(plan.reason);
    return applyOps(d, plan.ops);
  };

  it('one Undo goes back to the page before the first version', async () => {
    const at = start();
    await press(tile(0));
    const first = page(at.now);
    await press(tile(1));
    expect(page(at.now)).not.toEqual(first);
    await press(undo()!);
    expect(timeless(at.now)).toEqual(timeless(doc));
    expect(undo()).toBeNull();
  });

  it('words written since stay, and the layout still goes back', async () => {
    const at = start();
    await press(tile(0));
    const mine: DocOp = { op: 'panel', pageId: 'pg_1', id: 'pn_1_2', patch: { action: 'Mine.' } };
    at.land((d) => applyOps(d, [mine]));
    await press(tile(1));
    await press(undo()!);
    expect(timeless(at.now)).toEqual(timeless(applyOps(doc, [mine])));
  });

  it('a layout the person picked since stays: Undo is gone, and the next version goes back to theirs', async () => {
    const at = start();
    await press(tile(0));
    at.land((d) => byHand(d, 1));
    const theirs = page(at.now);
    expect(undo()).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(UNDO_WORDS.changed);
    await press(tile(0));
    await press(undo()!);
    expect(page(at.now)).toEqual(theirs);
  });
});

describe('a change whose drawing is refused', () => {
  const EDITS: [string, PlacedEdit][] = [
    ['swap', { do: 'swap_panels', pageId: 'pg_1', a: 'pn_1_1', b: 'pn_1_2' }],
    ['move to another page', { do: 'move_panel', pageId: 'pg_1', panelId: 'pn_1_4', toPageId: 'pg_2', to: 1 }],
    ['add', { do: 'add_panel', pageId: 'pg_1', afterId: 'pn_1_1', action: 'A gull lands.', castIds: [] }],
    ['remove', { do: 'remove_panel', pageId: 'pg_1', panelId: 'pn_1_2', lines: 'move' }],
    ['merge', { do: 'merge_panels', pageId: 'pg_1', panelIds: ['pn_1_1', 'pn_1_2'] }],
    ['split a panel', { do: 'split_panel', pageId: 'pg_1', panelId: 'pn_1_1', second: 'The map tears.' }],
    ['split the page', { do: 'split_page', pageId: 'pg_1', panelId: 'pn_1_3' }],
    ['join pages', { do: 'join_pages', pageId: 'pg_1', withId: 'pg_2' }],
    ['one big picture', { do: 'make_splash', pageId: 'pg_1', panelId: 'pn_1_2', rest: 'new_page' }]
  ];
  const doc = drawnBook(structureGalleryDoc([4, 3, 2]));
  /** The change on a comic that `meanwhile` touches while the server is asked to draw. */
  const run = async (edit: PlacedEdit, meanwhile?: (d: ComicDoc) => ComicDoc, from = doc) => {
    const plan = planPlaced(from, [edit], structureOptionsFor(from, caps));
    if (plan.ok === false) throw new Error(plan.reason);
    let now = from;
    const studio = {
      doc: from,
      caps,
      patch: async (ops: DocOp[]) => void (now = applyOps(now, ops)),
      act: async () => {
        if (meanwhile) now = meanwhile(now);
        return REFUSED;
      }
    } as unknown as StudioController;
    const out = await changeThenDraw(studio, from, plan.ops, ['pg_1'], 0.07, 'Change', () => now);
    return { now, out, changed: applyOps(from, plan.ops) };
  };

  it.each(EDITS)('%s: every page goes back as it was', async (_what, edit) => {
    const { now, out, changed } = await run(edit);
    expect(changed.pages).not.toEqual(doc.pages);
    expect(out).toEqual({ end: 'refused', words: `${REFUSED.error} The pages are back as they were.` });
    expect({ ...timeless(now), trash: undefined }).toEqual({ ...timeless(doc), trash: undefined });
    expect(now.trash?.length ?? 0).toBe(0);
  });

  it.each(EDITS)('%s: goes back on pages with a great deal written on them too', async (_what, edit) => {
    const long: ComicDoc = { ...doc, pages: doc.pages.map((p) => ({ ...p, panels: p.panels.map((x) => ({ ...x, action: `${x.id} ${'far out at sea '.repeat(800)}` })) })) };
    const { now, out } = await run(edit, undefined, long);
    expect(out.words).toBe(`${REFUSED.error} The pages are back as they were.`);
    expect(timeless(now)).toEqual(timeless(long));
  });

  it.each(EDITS)('%s: words written meanwhile are never lost', async (_what, edit) => {
    const mine = (d: ComicDoc) => applyOps(d, d.pages.flatMap((p) => p.panels.map((x) => ({ op: 'panel', pageId: p.id, id: x.id, patch: { action: `MINE ${x.id}` } }) as DocOp)));
    const { now, out, changed } = await run(edit, mine);
    const written = (d: ComicDoc) => d.pages.flatMap((p) => p.panels.filter((x) => x.action.startsWith('MINE')).map((x) => x.id)).sort();
    expect(written(now)).toEqual(written(mine(changed)));
    // Either only the change itself goes back, or the pages keep it and the card says so.
    const where = (d: ComicDoc) => d.pages.map((p) => [p.id, p.panels.map((x) => x.id)]);
    if (/keep the change\.$/.test(out.words)) expect(timeless(now)).toEqual(timeless(mine(changed)));
    else expect(where(now)).toEqual(where(doc));
  });

  it('a new page that is drawing already stays, and that is what it says', async () => {
    const elsewhere = (d: ComicDoc) => ({ ...d, pages: d.pages.map((p) => (doc.pages.some((x) => x.id === p.id) ? p : { ...p, render: { ...p.render, status: 'rendering' as const } })) });
    const { now, out, changed } = await run(EDITS.find(([what]) => what === 'split the page')![1], elsewhere);
    expect(out).toEqual({ end: 'refused', words: `${REFUSED.error} One of these pages is drawing, so they keep the change.` });
    expect(timeless(now)).toEqual(timeless(elsewhere(changed)));
  });

  it('a page that keeps the change says why', async () => {
    const mine = (d: ComicDoc) => applyOps(d, [{ op: 'panel', pageId: 'pg_1', id: 'pn_1_1', patch: { action: 'Mine.' } }]);
    const { out } = await run(EDITS[4][1], mine);
    expect(out).toEqual({ end: 'refused', words: `${REFUSED.error} You changed these pages meanwhile, so they keep the change.` });
  });
});
