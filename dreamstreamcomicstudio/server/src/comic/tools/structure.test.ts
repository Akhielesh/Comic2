// Structure by conversation on the server (docs/features/comic-studio-v4.md § Change the structure): edit_structure on
// planned and drawn pages, the receipt's one Undo, undo by saying it, versions of a page, more_tools inside one turn, and
// the Director's ideas. Synthetic docs and scripted replies only; no real model and no spend.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, ComicDoc } from '../../../../shared/comic/doc.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { receiptItemState } from '../../../../shared/comic/receipt.js';
import { pageDoctor } from '../../../../shared/comic/ideas/doctor.js';
import type { StructureChangeCard } from '../../../../shared/comic/structure/card.js';
import { undoLast } from '../../../../shared/comic/structure/undoLast.js';
import { runDirectorTurn } from '../director.js';
import { ideasNow, ideasTurnCard, milestoneIdeasCard, planIdeasNote } from '../ideas.js';
import { routeIntent, undoIntent } from '../intents.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from '../orchestrator.fakes.js';
import { createDirectorTurn } from '../tools.js';
import { tryVariationsTool } from './layout.js';
import { editStructureTool, structureOptions } from './structure.js';

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const drawn = (doc: ComicDoc, ...ns: number[]): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (ns.includes(p.n) ? { ...p, render: { status: 'ready', history: [], asset: { path: `u/x/${p.id}.webp`, source: 'generated', at: 1, w: 800, h: 1200 } } } : p)) as ComicDoc['pages']
});
const setup = (doc: ComicDoc = plannedDoc(), userText = 'swap panels 1 and 2 on page 2') => {
  const session = newSession(doc);
  const ctx = testContext(session, { caps: DEFAULT_CAPS });
  const turn = createDirectorTurn({ userText });
  const edit = (edits: unknown[]) => editStructureTool(ctx, turn).execute({ edits });
  return { session, ctx, turn, edit };
};
const changes = (cards: readonly Card[]): StructureChangeCard[] => cards.filter((c): c is StructureChangeCard => c.type === 'structure_change');
const actions = (doc: ComicDoc, n: number) => doc.pages.find((p) => p.n === n)!.panels.map((p) => p.action);
const toolCall = (id: string, name: string, args: unknown) => ({ id, name, arguments: JSON.stringify(args) });
const EVERY = plannedDoc().pages.map((p) => p.n);
const words = (doc: ComicDoc) => doc.pages.flatMap((p) => p.panels.flatMap((x) => x.lines.map((l) => l.text))).sort();

describe('edit_structure', () => {
  it('changes planned pages at once, free, with one card', async () => {
    const { session, turn, edit } = setup();
    const [a, b, ...rest] = actions(session.doc, 2);
    const reply = await edit([{ do: 'swap_panels', page: 2, panels: [1, 2] }]);
    expect(actions(session.doc, 2)).toEqual([b, a, ...rest]);
    expect(reply).toContain('Swapped panels 1 and 2 on page 2.');
    expect(reply).toContain('Free');
    expect(changes(turn.cards)).toMatchObject([{ state: 'done', words: 'Swapped panels 1 and 2 on page 2.' }]);
  });

  it('several changes in one call read the numbers as the book was, and keep every word', async () => {
    const { session, turn, edit } = setup();
    const before = session.doc;
    await edit([
      { do: 'merge_panels', page: 1, panels: [1, 2] },
      { do: 'add_panel', page: 3, after: 1, action: 'A gull lands on the rail.' }
    ]);
    expect(session.doc.pages[0].panels).toHaveLength(before.pages[0].panels.length - 1);
    expect(actions(session.doc, 3)[1]).toBe('A gull lands on the rail.');
    expect(words(session.doc)).toEqual(words(before));
    expect(changes(turn.cards)).toHaveLength(1);
  });

  it('a drawn page is shown before and after with today’s price, and nothing changes', async () => {
    const { session, turn, edit } = setup(drawn(plannedDoc(), 2));
    const before = session.doc;
    const reply = await edit([{ do: 'swap_panels', page: 2, panels: [1, 2] }]);
    expect(session.doc.pages).toEqual(before.pages);
    expect(reply).toMatch(/^Page 2 is drawn, so nothing changed there yet\..*with the price to draw it again \(.+\)/);
    expect(reply).toContain("Don't call render_pages");
    expect(changes(turn.cards)).toMatchObject([{ state: 'staged', edits: [{ do: 'swap_panels', pageId: 'pg_2' }], stamps: { pg_2: expect.any(String) } }]);
  });

  it('one ask over a planned and a drawn page changes the first and stages the second', async () => {
    const { session, turn, edit } = setup(drawn(plannedDoc(), 2));
    const reply = await edit([
      { do: 'swap_panels', page: 1, panels: [1, 2] },
      { do: 'swap_panels', page: 2, panels: [1, 2] }
    ]);
    expect(changes(turn.cards).map((c) => c.state)).toEqual(['done', 'staged']);
    expect(actions(session.doc, 1)).not.toEqual(actions(plannedDoc(), 1));
    expect(actions(session.doc, 2)).toEqual(actions(plannedDoc(), 2));
    expect(reply).toContain('Page 2 is drawn');
  });

  it('a page drawing now, a panel that is not there and an edit with a part missing change nothing and say why', async () => {
    const busy = plannedDoc();
    busy.pages[1].render = { ...busy.pages[1].render, status: 'rendering' };
    const s = setup(busy);
    const before = s.session.doc;
    expect(await s.edit([{ do: 'swap_panels', page: 2, panels: [1, 2] }])).toMatch(/drawing.*Nothing changed\.$/i);
    expect(await s.edit([{ do: 'remove_panel', page: 1, panel: 9 }])).toMatch(/Nothing changed\.$/);
    expect(await s.edit([{ do: 'swap_panels', page: 1 }])).toMatch(/^Error: .*panels/);
    expect(await s.edit([{ do: 'explode', page: 1 }])).toMatch(/^Error: .*swap_panels/);
    expect(s.session.doc).toBe(before);
    expect(s.turn.cards).toEqual([]);
  });
});

