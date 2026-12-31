// @vitest-environment node
// One true price (docs/features/pricing.md): the quote a button computes in the studio — shared/comic/plan.ts with the
// person's PriceBook from their price sheet — is the quote the server's gate, chips and run compute with the book it
// builds for the same person (jobs.ts estimateSpendAction / priceImageJobs → shared/comic/models.ts estimateJobs).
// Prices are chosen so the observed medians and the live list sit well above the registry, so a surface that still
// read the registry could not pass. Synthetic docs and prices only.
import { describe, expect, it } from 'vitest';
import { estimateJobs, getImageModel, resolveImageJob } from '../../../shared/comic/models.js';
import { estimateDocJobs, quoteRenderPages, unitPrice } from '../../../shared/comic/plan.js';
import { priceBookFromSources, priceSheetOf, sanitizePriceSheet, type PriceBookSources } from '../../../shared/comic/priceBook.js';
import { emptyRender, pageSpecHash, sheetSpecHash, type ComicDoc } from '../../../shared/comic/doc.js';
import { estimateSpendAction, nextStepsFor, priceImageJobs, withPictureMarks } from './jobs.js';
import { overlayFix, textlessCoverQuote } from './i18n/index.js';
import { plannedDoc } from './orchestrator.fakes.js';
import { applyOps } from '../../../shared/comic/ops.js';

const doc = plannedDoc();
const tier = doc.settings.quality;
const page = resolveImageJob('page', tier);
const sheet = resolveImageJob('sheet', tier);
const cover = resolveImageJob('cover', tier);
const median = (kind: string, spec: { id: string }, res: string, usd: number) => ({ modelId: spec.id, kind, res: res as '1K', n: 6, medianUsd: usd, minUsd: usd, maxUsd: usd, scope: 'you' as const });
const sources: PriceBookSources = {
  rows: [{ id: page.spec.id, price: { [page.resolution]: { usd: (page.spec.priceUsd[page.resolution] ?? 0.04) * 1.5, basis: 'openrouter_endpoint' } }, perRefUsd: null }],
  observed: [median('page', page.spec, page.resolution, 0.31), median('sheet', sheet.spec, sheet.resolution, 0.27), median('cover', cover.spec, cover.resolution, 0.33)],
  qc: { medianUsd: 0.0071, n: 8 },
  text: { planPerPageUsd: 0.02, styleDirectionsUsd: 0.03, translateFactor: 1.2 }
};
/** The studio's book: built from the sheet the server serves (through the wire's own sanitizer). */
const clientBook = priceBookFromSources(sanitizePriceSheet(JSON.parse(JSON.stringify(priceSheetOf(sources, 1))))!.sources);
/** The server's book for the same person. */
const serverBook = priceBookFromSources(sources);

