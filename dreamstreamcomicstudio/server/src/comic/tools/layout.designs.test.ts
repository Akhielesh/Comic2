// The Director's set_page_design (LAY-5; docs/features/page-compositions.md § The Originals' designs): a Studio Original's
// page design by title ("laid out like Hat Shop"), a Studio design by id, tweaks, and "use its layouts too". Synthetic
// docs only; no model call, no spend.
import { describe, expect, it } from 'vitest';
import type { Card, ComicDoc, LayoutChangeCard } from '../../../../shared/comic/doc.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { layoutChangeIsCurrent, undoLayoutChange } from '../../../../shared/comic/composition/change.js';
import { DESIGN_HINT_RE, isDesignTurn } from '../../../../shared/comic/composition/hint.js';
import { designPickOps } from '../../../../shared/comic/composition/designPick.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { buildTurnToolset, createDirectorTurn, GROUP_HINTS } from '../tools.js';
import { MAX_TOOLS_PER_TURN } from '../extensions.js';
import { toolGroups } from './index.js';
import { layoutToolGroup, PAGE_DESIGN_RULE, setPageDesignTool } from './layout.js';

const CAPS_ON: StudioCaps = { ...DEFAULT_CAPS, composedPages: true };

const bookDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.format = { ...doc.format, lettering: 'overlay', layoutFamily: 'cinematic', layoutVariety: 'varied' };
  return doc;
};

const setup = (doc: ComicDoc = bookDoc(), userText = 'lay the pages out like Hat Shop', caps = CAPS_ON) => {
  const session = newSession(doc);
  const ctx = testContext(session, { caps });
  const turn = createDirectorTurn({ userText });
  return { session, ctx, turn };
};

const cardsOf = (cards: Card[]): LayoutChangeCard[] => cards.filter((c): c is LayoutChangeCard => c.type === 'layout_change');
const run = async (s: ReturnType<typeof setup>, args: Record<string, unknown>): Promise<string> => String(await setPageDesignTool(s.ctx, s.turn).execute(args));