describe('a whole turn', () => {
  const swapTurn = (args: unknown) => [
    { text: 'Swapping them.', toolCalls: [toolCall('t1', 'edit_structure', args)] },
    { text: 'Done, panel 2 opens the page now.' }
  ];

  it('puts one Undo on the receipt, and "undo that" takes it back with no model call', async () => {
    const session = newSession(plannedDoc());
    const llm = scriptedLlm({ director: swapTurn({ edits: [{ do: 'swap_panels', page: 2, panels: [1, 2] }] }) } as never);
    const before = session.doc;
    await runDirectorTurn(testContext(session, { llm }), { text: 'swap panels 1 and 2 on page 2', attachments: [] });
    const msg = session.doc.conversation.at(-1)!;
    const items = (msg.receipt?.items ?? []).filter((i) => i.id === 'structure');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ undoable: true, label: expect.stringContaining('Swapped panels 1 and 2 on page 2') });
    expect(receiptItemState(session.doc, items[0])).toBe('live');
    const undone = undoIntent(session.doc, 'undo that')!;
    expect(undone.reply).toMatch(/^Undid: Swapped panels 1 and 2 on page 2\.$/);
    const after = applyOps(session.doc, undone.ops!);
    expect(actions(after, 2)).toEqual(actions(before, 2));
    expect(undoLast(after).status).toBe('nothing');
    // The same words route to it before any model is asked.
    expect(routeIntent(session.doc, 'go back')).toMatchObject({ kind: 'undo' });
  });

  it('a change that adds a page has its Undo on the card too, and says so only when it is there', async () => {
    for (const edit of [
      { do: 'insert_splash', after: 1, action: 'The whole bridge at night.' },
      { do: 'split_page', page: 1, panel: 2 },
      { do: 'make_splash', page: 2, panel: 1, rest: 'new_page' },
      { do: 'join_pages', pages: [2, 3] }
    ]) {
      const session = newSession(plannedDoc());
      const before = session.doc;
      const llm = scriptedLlm({ director: swapTurn({ edits: [edit] }) } as never);
      await runDirectorTurn(testContext(session, { llm }), { text: 'change the pages', attachments: [] });
      const item = session.doc.conversation.at(-1)!.receipt!.items.find((i) => i.id === 'structure')!;
      expect(item.undoable, edit.do).toBe(true);
      expect(JSON.stringify(llm.calls.flatMap((c) => c.messages).filter((m) => m.role === 'tool')), edit.do).toContain('Undo is on the card.');
      expect(receiptItemState(session.doc, item)).toBe('live');
      const undone = undoIntent(session.doc, 'undo that')!;
      expect(undone.reply, edit.do).toMatch(/^Undid: /);
      const after = applyOps(session.doc, undone.ops!);
      expect(after.pages.map((p) => [p.id, p.panels.map((x) => x.id)]), edit.do).toEqual(before.pages.map((p) => [p.id, p.panels.map((x) => x.id)]));
      expect(receiptItemState(after, item), edit.do).toBe('undone');
      // Do it again, with the delete stamped by the server's clock as a save is.
      const again = applyOps(after, item.check!.map((op) => (op.op === 'page_delete' ? { ...op, deletedAt: Date.now() + 5000 } : op)));
      expect(again.pages.map((p) => p.panels.map((x) => x.action)), edit.do).toEqual(session.doc.pages.map((p) => p.panels.map((x) => x.action)));
      expect(receiptItemState(again, item), edit.do).toBe('live');
    }
  });

  it('a change too big for one Undo never says there is one', async () => {
    // Pages with a great deal written on them: more than a receipt carries.
    const start = plannedDoc();
    const long = { ...start, pages: start.pages.map((p) => ({ ...p, panels: p.panels.map((x) => ({ ...x, action: `${x.id} ${'far out at sea '.repeat(800)}`, lines: x.lines.map((l) => ({ ...l, text: `${l.id} ${'and then '.repeat(200)}` })) })) })) } as ComicDoc;
    const { session, edit } = setup(long);
    const reply = await edit(EVERY.map((page) => ({ do: 'merge_panels', page, panels: [1, 2, 3] })));
    expect(session.doc.pages.map((p) => p.panels.length)).toEqual([1, 1, 1]);
    expect(reply).not.toContain('Undo is on the card');
    expect(reply).toContain('It has no Undo');
  });

  it('after a drawing, "undo that" names the drawing and leaves the older change alone', async () => {
    const session = newSession(plannedDoc());
    const llm = scriptedLlm({ director: swapTurn({ edits: [{ do: 'swap_panels', page: 2, panels: [1, 2] }] }) } as never);
    await runDirectorTurn(testContext(session, { llm }), { text: 'swap panels 1 and 2 on page 2', attachments: [] });
    const later = drawn(session.doc, 3);
    const doc = { ...later, conversation: [...later.conversation, { id: 'msg_drew', role: 'assistant', text: 'Page 3 is drawn.', at: 9, receipt: { items: [{ id: 'draw:pg_3', kind: 'drawing', target: 'Drawing', label: 'Page 3', undoable: false, draw: { targets: [{ kind: 'page', id: 'pg_3' }] } }] } }] } as unknown as ComicDoc;
    for (const text of ['undo that', 'go back', 'take that back']) {
      const said = routeIntent(doc, text)!;
      expect(said, text).toMatchObject({ kind: 'undo', nextSteps: [] });
      expect(said.ops).toBeUndefined();
      expect(said.reply).toBe("The newest thing I did was draw page 3, and a drawing can't be undone. Nothing changed.");
    }
  });

  it('a newer change of the person’s is never undone with it', async () => {
    const session = newSession(plannedDoc());
    const llm = scriptedLlm({ director: swapTurn({ edits: [{ do: 'swap_panels', page: 2, panels: [1, 2] }] }) } as never);
    await runDirectorTurn(testContext(session, { llm }), { text: 'swap panels 1 and 2 on page 2', attachments: [] });
    const theirs = applyOps(session.doc, [{ op: 'panels_order', pageId: 'pg_2', order: session.doc.pages[1].panels.map((p) => p.id).reverse() }]);
    const said = undoIntent(theirs, 'undo');
    expect(said?.ops).toBeUndefined();
    expect(said?.reply).toMatch(/You changed/);
  });

  it('more_tools brings a group for the next round of the same turn; an old tool name still works', async () => {
    const session = newSession(drawn(plannedDoc(), ...EVERY));
    const llm = scriptedLlm({
      director: [
        { text: 'One moment.', toolCalls: [toolCall('t1', 'more_tools', { group: 'effects', why: 'rain' })] },
        { text: 'Noting it.', toolCalls: [toolCall('t2', 'add_notes', { notes: ['rainy mood'] })] },
        { text: 'It has a rainy mood now.' }
      ]
    } as never);
    await runDirectorTurn(testContext(session, { llm }), { text: 'give the whole thing a gloomier mood', attachments: [] });
    const offered = llm.calls.map((c) => (c.tools ?? []).map((t) => t.function.name));
    expect(offered[0]).toContain('more_tools');
    expect(offered[0]).not.toContain('add_effect');
    expect(offered[1]).toEqual(expect.arrayContaining(['add_effect', 'edit_structure']));
    expect(offered[1].length).toBeLessThanOrEqual(30);
    expect(session.doc.brief.notes).toContain('rainy mood');
  });
});