describe('the studio and the server name one price', () => {
  for (const byok of [true, false]) {
    it(`draw everything, one page, a redraw, sheets and the cover (${byok ? 'own key' : 'platform'})`, () => {
      const opts = { byok, tier, modelOverride: doc.settings.imageModelOverride };
      // Draw everything (the board's Render all, the plan card's Approve & draw, the chip's quote).
      const all = quoteRenderPages(doc, { ...opts, prices: clientBook }).usd;
      expect(all).toBe(estimateSpendAction(doc, { type: 'render_pages' }, byok, serverBook).usd);
      expect(all).not.toBe(quoteRenderPages(doc, opts).usd);
      // One page (a page card's Draw), and a forced redraw (Redraw, the timeline, the progress card's Retry).
      expect(quoteRenderPages(doc, { ...opts, pageIds: ['pg_2'], prices: clientBook }).usd).toBe(estimateSpendAction(doc, { type: 'render_pages', pageIds: ['pg_2'] }, byok, serverBook).usd);
      expect(quoteRenderPages(doc, { ...opts, pageIds: ['pg_2'], force: true, prices: clientBook }).usd).toBe(
        estimateSpendAction(doc, { type: 'render_pages', pageIds: ['pg_2'], force: true }, byok, serverBook).usd
      );
      // Sheets and the cover (Cast tab, the cover card).
      // (The two lead/support characters; a place is drawn when it is asked for by name.)
      expect(estimateDocJobs(doc, [{ kind: 'sheet', count: 2, label: 'character sheets' }], { byok, prices: clientBook }).usd).toBe(
        estimateSpendAction(doc, { type: 'render_sheets' }, byok, serverBook).usd
      );
      expect(unitPrice(doc, 'cover', { byok, prices: clientBook }).usd).toBe(estimateSpendAction(doc, { type: 'render_cover' }, byok, serverBook).usd);
      // The chips the server posts carry the same figure the board shows.
      const chip = nextStepsFor(doc, { byok, prices: serverBook }).find((s) => s.action?.type === 'render_pages');
      expect(chip?.usd).toBe(all);
    });
  }

  /** Page 2's words do not fit its panels: Render all holds it back (the plan check, PD-1). */
  const withOverfull = (): ComicDoc => {
    const d = plannedDoc();
    const words = 'listen the carrier behind those flower stalls has no plates and nobody has unloaded anything since morning'.split(' ');
    const said = (n: number) => Array.from({ length: n }, (_, i) => words[i % words.length]).join(' ');
    d.pages[1] = {
      ...d.pages[1],
      layout: 'Row 1: three small panels.',
      panels: d.pages[1].panels.map((p, i) => ({ ...p, size: 'small' as const, lines: [{ id: `ln_over_${i}`, kind: 'speech' as const, speakerId: 'c_maya', text: said(60) }] }))
    };
    return d;
  };

  for (const byok of [true, false]) {
    it(`Render all with a page held back: the board, the plan card, the chip and the gate name one price (${byok ? 'own key' : 'platform'})`, () => {
      const d = withOverfull();
      const opts = { byok, tier, modelOverride: d.settings.imageModelOverride };
      // The board's Render all and the plan card's Approve & draw (both quote a Render all with holdBack: {}).
      const client = quoteRenderPages(d, { ...opts, holdBack: {}, prices: clientBook });
      expect(client.heldBackIds).toEqual(['pg_2']);
      expect(client.pageIds).toEqual(['pg_1', 'pg_3']);
      expect(client.usd).toBe(estimateSpendAction(d, { type: 'render_pages' }, byok, serverBook).usd);
      // Leaving the hold-back out would have priced a page the run never draws.
      expect(quoteRenderPages(d, { ...opts, prices: clientBook }).usd).toBeGreaterThan(client.usd);
      const chip = nextStepsFor(d, { byok, prices: serverBook }).find((s) => s.action?.type === 'render_pages');
      expect(chip?.usd).toBe(client.usd);
    });
  }

  for (const byok of [true, false]) {
    it(`after new clothes the chip, the page menu, the board and the server name one price, the character's picture in it (${byok ? 'own key' : 'platform'})`, () => {
      const d = plannedDoc();
      d.planStatus = 'approved';
      d.cast.forEach((c) => (c.sheet = { ...emptyRender(), status: 'ready', asset: { path: `${c.id}.webp`, source: 'generated', at: 1 }, specHash: sheetSpecHash(d, c) }));
      d.pages.forEach((p) => (p.render = { ...emptyRender(), status: 'ready', asset: { path: `${p.id}.webp`, source: 'generated', at: 1 }, specHash: pageSpecHash(d, p) }));
      const force = { type: 'render_pages' as const, pageIds: ['pg_1'], force: true };
      // The page menu's quote (board/boardModel.ts pageDrawUsd is held to it in components/comicstudio/usage/onePrice.test.tsx).
      const menu = (x: ComicDoc) => quoteRenderPages(x, { byok, tier, modelOverride: x.settings.imageModelOverride, pageIds: ['pg_1'], force: true, prices: clientBook }).usd;
      const before = estimateSpendAction(d, force, byok, serverBook).usd;
      expect(menu(d)).toBe(before);
      const after = applyOps(d, withPictureMarks(d, [{ op: 'character', id: 'c_maya', patch: { look: { summary: 'Young courier in a long green coat' } } }]));
      // One page from the page menu, and every changed page from the chip and the board.
      const one = estimateSpendAction(after, force, byok, serverBook);
      expect(one.lines.map((l) => [l.label, l.count])).toEqual([['pages', 1], ['character sheets', 1]]);
      expect(one.usd).toBeGreaterThan(before);
      expect(menu(after)).toBe(one.usd);
      const all = estimateSpendAction(after, { type: 'render_pages' }, byok, serverBook).usd;
      expect(quoteRenderPages(after, { byok, tier, modelOverride: after.settings.imageModelOverride, holdBack: {}, prices: clientBook }).usd).toBe(all);
      expect(nextStepsFor(after, { byok, prices: serverBook }).find((s) => s.label === 'Redraw the changed pages')).toMatchObject({ usd: all, action: { type: 'render_pages', quotedUsd: all } });
    });
  }

  it('translation\'s redraws (overlay lettering, the textless cover): the Languages tab and the server\'s chips agree', () => {
    const d = plannedDoc();
    d.format.lettering = 'in_art';
    const drawn = { status: 'ready' as const, history: [], asset: { path: 'u/x/p.webp', source: 'generated' as const, at: 1 } };
    d.pages = d.pages.map((p) => ({ ...p, render: { ...p.render, ...drawn } }));
    d.cover = { ...d.cover, render: { ...d.cover.render, ...drawn } };
    for (const byok of [true, false]) {
      // LanguagesTab priceOf: estimateDocJobs with the person's book.
      const tab = estimateDocJobs(d, [{ kind: 'page', count: 3 }], { byok, prices: clientBook }).usd;
      expect(overlayFix(d, byok, serverBook)).toEqual({ pages: ['pg_1', 'pg_2', 'pg_3'], usd: tab });
      expect(tab).not.toBe(estimateDocJobs(d, [{ kind: 'page', count: 3 }], { byok }).usd);
      expect(textlessCoverQuote(d, byok, serverBook)).toBe(estimateDocJobs(d, [{ kind: 'cover', count: 1 }], { byok, prices: clientBook }).usd);
    }
  });

  it('the server prices image jobs through the very function the buttons call', () => {
    const jobs = [{ kind: 'page' as const, count: 3, label: 'pages' }, { kind: 'cover' as const, count: 1, label: 'cover' }];
    expect(priceImageJobs(doc, jobs, false, serverBook)).toEqual(estimateJobs(jobs, tier, { override: doc.settings.imageModelOverride, byok: false, prices: clientBook }));
    expect(getImageModel(page.spec.id)).toBeTruthy();
  });
});