describe('when set_page_design is offered', () => {
  const on = (userText: string, doc = bookDoc(), caps = CAPS_ON) => {
    const ctx = testContext(newSession(doc), { caps });
    const turn = createDirectorTurn({ userText });
    if (!layoutToolGroup.when?.(ctx, turn)) return false;
    return buildTurnToolset(ctx, turn, toolGroups()).tools.some((t) => t.spec.function.name === 'set_page_design');
  };

  it('on a turn about the page design or naming a Studio Original, with composed pages on, on a book that can wear one', () => {
    expect(on('lay it out like Hat Shop')).toBe(true);
    expect(on('make the pages look like The Fox Who Borrowed Tomorrow')).toBe(true);
    expect(on('laid out like Table Nine')).toBe(true);
    expect(on('a different page design')).toBe(true);
    expect(on('can the book look like West of the Glass Hills?')).toBe(true);
    expect(on('make the caption bigger')).toBe(false);
    expect(on('make it look like a dragon')).toBe(false);
    // The flag off, a webtoon or a handmade book: not offered.
    expect(on('lay it out like Hat Shop', bookDoc(), DEFAULT_CAPS)).toBe(false);
    expect(on('lay it out like Hat Shop', { ...bookDoc(), format: { ...bookDoc().format, kind: 'webtoon' } })).toBe(false);
    expect(on('lay it out like Hat Shop', { ...bookDoc(), handmade: { v: 1 } as unknown as ComicDoc['handmade'] })).toBe(false);
  });

  it('the hint words order the group (GROUP_HINTS.layout), stay within the per-turn ceiling, and carry the rule', () => {
    for (const text of ['a new page design', 'laid out like Harbor', 'lay the book out like the Fox one', 'the pages should look like Margin', 'cream paper', 'page numbers at the bottom'])
      expect(GROUP_HINTS.layout?.test(text) && DESIGN_HINT_RE.test(text), text).toBe(true);
    for (const text of ['make it look like a dragon', 'the paper boat sinks', 'a design for her dress']) expect(isDesignTurn(text), text).toBe(false);
    const { ctx, turn } = setup(bookDoc(), 'make the pages look like Hat Shop');
    const set = buildTurnToolset(ctx, turn, toolGroups());
    expect(set.tools.length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
    expect(set.activity.set_page_design).toBe('Setting the page design');
    expect(layoutToolGroup.promptRules?.(ctx.session.doc, ctx)).toContain(PAGE_DESIGN_RULE);
    expect(set.summaryLines.some((l) => l.startsWith('Page design: '))).toBe(true);
  });

  it("the chat's context names the page design and the page family only on a turn that offers their tools", () => {
    // Composed pages off: laying one page out still works in words (plain rows and sizes), but nothing that sets the
    // book's family or design is offered, and the context names neither (the release review: a family set in chat left a
    // book its Change button could not change).
    const lines = (caps: StudioCaps) => {
      const ctx = testContext(newSession(bookDoc()), { caps });
      const turn = createDirectorTurn({ userText: 'shuffle page 2 and change the page design' });
      const set = buildTurnToolset(ctx, turn, toolGroups());
      return { names: set.tools.map((t) => t.spec.function.name), lines: set.summaryLines };
    };
    const off = lines(DEFAULT_CAPS);
    expect(off.names).toContain('set_page_layout');
    expect(off.names).not.toContain('arrange_book');
    expect(off.names).not.toContain('set_page_design');
    expect(off.lines.some((l) => l.startsWith('Page design: '))).toBe(false);
    expect(off.lines.some((l) => l.startsWith('Page family: '))).toBe(false);
    const on = lines(CAPS_ON);
    expect(on.names).toContain('shuffle_layout');
    expect(on.names).toContain('set_page_design');
    expect(on.lines.some((l) => l.startsWith('Page design: '))).toBe(true);
    expect(on.lines.some((l) => l.startsWith('Page family: '))).toBe(true);
  });

  it('is free', () => {
    const { ctx, turn } = setup();
    expect(setPageDesignTool(ctx, turn).cost).toBe('free');
  });
});

describe('set_page_design', () => {
  it('an Original by title: the same page_design op as the sheet, one card with Undo, one line, and an offer of its layouts', async () => {
    const s = setup();
    const before = s.session.doc;
    const said = await run(s, { original: 'Hat Shop' });
    expect(s.session.doc.pageDesign?.id).toBe('hat-shop');
    expect(s.session.doc.pageDesign).toEqual(applyOps(before, designPickOps(before, 'hat-shop')).pageDesign);
    expect(said).toMatch(/^The pages now wear the pages of Four Letters and a Hat Shop: .+\. Free; Undo is on the card\./);
    expect(said).toContain('use its layouts too');
    expect(said.split('\n')).toHaveLength(1);
    const [card] = cardsOf(s.turn.cards);
    expect(card.design?.before).toBeNull();
    expect(card.design?.after?.id).toBe('hat-shop');
    expect(card.family).toBeUndefined();
    expect(layoutChangeIsCurrent(s.session.doc, card)).toBe(true);
    const undone = applyOps(s.session.doc, undoLayoutChange(card));
    expect(undone.pageDesign).toBeUndefined();
  });

  it('a full title, a key, and "use its layouts too" set the family in the same batch (one card, one Undo)', async () => {
    const s = setup(bookDoc(), 'laid out like The Fox Who Borrowed Tomorrow, layouts too');
    const said = await run(s, { original: 'The Fox Who Borrowed Tomorrow', layouts: true });
    expect(s.session.doc.pageDesign?.id).toBe('fox');
    expect(s.session.doc.format.layoutFamily).toBe('quiet');
    expect(s.session.doc.format.layoutVariety).toBe('steady');
    expect(said).toContain('laid out Quiet');
    const [card] = cardsOf(s.turn.cards);
    expect(card.family?.after).toBe('quiet');
    expect(card.design?.after?.id).toBe('fox');
    const undone = applyOps(s.session.doc, undoLayoutChange(card));
    expect(undone.pageDesign).toBeUndefined();
    expect(undone.format.layoutFamily).toBe('cinematic');

    const k = setup();
    await run(k, { original: 'night-atlas' });
    expect(k.session.doc.pageDesign?.id).toBe('night-atlas');
  });

  it('a Studio design by id, with tweaks; tweaks alone change the design the pages wear', async () => {
    const s = setup(bookDoc(), 'a different page design: editorial on cream paper');
    await run(s, { design: 'editorial', paper: 'cream' });
    expect(s.session.doc.pageDesign).toMatchObject({ id: 'editorial', paper: 'cream' });
    s.turn.cards.length = 0;
    const said = await run(s, { folio: 'none' });
    expect(s.session.doc.pageDesign).toMatchObject({ id: 'editorial', paper: 'cream', folio: 'none' });
    expect(said).toMatch(/^The pages now wear Editorial/);
    expect(await run(s, { folio: 'none' })).toMatch(/already wear Editorial/);
    expect(await run(s, {})).toMatch(/Name an Original/);
  });

  it('page numbers in a comic with its own switch: none is the switch, and the design keeps their place', async () => {
    const doc = bookDoc();
    doc.book = { titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, pageNumbers: true, auto: [] };
    const s = setup(doc, 'take the page numbers off the pages');
    await run(s, { design: 'studio' });
    expect(await run(s, { folio: 'none' })).toMatch(/^Page numbers are off\./);
    expect(s.session.doc.book?.pageNumbers).toBe(false);
    expect(s.session.doc.pageDesign).toEqual({ id: 'studio' });
    expect(await run(s, { folio: 'none' })).toMatch(/off already/);
    expect(await run(s, { folio: 'center' })).toMatch(/Page numbers are on\./);
    expect(s.session.doc.book?.pageNumbers).toBe(true);
    expect(s.session.doc.pageDesign).toMatchObject({ id: 'studio', folio: 'center' });
  });

  it('a held title says it is not out yet, with the closest published one; nothing changes', async () => {
    const s = setup(bookDoc(), 'laid out like When the Tide Clock Stopped');
    const said = await run(s, { original: 'When the Tide Clock Stopped' });
    expect(said).toBe("That Studio Original isn't out yet. The closest is the page design of The Harbor That Listened: say if you'd like it.");
    expect(s.session.doc.pageDesign).toBeUndefined();
    expect(cardsOf(s.turn.cards)).toHaveLength(0);
  });

  it('a book that is not ours: one sentence with the closest Studio design, never its name; nothing changes', async () => {
    const s = setup(bookDoc(), 'lay it out like Blade Squad Tokyo, the manga');
    const said = await run(s, { original: 'Blade Squad Tokyo' });
    expect(said).not.toMatch(/Blade|Squad|Tokyo/);
    expect(said).toBe("That book isn't one of ours, so the closest I can offer is the Studio design Manga margin: say if you'd like it.");
    expect(said.match(/[.!?](\s|$)/g)).toHaveLength(1);
    expect(s.session.doc.pageDesign).toBeUndefined();
    const plain = setup(bookDoc(), 'lay it out like Some Other Book');
    expect(await run(plain, { original: 'Some Other Book' })).toContain('the Studio design Studio:');
  });

  it('young voices: every Original wears its design; layouts stay calm; the closest Studio design is Picture book', async () => {
    const young = { ...CAPS_ON, youngCreator: true as const };
    const s = setup(bookDoc(), 'make the pages look like The Girl in the Margin, layouts too', young);
    const said = await run(s, { original: 'The Girl in the Margin', layouts: true });
    expect(s.session.doc.pageDesign?.id).toBe('margin');
    expect(s.session.doc.format.layoutFamily).not.toBe('manga');
    expect(said).toMatch(/aren't for this book, so the pages keep theirs/);
    expect(said).not.toMatch(/child|\bage\b/i);
    const other = setup(bookDoc(), 'lay it out like a different book', young);
    expect(await run(other, { original: 'Not Ours At All' })).toContain('the Studio design Picture book:');
  });

  it('a webtoon or a handmade book is answered in words', async () => {
    const web = setup({ ...bookDoc(), format: { ...bookDoc().format, kind: 'webtoon' } });
    expect(await run(web, { original: 'Hat Shop' })).toMatch(/webtoon .* no page design/);
    const hand = setup({ ...bookDoc(), handmade: { v: 1 } as unknown as ComicDoc['handmade'] });
    expect(await run(hand, { original: 'Hat Shop' })).toMatch(/keep their own design/);
    expect(hand.session.doc.pageDesign).toBeUndefined();
  });
});
