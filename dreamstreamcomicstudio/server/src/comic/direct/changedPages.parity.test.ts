// @vitest-environment node
// One price for the changed pages (docs/features/direct.md § The changed pages are one job): what the board's one button
// shows is what the chat's chip shows, what the server quotes, what its Approve names, and what then gets drawn. In both
// money modes. Synthetic comic only; no model call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coverSpecHash, emptyRender, isPageStale, pageSpecHash, sheetSpecHash, type ComicDoc } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { quoteRenderPages } from '../../../../shared/comic/plan.js';
import { boardTray, changedPagesOffer } from '../../../../shared/comic/direct/tray.js';
import { JOB_TIMINGS, estimateSpendAction, nextStepsFor, runAction, startAction, withPictureMarks } from '../jobs.js';
import { registryPriceBook } from '../models/index.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';

const PRICES = registryPriceBook();
const drawn = (path: string, specHash: string) => ({ ...emptyRender(), status: 'ready' as const, asset: { path, source: 'generated' as const, at: 1 }, specHash });
/** Every character, page and the cover drawn from the comic as it is. */
const finished = (): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  doc.cast.forEach((c) => (c.sheet = drawn(`${c.id}.webp`, sheetSpecHash(doc, c))));
  doc.pages.forEach((p) => (p.render = drawn(`${p.id}.webp`, pageSpecHash(doc, p))));
  doc.cover.render = drawn('cover.webp', coverSpecHash(doc));
  return doc;
};
const change = (doc: ComicDoc, ops: DocOp[]) => applyOps(doc, withPictureMarks(doc, ops));
const LOOK: DocOp[] = [{ op: 'style', patch: { spec: 'Soft chalk on dark paper' } }];
const COAT: DocOp[] = [{ op: 'character', id: 'c_maya', patch: { look: { summary: 'Young courier in a long green coat' } } }];
const BOOKS: [string, () => ComicDoc][] = [
  ['a new look for the whole book', () => change(finished(), LOOK)],
  ['new clothes, so the character is drawn again first', () => change(finished(), COAT)]
];

const TIMINGS = { ...JOB_TIMINGS };
beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  for (const m of ['info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.restoreAllMocks();
});

describe('the changed pages have one price', () => {
  describe.each(BOOKS)('%s', (_, make) => {
    it.each([['the allowance', false], ['their own key', true]] as const)('on %s: the button, the chat’s chip and the server’s quote are one number', (_mode, byok) => {
      const doc = make();
      const offer = changedPagesOffer(doc, { byok, prices: PRICES })!;
      expect(offer.usd).toBeGreaterThan(0);
      expect(offer.pageIds).toEqual(doc.pages.filter((p) => isPageStale(doc, p)).map((p) => p.id));
      const quote = estimateSpendAction(doc, offer.action, byok, PRICES);
      expect(offer.usd).toBe(quote.usd);
      expect(offer.usd).toBe(quoteRenderPages(doc, { byok, tier: doc.settings.quality, holdBack: {}, prices: PRICES }).usd);
      // The chat's chip: the same action, so whichever is tapped, the same thing is bought.
      const chip = nextStepsFor(doc, { byok, prices: PRICES }).find((s) => s.action?.type === 'render_pages')!;
      expect(chip.usd).toBe(offer.usd);
      expect(chip.action).toEqual(offer.action);
      // Page by page the same work was named dearer or the same, never cheaper than what the one button asks.
      expect(boardTray(doc, { byok, prices: PRICES }).usd).toBeGreaterThanOrEqual(offer.usd);
    });

    it('the Approve that follows names that number, and approving draws those pages and no cover', async () => {
      const doc = make();
      doc.settings.confirm = 'always';
      const session = newSession(doc);
      const ctx = testContext(session);
      const offer = changedPagesOffer(session.doc, { byok: false, prices: PRICES })!;
      const before = session.doc.cover.render.asset?.path;
      await startAction(ctx, offer.action, { confirmed: false, origin: 'user' });
      const gate = session.doc.gate!;
      expect(gate.status).toBe('open');
      expect(gate.estimateUsd).toBe(offer.usd);
      expect(gate.imageCount).toBe(offer.pageIds.length + offer.sheets);
      expect(ctx.imagesFake.calls).toHaveLength(0);
      await runAction(ctx, { type: 'approve_gate', gateId: gate.id }, { confirmed: false, origin: 'user' });
      await ctx.settled();
      expect(ctx.imagesFake.calls).toHaveLength(offer.pageIds.length + offer.sheets);
      expect(session.doc.pages.map((p) => [p.id, p.render.status, p.render.specHash === pageSpecHash(session.doc, p)])).toEqual(doc.pages.map((p) => [p.id, 'ready', true]));
      expect(session.doc.cover.render.asset?.path).toBe(before);
      expect(changedPagesOffer(session.doc, { byok: false, prices: PRICES })).toBeNull();
    });
  });

  it('an earlier cover the person went back to on purpose is never part of it', () => {
    const doc = change(finished(), LOOK);
    doc.cover.render = { ...doc.cover.render, kept: true } as ComicDoc['cover']['render'];
    const offer = changedPagesOffer(doc, { byok: false, prices: PRICES })!;
    expect(offer.action).toEqual({ type: 'render_pages', quotedUsd: offer.usd });
    expect(estimateSpendAction(doc, offer.action, false, PRICES).lines.some((l) => l.label === 'cover')).toBe(false);
  });
});
