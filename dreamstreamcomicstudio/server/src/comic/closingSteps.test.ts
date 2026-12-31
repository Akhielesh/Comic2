// @vitest-environment node
// The chips under a reply that brought none of its own (docs/features/comic-studio-v4.md § One calm reply): whole steps
// with the price the server's own quote names, never bare words that turn out to spend. Synthetic comic only.
import { describe, expect, it } from 'vitest';
import { SPEND_ACTION_TYPES, coverSpecHash, emptyRender, pageSpecHash, sheetSpecHash, type Card, type ComicDoc } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp, type SpendAction } from '../../../shared/comic/ops.js';
import { closingSteps } from './closingSteps.js';
import { estimateSpendAction, withPictureMarks } from './jobs.js';
import { registryPriceBook } from './models/index.js';
import { plannedDoc } from './orchestrator.fakes.js';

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
const COAT: DocOp[] = [{ op: 'character', id: 'c_maya', patch: { look: { summary: 'Young courier in a long green coat' } } }];
const under = (doc: ComicDoc, cards: Card[] = [], shown: ComicDoc = doc) =>
  closingSteps({ after: doc, shown, cards, voice: 'balanced', byok: false, prices: PRICES });

describe('the chips that close a reply', () => {
  it('after new clothes: Redraw the changed pages, with the character’s new picture in its price', () => {
    const doc = change(finished(), COAT);
    const [first] = under(doc);
    const quote = estimateSpendAction(doc, { type: 'render_pages' }, false, PRICES);
    expect(first).toMatchObject({ label: 'Redraw the changed pages', usd: quote.usd, action: { type: 'render_pages', quotedUsd: quote.usd } });
    expect(quote.lines.find((l) => l.label === 'character sheets')?.count).toBe(1);
  });

  it('the pages are right and the cover still shows the old coat: Draw the cover again, with its price', () => {
    const doc = change(finished(), COAT);
    doc.cast.forEach((c) => (c.sheet = drawn(`${c.id}-new.webp`, sheetSpecHash(doc, c))));
    doc.pages.forEach((p) => (p.render = drawn(`${p.id}-new.webp`, pageSpecHash(doc, p))));
    const [first] = under(doc);
    expect(first).toMatchObject({ label: 'Draw the cover again', usd: estimateSpendAction(doc, { type: 'render_cover' }, false, PRICES).usd, action: { type: 'render_cover' } });
  });

  it('a finished book: Read it and Share it, both free to tap', () => {
    expect(under(finished()).map((s) => [s.label, s.client?.type])).toEqual([['Read it', 'open_reader'], ['Share it', 'open_share']]);
  });

  it('every chip that spends says its price and carries it as the quote; never more than two', () => {
    const books = [plannedDoc(), change(finished(), COAT), finished()];
    for (const doc of books) {
      const steps = under(doc);
      expect(steps.length).toBeLessThanOrEqual(2);
      for (const s of steps) {
        if (!s.action || !SPEND_ACTION_TYPES.has(s.action.type)) continue;
        expect(s.usd, s.label).toBeGreaterThan(0);
        expect(estimateSpendAction(doc, s.action as SpendAction, false, PRICES).usd, s.label).toBe(s.usd);
      }
    }
  });

  it('under a complaint about a page: never a step that pays for another page', () => {
    const doc = finished();
    const [one, two] = doc.pages;
    two.render.qc = { score: 0.3, issues: ['The map is missing.'], checkedAt: 2 };
    const about = (...ids: string[]) => closingSteps({ after: doc, shown: doc, cards: [], voice: 'balanced', byok: false, prices: PRICES, about: ids }).map((s) => s.label);
    expect(under(doc).map((s) => s.label)).toContain('Redraw page 2');
    expect(about(one.id)).not.toContain('Redraw page 2');
    expect(about(two.id)).toContain('Redraw page 2');
    // Nor through "the changed pages", which names none, nor for the cover.
    const changed = finished();
    changed.pages[1].panels[0] = { ...changed.pages[1].panels[0], action: 'They run for the roof' };
    const of = (doc2: ComicDoc, ...ids: string[]) => closingSteps({ after: doc2, shown: doc2, cards: [], voice: 'balanced', byok: false, prices: PRICES, about: ids }).map((s) => s.label);
    expect(of(changed, one.id)).not.toContain('Redraw the changed pages');
    expect(of(changed, two.id)).toContain('Redraw the changed pages');
    const titled = finished();
    titled.cover.title = 'Another title';
    expect(of(titled, one.id)).not.toContain('Draw the cover again');
    expect(of(titled, 'cover')).toContain('Draw the cover again');
  });

  it('a drawing the safety check holds back: the way to it, never Share it', () => {
    const page = finished();
    page.pages[1].render.asset!.safety = { assessed: 'X', at: 1 };
    for (const voice of ['balanced', 'young', 'simple'] as const) {
      const steps = closingSteps({ after: page, shown: page, cards: [], voice, byok: false, prices: PRICES });
      expect(steps.map((s) => s.label)).toEqual(['Read it', 'Open page 2']);
      expect(steps[1].client).toEqual({ type: 'open_page', pageId: page.pages[1].id });
    }
    const cover = finished();
    cover.cover.render.asset!.safety = { assessed: 'X', at: 1 };
    expect(under(cover).map((s) => s.label)).toEqual(['Read it', 'Open the cover']);
  });

  it('nothing while the reply asks something', () => {
    const question: Card = { type: 'options', id: 'c1', question: 'Which coat?', choices: [{ id: 'a', label: 'Green' }, { id: 'b', label: 'Blue' }] };
    expect(under(change(finished(), COAT), [question])).toEqual([]);
  });
});
