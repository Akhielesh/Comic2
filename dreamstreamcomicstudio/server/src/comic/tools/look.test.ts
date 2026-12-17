// @vitest-environment node
// The Director's eye (dr-eye): look_at_pages only on a look turn, at most 2 drawn pages a turn, never a held-back one;
// the pictures queue for the Director's next call; the cost line in the person's own money words; set_continuity free.
import { describe, expect, it } from 'vitest';
import type { ComicDoc, Page } from '../../../../shared/comic/doc.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { createDirectorTurn } from '../tools.js';
import { costViewFor, DOLLAR_VIEW } from '../costText.js';
import { estimateLookUsd, LOOK_LIMIT, lookCallSent, lookCostLine, lookCostWords, lookToolGroup, takeLookImages, turnLookOf } from './look.js';
import { resolveContinuity } from '../../../../shared/comic/continuity.js';

const PNG = 'data:image/png;base64,UEFHRQ==';

/** A planned comic whose first `drawn` pages are drawn (synthetic paths in the fake store). */
const drawnDoc = (drawn = 3): ComicDoc => {
  const doc = plannedDoc();
  return {
    ...doc,
    pages: doc.pages.map((p, i) =>
      i < drawn ? ({ ...p, render: { ...p.render, status: 'ready', asset: { path: `u/owner/proj-1/page-${p.n}.webp`, w: 832, h: 1248 } } } as Page) : p
    )
  };
};

const setup = (doc: ComicDoc, userText: string, opts: { focusPageId?: string } = {}) => {
  const ctx = testContext(newSession(doc));
  for (const p of doc.pages) if (p.render.asset?.path) ctx.assetsFake.files.set(p.render.asset.path, PNG);
  const turn = createDirectorTurn({ userText, ...(opts.focusPageId ? { focus: { pageId: opts.focusPageId } } : {}) });
  return { ctx, turn };
};

const lookTool = (ctx: ReturnType<typeof setup>['ctx'], turn: ReturnType<typeof setup>['turn']) =>
  lookToolGroup.tools(ctx, turn).find((t) => t.spec.function.name === 'look_at_pages')!;

describe('the look group gate', () => {
  it('is offered only when asked how a named or open page looks, on a comic with drawn art', () => {
    const doc = drawnDoc();
    expect(lookToolGroup.when!(setup(doc, 'how does page 2 look?').ctx, setup(doc, 'how does page 2 look?').turn)).toBe(true);
    const plain = setup(doc, 'add a dragon on page 2');
    expect(lookToolGroup.when!(plain.ctx, plain.turn)).toBe(false);
    const open = setup(doc, 'the hands look wrong', { focusPageId: doc.pages[0].id });
    expect(lookToolGroup.when!(open.ctx, open.turn)).toBe(true);
    const undrawn = setup(plannedDoc(), 'how does page 2 look?');
    expect(lookToolGroup.when!(undrawn.ctx, undrawn.turn)).toBe(false);
  });

  it('brings fix_panel unless the turn names one panel (the layout group offers it then)', () => {
    const doc = drawnDoc();
    const a = setup(doc, 'does page 2 look right?');
    expect(lookToolGroup.tools(a.ctx, a.turn).map((t) => t.spec.function.name)).toEqual(['look_at_pages', 'set_continuity', 'fix_panel']);
    const b = setup(doc, 'fix panel 2 on page 3, the hands look wrong');
    expect(lookToolGroup.tools(b.ctx, b.turn).map((t) => t.spec.function.name)).toEqual(['look_at_pages', 'set_continuity']);
  });
});

