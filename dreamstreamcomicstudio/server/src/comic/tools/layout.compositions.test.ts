// The Director's free layout tools (LAY-1; docs/features/page-compositions.md § In chat): set_page_layout,
// shuffle_layout and arrange_book. Synthetic docs only; no model call, no spend.
import { describe, expect, it } from 'vitest';
import { applyOps } from '../../../../shared/comic/ops.js';
import { pageSpecHash, type Card, type ComicDoc, type LayoutChangeCard } from '../../../../shared/comic/doc.js';
import { compositionOf } from '../../../../shared/comic/composition/choose.js';
import { candidatesFor } from '../../../../shared/comic/composition/choose.js';
import { COMPOSITIONS, drawableFor } from '../../../../shared/comic/composition/catalog.js';
import { layoutChangeIsCurrent, undoLayoutChange } from '../../../../shared/comic/composition/change.js';
import { isLayoutTurn } from '../../../../shared/comic/composition/hint.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { buildTurnToolset, createDirectorTurn, GROUP_HINTS } from '../tools.js';
import { MAX_TOOLS_PER_TURN } from '../extensions.js';
import { sanitizeFormatPatch, sanitizePatchOps } from '../jobs.js';
import { toolGroups } from './index.js';
import { arrangeBookTool, LAYOUTS_OFF, layoutSummaryLines, layoutToolGroup, setPageDesignTool, setPageLayoutTool, shuffleLayoutTool } from './layout.js';

/** Composed pages on (COMIC_COMPOSED_PAGES): the layout tools are for those accounts alone. */
const CAPS_ON: StudioCaps = { ...DEFAULT_CAPS, composedPages: true };

const composedDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.format = { ...doc.format, layoutFamily: 'cinematic', layoutVariety: 'varied' };
  return doc;
};

const drawn = (doc: ComicDoc, n: number): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) =>
    p.n === n ? { ...p, render: { status: 'ready', history: [], asset: { path: `u/x/${p.id}.webp`, source: 'generated', at: 1, w: 800, h: 1200 }, specHash: pageSpecHash(doc, p) } } : p
  )
});

/** Page n is drawing now (queued for the image job or on it). */
const drawing = (doc: ComicDoc, n: number, status: 'queued' | 'rendering' = 'rendering'): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (p.n === n ? { ...p, render: { ...p.render, status, history: [] } } : p))
});

const setup = (doc: ComicDoc = composedDoc(), userText = 'lay out page 2 as something bigger', caps: StudioCaps = CAPS_ON) => {
  const session = newSession(doc);
  const ctx = testContext(session, { caps });
  const turn = createDirectorTurn({ userText });
  return { session, ctx, turn };
};

const cardsOf = (cards: Card[]): LayoutChangeCard[] => cards.filter((c): c is LayoutChangeCard => c.type === 'layout_change');

