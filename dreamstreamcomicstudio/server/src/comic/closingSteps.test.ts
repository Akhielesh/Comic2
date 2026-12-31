// @vitest-environment node
// The chips under a reply that brought none of its own (docs/features/comic-studio-v4.md § One calm reply): whole steps
// with the price the server's own quote names, never bare words that turn out to spend. Synthetic comic only.
import { describe, expect, it } from 'vitest';
import { SPEND_ACTION_TYPES, coverSpecHash, emptyRender, pageSpecHash, sheetSpecHash, type Card, type ComicDoc, type Page, type QcReport } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp, type SpendAction } from '../../../shared/comic/ops.js';
import { offerOpen } from '../../../shared/comic/workPlan.js';
import { closingSteps, drawsNamed } from './closingSteps.js';
import type { ReviewCard } from '../../../shared/comic/review/card.js';
import type { Voice } from '../../../shared/comic/voice.js';
import { costFormatter, DOLLAR_VIEW } from './costText.js';
import { drawTargets, estimateSpendAction, renderAllGate, withPictureMarks } from './jobs.js';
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

  it('a paid step a reply brought stays under a complaint only when every picture it draws was named', () => {
    const doc = finished();
    const [one, two, three] = doc.pages.map((p) => p.id);
    expect(drawsNamed(doc, { type: 'render_pages', pageIds: [one], force: true }, [one])).toBe(true);
    expect(drawsNamed(doc, { type: 'render_pages', pageIds: [one, two], force: true }, [one, two, three])).toBe(true);
    expect(drawsNamed(doc, { type: 'render_pages', pageIds: [one, two], force: true }, [one])).toBe(false);
    // The cover beside the page is a picture of its own.
    expect(drawsNamed(doc, { type: 'render_pages', pageIds: [one], force: true, includeCover: true }, [one])).toBe(false);
    expect(drawsNamed(doc, { type: 'render_pages', pageIds: [one], force: true, includeCover: true }, [one, 'cover'])).toBe(true);
    // "The changed pages" names none: it is every page the new coat is on.
    const changed = change(finished(), COAT);
    const stale = drawTargets(changed, { type: 'render_pages' }).map((p) => p.id);
    expect(stale.length).toBeGreaterThan(1);
    expect(drawsNamed(changed, { type: 'render_pages' }, stale)).toBe(true);
    expect(drawsNamed(changed, { type: 'render_pages' }, stale.slice(0, 1))).toBe(false);
    expect(drawsNamed(doc, { type: 'render_pages' }, [one])).toBe(false);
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
    expect(of(changed, two.id)).toEqual(['Redraw page 2', 'Read it']);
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

  it('the cover comes after the changed pages: never a price for it beside theirs', () => {
    const doc = change(finished(), COAT);
    doc.cover.render = emptyRender();
    expect(under(doc).map((s) => s.label)).toEqual(['Redraw the changed pages', 'Read it']);
    const right = finished();
    right.cover.render = emptyRender();
    expect(under(right).map((s) => s.label)).toEqual(['Make the cover', 'Read it']);
  });

  it('a page that changed is in the one price already, however low its check', () => {
    const doc = change(finished(), COAT);
    doc.pages[1].render.qc = { score: 0.3, issues: ['The map is missing.'], checkedAt: 2 };
    expect(under(doc).filter((s) => s.action).map((s) => s.label)).toEqual(['Redraw the changed pages']);
  });

  it('a chip is named for what it draws: never "the rest" when it draws pages again', () => {
    const doc = change(finished(), COAT);
    doc.pages[2].render = emptyRender();
    // Two changed and one without a picture: all of them.
    expect(under(doc)[0]).toMatchObject({ label: 'Draw all pages', action: { type: 'render_pages' } });
    const some = change(finished(), [{ op: 'page_panels', id: 'pg_1', panels: finished().pages[0].panels.map((p, i) => (i ? p : { ...p, action: 'They run' })) } as DocOp]);
    some.pages[2].render = emptyRender();
    expect(under(some)[0].label).toBe('Draw 2 pages');
    const missing = finished();
    missing.pages[2].render = emptyRender();
    expect(under(missing)[0].label).toBe('Draw the rest');
  });

  it('a redraw that failed keeps its picture: drawn again by its number, and the book can be read', () => {
    const doc = finished();
    doc.pages[1].render = { ...doc.pages[1].render, status: 'failed' };
    expect(under(doc).map((s) => s.label)).toEqual(['Redraw page 2', 'Read it']);
    doc.pages[0].render = { ...doc.pages[0].render, status: 'failed' };
    expect(under(doc).map((s) => s.label)).toEqual(['Redraw 2 pages', 'Read it']);
  });

  it('an approval that is open already asks for it: no chip sells the same again', () => {
    const doc = change(finished(), COAT);
    doc.gate = { id: 'g', action: { type: 'render_pages' }, title: '', summary: '', estimateUsd: 0.2, imageCount: 3, model: 'x', createdAt: 1, status: 'open', reason: 'policy' } as ComicDoc['gate'];
    expect(under(doc).map((s) => s.label)).toEqual(['Read it', 'Share it']);
    const cover = finished();
    cover.cover.render = emptyRender();
    cover.gate = { ...doc.gate!, action: { type: 'render_cover' } };
    expect(under(cover).map((s) => s.label)).toEqual(['Read it', 'Share it']);
  });

  it('beside "Your book", which draws the book itself: only what the card has no button for', () => {
    const doc = change(finished(), COAT);
    const book: Card = { type: 'breakdown', id: 'b1', view: 'status' };
    expect(under(doc, [book]).map((s) => s.label)).toEqual(['Read it', 'Share it']);
    // A card about some of its pages sells those: the comic's own step stays.
    expect(under(doc, [{ ...book, pageIds: ['pg_1'] }]).map((s) => s.label)).toContain('Redraw the changed pages');
  });

  it('nothing while the reply asks something', () => {
    const question: Card = { type: 'options', id: 'c1', question: 'Which coat?', choices: [{ id: 'a', label: 'Green' }, { id: 'b', label: 'Blue' }] };
    expect(under(change(finished(), COAT), [question])).toEqual([]);
  });
});