describe('try_variations', () => {
  it('puts different free layouts of one page on a card and changes nothing', async () => {
    const { session, ctx, turn } = setup(plannedDoc(), 'show me three versions of page 1');
    const before = session.doc;
    const reply = await tryVariationsTool(ctx, turn).execute({ page: 1, n: 3 });
    expect(session.doc).toBe(before);
    const [card] = turn.cards.filter((c) => c.type === 'variations');
    expect(card).toMatchObject({ pageId: 'pg_1', n: 1 });
    expect(reply).toContain('Nothing changed yet');
    expect((card as { takes: unknown[] }).takes.length).toBeGreaterThanOrEqual(2);
  });
});

describe('the Director’s own ideas', () => {
  const systemAndUser = (llm: ReturnType<typeof scriptedLlm>) => JSON.stringify(llm.calls[0].messages);
  /** plannedDoc made to have something worth saying: a last page that stops mid-scene. */
  const openEnded = (): ComicDoc => {
    const doc = plannedDoc();
    doc.pages[doc.pages.length - 1].turnHook = 'A shadow falls over the stall.';
    return doc;
  };

  it('"what would you change?" gets a real answer from the pages, and a card', async () => {
    const session = newSession(openEnded());
    const ideas = pageDoctor(session.doc, structureOptions(testContext(session)));
    expect(ideas.length).toBeGreaterThan(0);
    const llm = scriptedLlm({ director: [{ text: 'The opening works. I would change one thing.' }] });
    await runDirectorTurn(testContext(session, { llm }), { text: 'what would you change?', attachments: [] });
    expect(systemAndUser(llm)).toContain(ideas[0].title);
    const card = session.doc.conversation.at(-1)!.cards?.find((c) => c.type === 'ideas') as { ideas: { title: string }[] } | undefined;
    expect(card?.ideas[0].title).toBe(ideas[0].title);
    // An ordinary turn brings none.
    const quiet = newSession(openEnded());
    const other = scriptedLlm({ director: [{ text: 'Sure.' }] });
    await runDirectorTurn(testContext(quiet, { llm: other }), { text: 'thanks', attachments: [] });
    expect(quiet.doc.conversation.at(-1)!.cards?.some((c) => c.type === 'ideas') ?? false).toBe(false);
  });

  it('right after a plan, neither the card nor the reply repeats a page the plan card marks as too full', () => {
    const doc = openEnded();
    const long = 'We have to get across the harbor before the light goes out, and nobody here has ever sailed in weather like this before tonight.';
    const full = doc.pages[1].panels[1];
    full.lines = [0, 1, 2, 3, 4].map((i) => ({ ...(full.lines[0] ?? { kind: 'speech' as const }), id: `ln_full_${i}`, text: long }));
    const ctx = testContext(newSession(doc));
    const kinds = (besidePlan: boolean) => ideasNow(ctx, undefined, besidePlan).map((i) => i.kind);
    // Asked on its own it is worth saying; under a plan card it is said already.
    expect(kinds(false)).toContain('crowded_words');
    expect(kinds(true)).not.toContain('crowded_words');
    expect(kinds(true).length).toBeGreaterThan(0);
    const beside = ideasTurnCard(ctx, undefined, true) as { ideas: { title: string }[] };
    expect(JSON.stringify(beside)).not.toMatch(/too full|room to talk/i);
    expect(planIdeasNote(ideasNow(ctx, undefined, true))).not.toMatch(/too full|room to talk/i);
  });

  it('taking an idea by its name makes it, free, before the model speaks', async () => {
    const session = newSession(plannedDoc());
    const idea = pageDoctor(session.doc, structureOptions(testContext(session))).find((i) => i.edits && i.cost === 'free')!;
    expect(idea).toBeDefined();
    const before = session.doc;
    const llm = scriptedLlm({ director: [{ text: 'There it is.' }] });
    await runDirectorTurn(testContext(session, { llm }), { text: idea.title, attachments: [] });
    expect(session.doc.pages).not.toEqual(before.pages);
    expect(words(session.doc)).toEqual(words(before));
    expect(systemAndUser(llm)).toContain('the studio has already done it');
    const msg = session.doc.conversation.at(-1)!;
    expect(msg.cards?.some((c) => c.type === 'structure_change')).toBe(true);
    expect(msg.receipt?.items.some((i) => i.id === 'structure' && i.undoable)).toBe(true);
  });

  it('come once at a milestone: the first page drawn, or the last; never after a redraw', () => {
    const ctxOf = (doc: ComicDoc) => testContext(newSession(doc));
    const first = milestoneIdeasCard(ctxOf(drawn(openEnded(), 1)), ['pg_1']);
    expect(first).toMatchObject({ type: 'ideas' });
    expect(milestoneIdeasCard(ctxOf(drawn(openEnded(), 1, 2)), ['pg_2'])).toBeNull();
    expect(milestoneIdeasCard(ctxOf(drawn(openEnded(), ...EVERY)), [`pg_${EVERY.length}`])).toMatchObject({ type: 'ideas' });
    const again = drawn(openEnded(), 1);
    again.pages[0].render.history = [{ path: 'old.webp', source: 'generated', at: 0 }] as never;
    expect(milestoneIdeasCard(ctxOf(again), ['pg_1'])).toBeNull();
    expect(milestoneIdeasCard(ctxOf(drawn(openEnded(), 1)), [])).toBeNull();
  });
});