describe('when the layout tools are offered', () => {
  it('only on a turn about layouts (or one panel of a drawn page), on a book with pages, never handmade', () => {
    const { ctx } = setup();
    const on = (userText: string, doc = composedDoc()) => !!layoutToolGroup.when?.(testContext(newSession(doc), { caps: CAPS_ON }), createDirectorTurn({ userText }));
    expect(on('shuffle page 2')).toBe(true);
    expect(on('make the pages more cinematic')).toBe(true);
    expect(on('a splash page for the reveal')).toBe(true);
    expect(on('lay out page 3 as one big picture')).toBe(true);
    expect(on('make the caption bigger')).toBe(false);
    expect(on('write a funnier ending')).toBe(false);
    expect(on('shuffle page 2', { ...composedDoc(), handmade: { v: 1 } as unknown as ComicDoc['handmade'] })).toBe(false);
    expect(on('fix panel 2 on page 1')).toBe(false);
    expect(on('fix panel 2 on page 1', drawn(composedDoc(), 1))).toBe(true);
    expect(ctx.session.doc.pages.length).toBe(3);
  });

  it('the hint words match GROUP_HINTS.layout, and a layout turn stays within the per-turn ceiling', () => {
    for (const text of ['shuffle page 2', 'rearrange the pages', 'a different panel layout', 'fix panel 3 on page 1']) expect(GROUP_HINTS.layout?.test(text), text).toBe(true);
    for (const text of ['make the caption bigger', 'the layer is wrong', 'outline the story']) {
      expect(GROUP_HINTS.layout?.test(text), text).toBe(false);
      expect(isLayoutTurn(text), text).toBe(false);
    }
    const { ctx, turn } = setup(composedDoc(), 'shuffle page 2');
    const set = buildTurnToolset(ctx, turn, toolGroups());
    const names = set.tools.map((t) => t.spec.function.name);
    expect(names).toEqual(expect.arrayContaining(['set_page_layout', 'shuffle_layout', 'arrange_book']));
    expect(names).not.toContain('fix_panel');
    expect(names.length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
    for (const name of ['set_page_layout', 'shuffle_layout', 'arrange_book']) expect(set.activity[name]).toEqual(expect.any(String));
  });

  it('a fix-panel turn carries fix_panel alone and a layout turn the three layout tools, each with its own rule', () => {
    const doc = drawn(composedDoc(), 1);
    const halves = (userText: string) => {
      const ctx = testContext(newSession(doc), { caps: CAPS_ON });
      const turn = createDirectorTurn({ userText });
      const names = layoutToolGroup.tools(ctx, turn).map((t) => t.spec.function.name);
      return { names, rules: layoutToolGroup.promptRules?.(doc, ctx) ?? '', lines: layoutToolGroup.summaryLines?.(doc, turn) ?? [] };
    };
    const fix = halves('redraw page 1 panel 2, the hands are wrong');
    expect(fix.names).toEqual(['fix_panel']);
    expect(fix.rules).toContain('FIX ONE PANEL');
    expect(fix.rules).not.toContain('PAGE LAYOUTS');
    expect(fix.lines).toEqual([]);
    const lay = halves('shuffle page 2');
    expect(lay.names).toEqual(['set_page_layout', 'shuffle_layout', 'arrange_book']);
    expect(lay.rules).toContain('PAGE LAYOUTS');
    expect(lay.rules).not.toContain('FIX ONE PANEL');
    expect(lay.lines[0]).toMatch(/^Page family: /);
    expect(halves('').names).toEqual(['fix_panel', 'set_page_layout', 'shuffle_layout', 'arrange_book']);
  });

  it('every layout tool is free', () => {
    const { ctx, turn } = setup();
    for (const t of [setPageLayoutTool(ctx, turn), shuffleLayoutTool(ctx, turn), arrangeBookTool(ctx, turn)]) {
      expect(t.cost).toBe('free');
      expect(t.spec.function.description.startsWith('FREE — ')).toBe(true);
    }
  });
});

describe('with composed pages off (COMIC_COMPOSED_PAGES)', () => {
  it('a layout turn offers no layout tool, no layout rule and no family line; a fix-panel turn keeps fix_panel', () => {
    const doc = drawn(composedDoc(), 1);
    const off = (userText: string) => {
      const ctx = testContext(newSession(doc), { caps: DEFAULT_CAPS });
      const turn = createDirectorTurn({ userText });
      const when = !!layoutToolGroup.when?.(ctx, turn);
      const set = buildTurnToolset(ctx, turn, toolGroups());
      return { when, names: set.tools.map((t) => t.spec.function.name), rules: set.promptRules.join('\n'), lines: set.summaryLines };
    };
    for (const text of ['shuffle page 2', 'make the pages more cinematic', 'a splash page for the reveal', 'rearrange the pages']) {
      const o = off(text);
      expect(o.when, text).toBe(false);
      for (const name of ['set_page_layout', 'shuffle_layout', 'arrange_book', 'set_page_design']) expect(o.names, text).not.toContain(name);
      expect(o.rules, text).not.toContain('PAGE LAYOUTS');
      expect(o.lines.some((l) => l.startsWith('Page family: ')), text).toBe(false);
    }
    const fix = off('redraw page 1 panel 2, the hands are wrong');
    expect(fix.names).toContain('fix_panel');
    expect(fix.names).not.toContain('arrange_book');
    expect(fix.rules).not.toContain('PAGE LAYOUTS');
    // The group seated with no half named (its fallback) and the rules read without this turn's halves: no layout half.
    const ctx = testContext(newSession(doc), { caps: DEFAULT_CAPS });
    expect(layoutToolGroup.tools(ctx, createDirectorTurn({ userText: '' })).map((t) => t.spec.function.name)).toEqual(['fix_panel']);
    expect(layoutToolGroup.promptRules?.(doc, testContext(newSession(doc), { caps: DEFAULT_CAPS })) ?? '').not.toContain('PAGE LAYOUTS');
    expect(layoutToolGroup.summaryLines?.(doc, createDirectorTurn({ userText: 'shuffle page 2' })) ?? []).toEqual([]);
  });

  it('every layout and design tool refuses in words and changes nothing, so no book gets a family its own controls cannot change', async () => {
    for (const doc of [plannedDoc(), composedDoc()]) {
      const { session, ctx, turn } = setup(doc, 'make the pages cinematic', DEFAULT_CAPS);
      const before = session.doc;
      expect(await arrangeBookTool(ctx, turn).execute({ family: 'cinematic', variety: 'bold' })).toBe(LAYOUTS_OFF);
      expect(await setPageLayoutTool(ctx, turn).execute({ pages: [2], feel: 'reveal' })).toBe(LAYOUTS_OFF);
      expect(await shuffleLayoutTool(ctx, turn).execute({ page: 2 })).toBe(LAYOUTS_OFF);
      expect(await setPageDesignTool(ctx, turn).execute({ original: 'Hat Shop', layouts: true })).toBe(LAYOUTS_OFF);
      expect(session.doc).toBe(before);
      expect(cardsOf(turn.cards)).toHaveLength(0);
    }
    expect(LAYOUTS_OFF).not.toMatch(/\$|¢/);
  });

  it("a client patch can't give a book its first family; a family change on a composed book and the Undo that clears one still pass", () => {
    const by = (caps: StudioCaps) => ({ userId: 'u_layout_test', caps, rating: 'PG-13' as const, now: 1 });
    const first = [{ op: 'format', patch: { layoutFamily: 'cinematic', layoutVariety: 'bold' } }];
    expect(() => sanitizePatchOps(plannedDoc(), first, by(DEFAULT_CAPS))).toThrow(/Page layouts are not on/);
    expect(sanitizePatchOps(plannedDoc(), first, by(CAPS_ON))).toEqual([{ op: 'format', patch: { layoutFamily: 'cinematic', layoutVariety: 'bold' } }]);
    // A variety alone, the Undo of a first family (null) and a change on a book that already has one: today's.
    expect(sanitizePatchOps(plannedDoc(), [{ op: 'format', patch: { layoutVariety: 'steady' } }], by(DEFAULT_CAPS))).toHaveLength(1);
    expect(sanitizePatchOps(composedDoc(), [{ op: 'format', patch: { layoutFamily: null, layoutVariety: null } }], by(DEFAULT_CAPS))).toHaveLength(1);
    expect(sanitizePatchOps(composedDoc(), [{ op: 'format', patch: { layoutFamily: 'classic' } }], by(DEFAULT_CAPS))).toHaveLength(1);
  });
});

describe('set_page_layout', () => {
  it('lays out a page in a named layout: one op, the person picked it, a card, the name and why', async () => {
    const { session, ctx, turn } = setup();
    const page2 = session.doc.pages[1];
    const name = candidatesFor(session.doc, 3).map((c) => c.entry).find((e) => compositionOf(session.doc, page2)?.id !== e.id)!;
    const reply = await setPageLayoutTool(ctx, turn).execute({ pages: [2], layout: name.name });
    const after = session.doc.pages[1];
    expect(after.composition).toMatchObject({ id: name.id, by: 'person' });
    expect(compositionOf(session.doc, after)?.id).toBe(name.id);
    expect(reply).toContain(`Page 2 is now ${name.name}`);
    expect(reply).toContain('Free');
    expect(reply).not.toMatch(/\$|¢/);
    const cards = cardsOf(turn.cards);
    expect(cards).toHaveLength(1);
    expect(cards[0].changes.map((c) => c.n)).toEqual([2]);
    expect(layoutChangeIsCurrent(session.doc, cards[0])).toBe(true);
    // The card's Undo puts the page back exactly.
    const undone = applyOps(session.doc, undoLayoutChange(cards[0]));
    expect(undone.pages[1].layout).toBe(page2.layout);
    expect(undone.pages[1].panels.map((p) => p.size)).toEqual(page2.panels.map((p) => p.size));
    expect(undone.pages[1].composition).toEqual(page2.composition);
  });

  it('a feel lets the chooser fill the page for that beat', async () => {
    const { session, ctx, turn } = setup();
    const reply = await setPageLayoutTool(ctx, turn).execute({ pages: [1, 3], feel: 'quiet' });
    expect(reply).toMatch(/Page 1 is now|Page 3 is now|already have/);
    for (const c of cardsOf(turn.cards)[0]?.changes ?? []) {
      const page = session.doc.pages.find((p) => p.id === c.pageId)!;
      expect(page.composition).toMatchObject({ by: 'person', beat: 'quiet' });
    }
  });

  it('refuses a drawn page in words, a wrong panel count with the options, and an unknown name', async () => {
    const { session, ctx, turn } = setup(drawn(composedDoc(), 2));
    const before = session.doc.pages[1];
    const drawnReply = await setPageLayoutTool(ctx, turn).execute({ pages: [2], feel: 'action' });
    expect(drawnReply).toContain('Page 2 is drawn, so its layout stays');
    expect(session.doc.pages[1]).toEqual(before);
    expect(cardsOf(turn.cards)).toHaveLength(0);
    const unknown = await setPageLayoutTool(ctx, turn).execute({ pages: [1], layout: 'Moon spiral' });
    expect(unknown).toMatch(/^Error: "Moon spiral" isn't a layout I can draw\. Layouts with 3 panels:/);
    const twoPanel = candidatesFor(session.doc, 2)[0].entry;
    const count = await setPageLayoutTool(ctx, turn).execute({ pages: [1], layout: twoPanel.id });
    expect(count).toContain(`has 2 panels; page 1 has 3`);
    expect(await setPageLayoutTool(ctx, turn).execute({ pages: [9], feel: 'quiet' })).toMatch(/^Error: There is no page 9/);
    expect(await setPageLayoutTool(ctx, turn).execute({ pages: [1] })).toMatch(/^Error: Name a layout, or pass a feel/);
  });

  it('a page drawing now keeps its layout, in words, from every layout tool', async () => {
    for (const status of ['queued', 'rendering'] as const) {
      const { session, ctx, turn } = setup(drawing(composedDoc(), 2, status), 'shuffle page 2');
      const before = session.doc.pages[1];
      expect(await setPageLayoutTool(ctx, turn).execute({ pages: [2], feel: 'action' })).toBe('Page 2 is drawing now, so its layout waits. Ask again when the drawing is done.');
      expect(await shuffleLayoutTool(ctx, turn).execute({ page: 2 })).toContain('Page 2 is drawing now');
      const reply = await arrangeBookTool(ctx, turn).execute({ family: 'manga', variety: 'bold' });
      expect(session.doc.pages[1]).toEqual(before);
      expect(reply).toContain('1 page drawing now');
    }
  });

  it('a layout that is not for the book’s kind is refused with the ones that are', async () => {
    const webtoon: ComicDoc = { ...composedDoc(), format: { ...composedDoc().format, kind: 'webtoon', layoutFamily: 'webtoon' } };
    const { session, ctx, turn } = setup(webtoon, 'lay out page 1 differently');
    const notStacked = COMPOSITIONS.find((e) => drawableFor(e) && e.panels === 3 && !e.kinds.includes('webtoon'));
    if (!notStacked) return;
    const before = session.doc;
    const reply = await setPageLayoutTool(ctx, turn).execute({ pages: [1], layout: notStacked.id });
    expect(reply).toMatch(/^Error: ".+" isn't a layout for this webtoon\. /);
    expect(session.doc).toBe(before);
  });
});

describe('shuffle_layout', () => {
  it('gives a page another layout than the one it has, as the person’s pick', async () => {
    const { session, ctx, turn } = setup(composedDoc(), 'shuffle page 1');
    await arrangeBookTool(ctx, createDirectorTurn()).execute({ family: 'cinematic' });
    const was = session.doc.pages[0].composition?.id;
    const reply = await shuffleLayoutTool(ctx, turn).execute({ page: 1 });
    expect(reply).toMatch(/^Page 1 is now /);
    expect(session.doc.pages[0].composition?.id).not.toBe(was);
    expect(session.doc.pages[0].composition?.by).toBe('person');
    expect(cardsOf(turn.cards)).toHaveLength(1);
  });

  it('a drawn page is refused in words and nothing changes', async () => {
    const { session, ctx, turn } = setup(drawn(composedDoc(), 1), 'shuffle page 1');
    const before = session.doc;
    expect(await shuffleLayoutTool(ctx, turn).execute({ page: 1 })).toContain('Page 1 is drawn');
    expect(session.doc).toBe(before);
  });
});

describe('arrange_book', () => {
  it('sets the family, lays out the Director’s pages again, keeps drawn and chosen pages, one card with the family', async () => {
    const start = drawn(composedDoc(), 3);
    const { session, ctx, turn } = setup(start, 'make the pages more manga');
    await setPageLayoutTool(ctx, createDirectorTurn()).execute({ pages: [2], feel: 'talk' });
    const chosen = session.doc.pages[1];
    const reply = await arrangeBookTool(ctx, turn).execute({ family: 'manga', variety: 'bold' });
    expect(session.doc.format).toMatchObject({ layoutFamily: 'manga', layoutVariety: 'bold' });
    expect(session.doc.pages[1]).toEqual(chosen);
    expect(session.doc.pages[2].render.asset?.path).toBeTruthy();
    expect(session.doc.pages[2].layout).toBe(start.pages[2].layout);
    expect(reply).toMatch(/^Pages are now Manga, bold: /);
    expect(reply).toContain('1 drawn page');
    expect(reply).toContain('1 page the person chose');
    const card = cardsOf(turn.cards)[0];
    expect(card.family).toEqual({ before: 'cinematic', after: 'manga', variety: 'bold', beforeVariety: 'varied' });
    expect(card.changes.every((c) => c.pageId === 'pg_1')).toBe(true);
    // Undo restores the family and the page.
    const undone = applyOps(session.doc, undoLayoutChange(card));
    expect(undone.format).toMatchObject({ layoutFamily: 'cinematic', layoutVariety: 'varied' });
  });

  it('a book without a family gets one, and the card’s Undo clears it again', async () => {
    const { session, ctx, turn } = setup(plannedDoc(), 'rearrange the pages, more cinematic');
    await arrangeBookTool(ctx, turn).execute({ family: 'cinematic' });
    expect(session.doc.format.layoutFamily).toBe('cinematic');
    const card = cardsOf(turn.cards)[0];
    expect(card.family?.before).toBeUndefined();
    const undone = applyOps(session.doc, undoLayoutChange(card));
    expect(undone.format.layoutFamily).toBeUndefined();
    expect(undone.format.layoutVariety).toBeUndefined();
    expect(undone.pages.map((p) => p.layout)).toEqual(plannedDoc().pages.map((p) => p.layout));
  });

  it('a kids book keeps calm families and never goes bold', async () => {
    const kidsCaps = { ...CAPS_ON, youngCreator: true as const };
    const { session, ctx, turn } = setup(composedDoc(), 'make the pages more action', kidsCaps);
    const refused = await arrangeBookTool(ctx, turn).execute({ family: 'action' });
    expect(refused).toContain('This book keeps calm pages');
    expect(refused).not.toMatch(/\bchild|\bages?\b|\bkids?\b|\byoung/i);
    expect(session.doc.format.layoutFamily).toBe('cinematic');
    const calm = await arrangeBookTool(ctx, turn).execute({ family: 'picturebook', variety: 'bold' });
    expect(session.doc.format).toMatchObject({ layoutFamily: 'picturebook', layoutVariety: 'varied' });
    expect(calm).toContain('kept varied');
  });

  it('a kids strip keeps its own Strip family: a change of variety alone and Strip itself both work', async () => {
    const kidsCaps = { ...CAPS_ON, youngCreator: true as const };
    const strip: ComicDoc = { ...composedDoc(), format: { ...composedDoc().format, kind: 'strip', layoutFamily: 'strip', layoutVariety: 'steady' } };
    const { session, ctx, turn } = setup(strip, 'make the pages more varied', kidsCaps);
    const varied = await arrangeBookTool(ctx, turn).execute({ variety: 'varied' });
    expect(varied).toMatch(/^Pages are now Strip/);
    expect(session.doc.format).toMatchObject({ layoutFamily: 'strip', layoutVariety: 'varied' });
    expect(await arrangeBookTool(ctx, turn).execute({ family: 'strip' })).toMatch(/^Pages are now Strip/);
    expect(await arrangeBookTool(ctx, turn).execute({ family: 'action' })).toMatch(/^This book keeps calm pages: pick Strip, /);
  });

  it('the summary line names the family and each page’s layout while the group is offered', async () => {
    const { session, ctx } = setup();
    await arrangeBookTool(ctx, createDirectorTurn()).execute({ family: 'cinematic' });
    const [line] = layoutSummaryLines(session.doc);
    expect(line).toMatch(/^Page family: Cinematic, varied/);
    expect(line).toMatch(/Layouts: p1 /);
    expect(layoutSummaryLines(plannedDoc())[0]).toBe('Page family: none yet (rows as written)');
  });
});

describe('the conflict guard', () => {
  it("holds the Director's layout for a page the person re-laid mid-turn, and says so", async () => {
    const caps = { ...CAPS_ON, liveAgent: { queue: false, steer: false, conflicts: true } };
    const { session, ctx, turn } = setup(composedDoc(), 'shuffle page 2', caps);
    turn.startRev = session.doc.rev;
    const entry = candidatesFor(session.doc, 3)[0].entry;
    session.commit([{ op: 'page_composition', pageId: 'pg_2', composition: { id: entry.id, v: 1, by: 'person' } }], { origin: 'user' });
    const mine = session.doc.pages[1];
    const reply = await shuffleLayoutTool(ctx, turn).execute({ page: 2 });
    expect(session.doc.pages[1]).toEqual(mine);
    expect(turn.conflicts?.length).toBe(1);
    expect(turn.conflicts?.[0]).toMatchObject({ mine: 'Your layout for this page.', theirs: 'A new layout for the page.' });
    expect(reply).toMatch(/Conflict/);
    expect(cardsOf(turn.cards)).toHaveLength(0);
  });
});

describe('the format sanitizer keeps the Undo of a first family', () => {
  it('null clears a family or variety, a known id passes, anything else is refused', () => {
    expect(sanitizeFormatPatch({ layoutFamily: null, layoutVariety: null })).toEqual({ layoutFamily: undefined, layoutVariety: undefined });
    expect(sanitizeFormatPatch({ layoutFamily: 'manga', layoutVariety: 'bold' })).toEqual({ layoutFamily: 'manga', layoutVariety: 'bold' });
    expect(() => sanitizeFormatPatch({ layoutFamily: 'wobbly' })).toThrow(/layoutFamily/);
    expect(() => sanitizeFormatPatch({ layoutVariety: 3 })).toThrow(/layoutVariety/);
    const doc = applyOps(composedDoc(), [{ op: 'format', patch: sanitizeFormatPatch({ layoutFamily: null, layoutVariety: null }) }]);
    expect('layoutFamily' in doc.format ? doc.format.layoutFamily : undefined).toBeUndefined();
  });
});