// ── Under a fault ────────────────────────────────────────────────────────────

const checked = (score: number, ...findings: { note: string; severity?: 'minor' | 'major'; dismissed?: boolean }[]): QcReport =>
  ({ score, issues: [], checkedAt: 2, findings: findings.map((f, i) => ({ id: `f${i}`, panel: 1, kind: 'identity', severity: 'minor', ...f })) }) as unknown as QcReport;
const MINOR = { note: 'The sky is a little flat' };
const MAJOR = { note: 'The parcel is in the wrong hand', severity: 'major' as const };
const pageOf = (doc: ComicDoc, n: number): Page => doc.pages.find((p) => p.n === n)!;
const rewrite = (doc: ComicDoc, n: number): void => {
  pageOf(doc, n).panels[0] = { ...pageOf(doc, n).panels[0], action: 'They run for the roof' };
};
const review = (about?: string[]): ReviewCard => ({ type: 'review', id: 'card_r', lines: [], ...(about ? { about } : {}) });
const about = (doc: ComicDoc, refs?: string[], opts: { byok?: boolean; voice?: Voice } = {}) =>
  closingSteps({ after: doc, shown: doc, cards: [review(refs)], voice: opts.voice ?? 'balanced', byok: !!opts.byok, prices: PRICES, ...(refs ? { about: refs } : {}) });
const names = (steps: { label: string }[]) => steps.map((s) => s.label);
const redraw = (id: string): SpendAction => ({ type: 'render_pages', pageIds: [id], force: true });