describe('look_at_pages', () => {
  it('queues the previews for the next call and answers with what the studio knows', async () => {
    const doc = drawnDoc();
    const { ctx, turn } = setup(doc, 'look at page 2');
    const out = await lookTool(ctx, turn).execute({ pages: [2] });
    expect(out).toMatch(/^Looking at page 2/);
    expect(out).toMatch(/PAGE 2/);
    expect(out).toMatch(/do not state a price/);
    expect(turn.lookImages?.filter((p) => p.type === 'image_url')).toHaveLength(1);
    // Asked for, not sent yet: nothing is charged until a call carries the picture.
    expect(turnLookOf(turn)).toMatchObject({ looked: ['page 2'], labels: [], usd: 0 });
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('costs one sending of the pictures per call that carries them, and nothing when no call does', async () => {
    const doc = drawnDoc();
    const { ctx, turn } = setup(doc, 'look at page 2');
    await lookTool(ctx, turn).execute({ pages: [2] });
    // A call before the pictures join the transcript carries nothing.
    lookCallSent(turn);
    expect(turnLookOf(turn)).toMatchObject({ labels: [], usd: 0 });
    const parts = takeLookImages(turn);
    expect(parts.filter((p) => p.type === 'image_url')).toHaveLength(1);
    expect(turn.lookImages).toEqual([]);
    const once = estimateLookUsd(1, { model: 'google/gemini-3.8-flash', byok: false, aspect: 832 / 1248 });
    lookCallSent(turn);
    expect(turnLookOf(turn)!.labels).toEqual(['page 2']);
    const firstUsd = turnLookOf(turn)!.usd;
    expect(firstUsd).toBeGreaterThan(0);
    // Four calls carried the picture: four sendings of it.
    lookCallSent(turn);
    lookCallSent(turn);
    lookCallSent(turn);
    expect(turnLookOf(turn)!.usd).toBeCloseTo(firstUsd * 4, 10);
    expect(estimateLookUsd(1, { model: 'google/gemini-3.8-flash', byok: false, aspect: 832 / 1248, calls: 4 })).toBeCloseTo(once * 4, 10);
  });

  it('a page already looked at this turn says so instead of an empty answer', async () => {
    const doc = drawnDoc();
    const { ctx, turn } = setup(doc, 'look at page 2');
    const tool = lookTool(ctx, turn);
    await tool.execute({ pages: [2] });
    expect(await tool.execute({ pages: [2] })).toBe('Nothing to look at: page 2 was already looked at this turn (answer from what you saw).');
  });

  it(`looks at no more than ${LOOK_LIMIT} a turn, across calls`, async () => {
    const doc = drawnDoc(3);
    const { ctx, turn } = setup(doc, 'check pages 1, 2 and 3');
    const tool = lookTool(ctx, turn);
    const out = await tool.execute({ pages: [1, 2, 3] });
    expect(out).toMatch(/Over the limit of 2 a turn: page 3/);
    expect(turnLookOf(turn)!.looked).toEqual(['page 1', 'page 2']);
    expect(await tool.execute({ pages: [3] })).toMatch(/^Refused: you already looked at 2/);
  });

  it('never sends an undrawn or held-back page', async () => {
    const doc = drawnDoc(2);
    doc.pages[1] = { ...doc.pages[1], render: { ...doc.pages[1].render, withheld: true } } as unknown as Page;
    const { ctx, turn } = setup(doc, 'look at pages 2 and 3');
    const out = await lookTool(ctx, turn).execute({ pages: [2, 3] });
    expect(out).toMatch(/Nothing to look at: page 2 isn't drawn \(held back\); page 3 isn't drawn/);
    expect(turn.lookImages ?? []).toHaveLength(0);
    expect(turnLookOf(turn)).toBeUndefined();
  });

  it('a page that fails to load is said, not sent', async () => {
    const doc = drawnDoc(1);
    const { ctx, turn } = setup(doc, 'look at page 1');
    ctx.assets.previewDataUrl = async () => {
      throw new Error('gone');
    };
    const out = await lookTool(ctx, turn).execute({ pages: [1] });
    expect(out).toMatch(/could not be loaded/);
    expect(turnLookOf(turn)).toBeUndefined();
  });
});

describe('the cost statement', () => {
  it('an own key or an admin reads "<1¢"; a governed person reads a share of the usage, never $ or ¢', () => {
    const usd = estimateLookUsd(1, { model: 'google/gemini-3.8-flash', byok: false });
    expect(usd).toBeGreaterThan(0);
    expect(usd).toBeLessThan(0.01);
    expect(lookCostWords(usd, DOLLAR_VIEW)).toBe('<1¢');
    expect(lookCostLine(['page 3'], usd, DOLLAR_VIEW)).toBe('Looking at page 3 cost <1¢.');
    const governed = costViewFor({ admin: false, byok: false, usage: { governed: true, pctPerStandardPage: 1.2 } } as never);
    const line = lookCostLine(['page 2', 'page 4'], usd, governed);
    expect(line).toMatch(/^Looking at pages 2 and 4 used .*% of your usage\.$/);
    expect(line).not.toMatch(/[$¢]/);
    expect(lookCostLine(['the cover'], 0, governed)).toBe('Looking at the cover used a tiny share of your usage.');
    expect(lookCostLine([], usd, DOLLAR_VIEW)).toBe('');
  });

  it('an own key pays no markup', () => {
    const own = estimateLookUsd(2, { model: 'google/gemini-3.8-flash', byok: true });
    const platform = estimateLookUsd(2, { model: 'google/gemini-3.8-flash', byok: false });
    expect(platform).toBeGreaterThan(own);
  });
});

describe('set_continuity', () => {
  it('sets what someone carries from a page on, free, through the guard', async () => {
    const doc = drawnDoc();
    const who = doc.pages[1].panels.flatMap((p) => p.castIds)[0] ?? doc.cast[0].id;
    const name = doc.cast.find((c) => c.id === who)!.name;
    const { ctx, turn } = setup(doc, 'look at page 2, she should be holding the lantern');
    const tool = lookToolGroup.tools(ctx, turn).find((t) => t.spec.function.name === 'set_continuity')!;
    expect(tool.cost).toBe('free');
    const out = await tool.execute({ page: 2, who: name, field: 'holding', value: 'the lantern' });
    expect(out).toMatch(/from page 2 on: the lantern/);
    expect(resolveContinuity(ctx.session.doc, ctx.session.doc.pages[1].id)!.cast[who]?.holding).toEqual(['the lantern']);
  });
});