describe('the step that mends what a reply is about', () => {
  it('a page the checks have no note on: Redraw it comes first, at the price the tap bills, on the allowance and with an own key', () => {
    const doc = finished();
    expect(pageOf(doc, 2).render.qc).toBeUndefined();
    for (const byok of [false, true]) {
      const steps = about(doc, ['pg_2'], { byok });
      const usd = estimateSpendAction(doc, redraw('pg_2'), byok, PRICES).usd;
      expect(names(steps)).toEqual(['Redraw page 2', 'Read it']);
      expect(steps[0]).toEqual({ label: 'Redraw page 2', action: { ...redraw('pg_2'), quotedUsd: usd }, usd });
      expect(usd).toBeGreaterThan(0);
      expect(steps[1]).toEqual({ label: 'Read it', client: { type: 'open_reader' } });
      // The one figure, in both kinds of words.
      expect(costFormatter({ governed: true, pctPerUsd: 20 }).approx(usd)).toMatch(/^≈[\d.]+% of your usage$/);
      expect(costFormatter(DOLLAR_VIEW).approx(usd)).toMatch(/^≈ \$\d+\.\d\d$/);
    }
  });

  it('with new clothes the price of the redraw has the character’s new picture in it', () => {
    const doc = change(finished(), COAT);
    const [first] = about(doc, ['pg_1']);
    const quote = estimateSpendAction(doc, redraw('pg_1'), false, PRICES);
    expect(first).toMatchObject({ label: 'Redraw page 1', usd: quote.usd });
    expect(quote.lines.find((l) => l.label === 'character sheets')?.count).toBe(1);
  });

  it('two weak pages: the one that is named, never the other', () => {
    const doc = finished();
    pageOf(doc, 1).render.qc = checked(0.2, MAJOR);
    pageOf(doc, 2).render.qc = checked(0.3, MAJOR);
    expect(names(about(doc, ['pg_2']))).toEqual(['Redraw page 2', 'Read it']);
    expect(names(about(doc, ['pg_3']))).toEqual(['Redraw page 3', 'Read it']);
  });

  it('several pages named: the weakest of them, one price, and a kept version is no detour', () => {
    const doc = finished();
    pageOf(doc, 1).render.qc = checked(0.9, MINOR);
    pageOf(doc, 3).render.qc = checked(0.6, MAJOR);
    pageOf(doc, 3).render.history = [{ path: 'old.webp', source: 'generated', at: 0 }];
    expect(names(about(doc, ['pg_1', 'pg_2', 'pg_3']))).toEqual(['Redraw page 3', 'Read it']);
    expect(names(about(doc, ['pg_1', 'pg_2']))).toEqual(['Redraw page 1', 'Read it']);
    rewrite(doc, 2);
    expect(names(about(doc, ['pg_1', 'pg_2']))).toEqual(['Redraw page 2', 'Read it']);
    // Nothing noted on any of them: the lower check, then the first.
    const quiet = finished();
    pageOf(quiet, 2).render.qc = checked(0.6);
    expect(names(about(quiet, ['pg_1', 'pg_2', 'pg_3']))[0]).toBe('Redraw page 2');
    expect(names(about(finished(), ['pg_3', 'pg_2']))[0]).toBe('Redraw page 2');
  });

  it('a page whose note was set aside: the person names it now, so it is offered; for the whole comic it is left alone', () => {
    const doc = finished();
    pageOf(doc, 2).render.qc = checked(0.2, { ...MAJOR, dismissed: true });
    expect(names(about(doc, ['pg_2']))).toEqual(['Redraw page 2', 'Read it']);
    expect(names(about(doc))).toEqual(['Read it']);
  });

  it('the cover: another one with its price; the old title still on it: that one again; pages first when they changed', () => {
    const doc = finished();
    const [first, second] = about(doc, ['cover']);
    const usd = estimateSpendAction(doc, { type: 'render_cover' }, false, PRICES).usd;
    expect(first).toEqual({ label: 'Make another cover', action: { type: 'render_cover', quotedUsd: usd }, usd });
    expect(second.label).toBe('Read it');
    const titled = finished();
    titled.cover.title = 'Another title';
    expect(names(about(titled, ['cover']))).toEqual(['Draw the cover again', 'Read it']);
    expect(names(about(titled, ['pg_1']))).toEqual(['Redraw page 1', 'Read it']);
    expect(names(about(change(finished(), COAT), ['cover']))).toEqual(['Redraw the changed pages', 'Read it']);
    // A cover the person went back to on purpose, and now says is wrong.
    titled.cover.render.kept = true;
    expect(names(about(titled, ['cover']))).toEqual(['Make another cover', 'Read it']);
    // A page beside it comes first.
    expect(names(about(finished(), ['cover', 'pg_2']))).toEqual(['Redraw page 2', 'Read it']);
  });

  it('a changed page an older version marked, and changed pages under a plan not approved yet: the same job by the same name', () => {
    const marked = finished();
    marked.pages.forEach((p) => (p.render.status = 'stale'));
    const draft = change(finished(), COAT);
    draft.planStatus = 'draft';
    for (const doc of [marked, draft]) {
      expect(under(doc)[0]).toMatchObject({ label: 'Redraw the changed pages', action: { type: 'render_pages' }, usd: estimateSpendAction(doc, { type: 'render_pages' }, false, PRICES).usd });
    }
  });

  it('no price for a cover the comic does not draw', () => {
    const none = finished();
    none.book = { ...none.book, cover: 'none' };
    expect(names(about(none, ['cover']))).toEqual(['Read it']);
    const own = finished();
    own.handmade = {} as ComicDoc['handmade'];
    expect(names(about(own, ['cover']))).toEqual(['Read it']);
    const held = finished();
    held.cover.render.asset!.safety = { assessed: 'X', at: 1 };
    expect(names(about(held, ['cover']))).toEqual(['Read it']);
  });

  it('the whole comic: the changed pages, else the most serious page, then an old cover; never Share it', () => {
    const doc = finished();
    pageOf(doc, 2).render.qc = checked(0.6, MAJOR);
    pageOf(doc, 3).render.qc = checked(0.9, MINOR);
    doc.cover.title = 'Another title';
    expect(names(about(doc))).toEqual(['Redraw page 2', 'Read it']);
    pageOf(doc, 2).render.qc = checked(0.9);
    pageOf(doc, 3).render.qc = checked(0.9);
    expect(names(about(doc))).toEqual(['Draw the cover again', 'Read it']);
    const changed = change(finished(), COAT);
    expect(names(about(changed))).toEqual(['Redraw the changed pages', 'Read it']);
    expect(about(changed)[0].usd).toBe(estimateSpendAction(changed, { type: 'render_pages' }, false, PRICES).usd);
    expect(names(about(finished()))).toEqual(['Read it']);
  });

  it.each(['young', 'simple', 'balanced', 'detailed'] as Voice[])('in the %s voice too: the fix, then reading', (voice) => {
    expect(names(about(finished(), ['pg_2'], { voice }))).toEqual(['Redraw page 2', 'Read it']);
    for (const refs of [undefined, ['pg_1'], ['cover']]) expect(names(about(finished(), refs, { voice }))).not.toContain('Share it');
  });

  it('a page that is being drawn has no price, and while the book gets its first pictures nothing has', () => {
    const doc = finished();
    pageOf(doc, 2).render = { ...pageOf(doc, 2).render, status: 'rendering' };
    expect(about(doc, ['pg_2'])).toEqual([]);
    // Another page's new take is under way: this one can still be asked for.
    expect(names(about(doc, ['pg_1']))).toEqual(['Redraw page 1']);
    expect(about(doc)).toEqual([]);
    pageOf(doc, 3).render = { ...emptyRender(), status: 'queued' };
    expect(about(doc, ['pg_1'])).toEqual([]);
  });

  it('a page that cannot be offered now, and an old cover nobody named: no price for the cover in its place', () => {
    const doc = finished();
    doc.cover.title = 'Another title';
    const busy = structuredClone(doc);
    pageOf(busy, 2).render = { ...pageOf(busy, 2).render, status: 'rendering' };
    expect(about(busy, ['pg_2'])).toEqual([]);
    const held = structuredClone(doc);
    pageOf(held, 2).render.asset!.safety = { assessed: 'X', at: 1 };
    expect(names(about(held, ['pg_2']))).toEqual(['Read it']);
    // Named beside that page, or under the whole comic, the cover is still the way on.
    expect(names(about(busy, ['pg_2', 'cover']))).toEqual(['Draw the cover again']);
    expect(names(about(held))).toEqual(['Draw the cover again', 'Read it']);
  });

  it('a changed page whose words do not fit: the free way first, then the page as it is with its price', () => {
    const doc = finished();
    const words = Array.from({ length: 52 }, (_, i) => ['Listen', 'carefully', 'because', 'the', 'spice', 'map', 'leads', 'past', 'the', 'old', 'gate'][i % 11]).join(' ');
    pageOf(doc, 2).panels[2].lines = [{ id: 'ln_long', kind: 'speech', speakerId: 'c_maya', text: `${words}.` }];
    rewrite(doc, 2);
    expect(renderAllGate(doc, { type: 'render_pages' })?.heldBack.map((h) => h.n)).toEqual([2]);
    const steps = about(doc, ['pg_2']);
    expect(names(steps)).toEqual(['Make the words fit on page 2', 'Redraw page 2']);
    expect(steps[0]).toMatchObject({ usd: 0, action: { type: 'patch' } });
    expect(steps[1].usd).toBe(estimateSpendAction(doc, redraw('pg_2'), false, PRICES).usd);
  });

  it('an approval that already asks for that page: never a second price for it; one for another page stays beside', () => {
    const doc = finished();
    const gate = (action: SpendAction) => ({ id: 'g1', status: 'open', reason: 'policy', title: 'Redraw?', items: [], createdAt: 1, action }) as unknown as ComicDoc['gate'];
    doc.gate = gate(redraw('pg_2'));
    expect(names(about(doc, ['pg_2']))).toEqual(['Read it']);
    expect(names(about(doc, ['pg_1']))).toEqual(['Redraw page 1', 'Read it']);
    doc.gate = gate({ type: 'edit_page', pageId: 'pg_1', instruction: 'a red scarf' });
    expect(names(about(doc, ['pg_1']))).toEqual(['Read it']);
    doc.gate = gate({ type: 'render_cover' });
    expect(names(about(doc, ['cover']))).toEqual(['Read it']);
    doc.gate = { ...doc.gate!, status: 'declined' };
    expect(names(about(doc, ['cover']))).toEqual(['Make another cover', 'Read it']);
  });

  it('a book that waits for its Approve, or is being drawn: the way to its card, and nothing else with a price', () => {
    const doc = finished();
    pageOf(doc, 3).render = emptyRender();
    const plan = (status: string) => ({ id: 'wp1', kind: 'book', status, createdAt: 1, steps: [{ id: 's1', kind: 'pages', status: 'todo', count: 1, usd: 0.1 }] }) as unknown as ComicDoc['workPlan'];
    for (const refs of [undefined, ['pg_1'], ['cover']]) {
      doc.workPlan = plan('proposed');
      expect(offerOpen(doc)).toBe(true);
      expect(names(about(doc, refs))).toEqual(['See your book']);
      doc.workPlan = plan('running');
      expect(about(doc, refs)).toEqual([]);
      doc.workPlan = plan('declined');
      expect(about(doc, refs ?? ['pg_1'])[0].usd).toBeGreaterThan(0);
    }
  });
});
