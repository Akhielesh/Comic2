import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { ComicDoc, Gate } from '../../../shared/comic/doc';
import { ACCENT_FILL } from '../../chat/studioDesign';
import { formatUsd } from '../../../shared/comic/models';
import { quoteRenderPages } from '../../../shared/comic/plan';
import { layoutFitFix } from '../../../shared/comic/layoutFit';
import { splitHeldBack } from '../../../shared/comic/pagePlanCheck';
import type { Page, WorkPlan } from '../../../shared/comic/doc';
import type { StudioController } from '../types';
import { PagesTab, DENSITY_KEY } from './PagesTab';
import { chooseCompositions, withChoices } from '../../../shared/comic/composition/choose';
import { layoutCaptionOf } from '../../../shared/comic/composition/change';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { byokFromDoc, estimateDraw, estimateOne, pagesForIds, pagesToDraw } from './boardModel';
import { SAMPLE_NOW, asset, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

const card = (n: number) => screen.getByRole('article', { name: `Page ${n}` });
/** An own-key studio: prices are real dollars. */
const dollarStudio = (doc = makeSampleDoc()) => makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true } });
const governedStudio = (doc = makeSampleDoc()) => makeStudio(doc, { caps: { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 70, exhausted: false, pctPerStandardPage: 1.5 } } });
/** An approval as the server stores it; the board's banner above the tab shows its title, price and Approve. */
const gateFor = (action: Gate['action'], status: Gate['status'] = 'open'): Gate => ({
  id: 'gate_1',
  action,
  title: 'Draw 3 pages',
  summary: '3 pages',
  estimateUsd: 0.2,
  imageCount: 3,
  model: 'Nano Banana 2.1',
  createdAt: SAMPLE_NOW,
  status,
  reason: 'policy'
});
const gatedDoc = (gate: Gate) => makeSampleDoc((d) => (d.gate = gate));
/** The Pages header: the plan line, the draw-all and its price, the cover option, the selection bar. */
const header = () => document.querySelector('[data-pages-header]') as HTMLElement;
const DRAW_ALL = /^(Approve and draw|Draw (all|\d+))/;
/** A row of a page card's menu (⋯): everything a page can do beyond the one thing it needs. */
const menuRow = (n: number, name: string | RegExp) => {
  fireEvent.click(within(card(n)).getByRole('button', { name: `Page ${n} actions` }));
  return within(screen.getByRole('menu', { name: `Page ${n} actions` })).getByRole('menuitem', { name });
};
type RenderPagesAction = Extract<Gate['action'], { type: 'render_pages' }>;
/** What an open page-render approval draws, by the run's own rule (the quote's targets). */
const gateDraws = (doc: ComicDoc, a: RenderPagesAction) =>
  quoteRenderPages(doc, { pageIds: a.pageIds, force: a.force, includeCover: a.includeCover, byok: true, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride });
/** Every price a card prints next to its own draw button (`price-<page id>`, `price-cover`), in grid order. */
const cardPrices = () => Array.from(document.querySelectorAll('[data-pages-grid] [id^="price-"]')).map((el) => el.id);
const WAITING = 'Waiting for your OK above';
/** A primary (accent-filled) button: while an approval is open its Approve is the screen's only one. */
const isPrimary = (el: Element) => el.className.split(/\s+/).includes(ACCENT_FILL);
const Q = expect.any(Number);
/** The price the last spend click bound (docs/features/cost-optimization.md § Every spend binds its quote). */
const boundQuote = (studio: { act: unknown }) => {
  const calls = vi.mocked(studio.act as (a: unknown) => unknown).mock.calls;
  return (calls[calls.length - 1][0] as { quotedUsd?: number }).quotedUsd;
};

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline');
    })
  );
  // Large cards, as if the person had chosen them: most of these tests are about what a full card says. What stands with no
  // choice made is its own test below ("card size").
  localStorage.setItem(DENSITY_KEY, '1');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PagesTab', () => {
  it('shows every page in its state', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const states = screen.getAllByTestId('page-card').map((el) => el.getAttribute('data-status'));
    expect(states).toEqual(['ready', 'planned', 'queued', 'rendering', 'stale', 'failed']);
  });

  it('a composed page says its layout and why on the card, in words anyone can read (kids read the kids words)', () => {
    const doc = makeSampleDoc((d) => {
      d.format = { ...d.format, layoutFamily: 'cinematic', layoutVariety: 'varied' };
      d.pages = withChoices(d.pages, chooseCompositions(d, { family: 'cinematic' }));
    });
    const laid = doc.pages.find((p) => p.composition)!;
    const words = layoutCaptionOf(doc, laid, false)!;
    expect(words).toBeTruthy();
    const { unmount } = render(<PagesTab studio={makeStudio(doc)} doc={doc} />);
    const line = card(laid.n).querySelector('[data-line="layout"]')!;
    expect(line.textContent).toBe(words);
    unmount();
    const young = makeStudio(doc, { caps: { ...DEFAULT_CAPS, youngCreator: true } });
    render(<PagesTab studio={young} doc={doc} />);
    expect(card(laid.n).querySelector('[data-line="layout"]')!.textContent).toBe(layoutCaptionOf(doc, laid, true));
  });

  it('a book with no page family shows no layout line', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(document.querySelector('[data-line="layout"]')).toBeNull();
  });

  it('a planned page looks like the page it will be: its panels, what happens and who says what; the script is in its menu', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const planned = card(2);
    const sketch = within(planned).getByRole('img', { name: 'Page 2 plan sketch' });
    expect(sketch).toHaveTextContent('Maya slips a saffron tin into her satchel.');
    expect(sketch.querySelectorAll('[data-sketch-line]').length).toBeGreaterThan(0);
    // What the page is about, in words, under its number.
    expect(within(planned).getByText('The spice market at dawn, stalls opening under striped awnings.')).toBeInTheDocument();
    fireEvent.click(menuRow(2, 'Show the script'));
    expect(within(planned).getByText('“You owe me an explanation, Maya.”')).toBeInTheDocument();
    expect(within(planned).getAllByText(/Arjun/).length).toBeGreaterThan(0);
    fireEvent.click(menuRow(2, 'Show the page'));
    expect(within(planned).getByRole('img', { name: 'Page 2 plan sketch' })).toBeInTheDocument();
  });

  it('drawn pages show the art with balloons, asking for the ≤ 480w variant', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const ready = card(1);
    expect(within(ready).getByRole('img', { name: /Page 1/ })).toHaveAttribute('src', 'https://cdn.test/u/proj/pages/p1.png');
    expect(ready.querySelectorAll('[data-testid="balloon"]').length).toBe(5);
    const widths = (studio.urlFor as ReturnType<typeof vi.fn>).mock.calls.filter(([a]) => (a as { path?: string })?.path === 'u/proj/pages/p1.png').map(([, o]) => (o as { width?: number })?.width);
    expect(widths.length).toBeGreaterThan(0);
    for (const w of widths) expect(w).toBeLessThanOrEqual(480);
  });

  it('the art is a pointer shortcut only: keyboard users get a named Open button (no nested interactive)', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(within(card(1)).queryByRole('button', { name: 'Open page 1 in the editor' })).toBeNull();
    fireEvent.click(within(card(1)).getByTestId('page-art'));
    expect(studio.openPage).toHaveBeenCalledWith('pg_1');
    fireEvent.click(within(card(1)).getByRole('button', { name: 'Open page 1' }));
    expect(studio.openPage).toHaveBeenCalledTimes(2);
  });

  it('queued and drawing pages show progress with the model and a clock', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(within(card(3)).getByText(/Queued · Nano Banana 2.1/)).toBeInTheDocument();
    expect(within(card(4)).getByText(/Drawing · 12s · Nano Banana 2.1/)).toBeInTheDocument();
  });

  it('a drawing page is calm: its status chip and its overlay keep a static dot and the word, nothing pulses (C9)', () => {
    const studio = makeStudio();
    const { container } = render(<PagesTab studio={studio} doc={studio.doc!} />);
    const drawing = card(4);
    expect(drawing).toHaveAttribute('data-status', 'rendering');
    // The words carry the state: the chip says Drawing, the overlay says Drawing with its clock.
    expect(within(drawing).getByText('Drawing')).toBeInTheDocument();
    expect(within(drawing).getByText(/^Drawing · 12s/)).toBeInTheDocument();
    // Both dots are still there (the chip's and the overlay pill's), and neither moves.
    const dots = Array.from(drawing.querySelectorAll('span[aria-hidden]')).filter((el) => /\bh-1\.5 w-1\.5 rounded-full\b/.test(el.getAttribute('class') || ''));
    expect(dots).toHaveLength(2);
    for (const dot of dots) expect(dot.getAttribute('class')).not.toMatch(/animate-/);
    expect(container.querySelectorAll('[class*="animate-pulse"]')).toHaveLength(0);
  });

  it('a page that changed carries the amber badge; its price stands once, in the tray above, and its menu still draws it alone', () => {
    const studio = dollarStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const stale = card(5);
    // The chip and the mark on the art say it in the same words.
    expect(within(stale).getAllByText('Out of date')).toHaveLength(2);
    expect(within(stale).queryByRole('button', { name: /^Draw again/ })).toBeNull();
    expect(stale.textContent).not.toMatch(/\$/);
    const row = menuRow(5, /^Redraw/);
    const price = estimateDraw(studio.doc!, pagesForIds(studio.doc!, ['pg_5']), true).estimate.usd;
    expect(row).toHaveTextContent(formatUsd(price));
    fireEvent.click(row);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_5'], force: true, quotedUsd: Q });
    expect(boundQuote(studio)).toBeCloseTo(price, 6);
  });

  it('failed pages are calm: when and why, the exact words under Details, and Retry (2026-10-22 incident)', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const failed = card(6);
    const status = within(failed).getByRole('group', { name: /Page 6: failed \d\d:\d\d · timed out/ });
    expect(status).not.toHaveTextContent('The image model timed out.');
    expect(within(failed).queryByRole('alert')).toBeNull();
    fireEvent.click(within(status).getByRole('button', { name: 'Details' }));
    expect(status).toHaveTextContent('The image model timed out.');
    fireEvent.click(within(failed).getByRole('button', { name: /^Try again/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_6'], force: true, quotedUsd: Q });
    expect(boundQuote(studio)).toBeGreaterThan(0);
  });

  it('a failure with provider facts shows them under Details', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[5].render = {
        status: 'failed',
        history: [],
        error: 'The provider is busy right now.',
        errorDetail: { code: '429', provider: 'OpenRouter', at: SAMPLE_NOW - 5 * 60_000, text: 'OpenRouter · 429 · upstream Google · 17:42 UTC' },
        attempts: 2,
        updatedAt: SAMPLE_NOW
      };
    });
    render(<PagesTab studio={makeStudio(doc)} doc={doc} />);
    const status = within(card(6)).getByRole('group', { name: /Page 6: failed .* · rate limited/ });
    fireEvent.click(within(status).getByRole('button', { name: 'Details' }));
    expect(status).toHaveTextContent('OpenRouter · 429');
    expect(status).toHaveTextContent('after 2 tries');
  });

  it('planned pages render on demand', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(within(card(2)).getByRole('button', { name: /^Draw page/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_2'], force: true, quotedUsd: Q });
    expect(boundQuote(studio)).toBeGreaterThan(0);
  });

  it('a draft plan is approved and drawn in one step, honestly priced', () => {
    const studio = dollarStudio();
    const doc = studio.doc!;
    render(<PagesTab studio={studio} doc={doc} />);
    const expected = estimateDraw(doc, pagesToDraw(doc), byokFromDoc(doc)).estimate.usd;
    const button = screen.getByRole('button', { name: 'Approve and draw all' });
    expect(document.getElementById(button.getAttribute('aria-describedby')!)).toHaveTextContent(`≈ ${formatUsd(expected)}`);
    fireEvent.click(button);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', quotedUsd: Q });
    expect(boundQuote(studio)).toBeCloseTo(expected, 6);
    fireEvent.click(screen.getByRole('button', { name: 'Approve plan only' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'approve_plan' });
  });

  describe('pages whose words do not fit their panels (the plan check holds them back from Render all)', () => {
    const WORDS = 'listen the carrier behind those flower stalls has no plates and nobody has unloaded anything since morning'.split(' ');
    const said = (n: number) => Array.from({ length: n }, (_, i) => WORDS[i % WORDS.length]).join(' ');
    /** Overfull: three small panels, each with far more words than it holds. */
    const overfill = (doc: ComicDoc, id: string) => {
      const page = doc.pages.find((p) => p.id === id)!;
      page.layout = 'Row 1: three small panels.';
      page.panels = page.panels.map((pn, i) => ({ ...pn, size: 'small', lines: [{ id: `ln_over_${id}_${i}`, kind: 'speech', speakerId: 'ch_maya', text: said(60) }] }));
    };
    const allQuote = (doc: ComicDoc) => quoteRenderPages(doc, { byok: true, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, holdBack: {} });

    it('the button names what it draws, the price leaves the held-back page out, and the note says which and why', () => {
      const doc = makeSampleDoc((d) => {
        overfill(d, 'pg_2');
        d.planStatus = 'approved';
      });
      const studio = dollarStudio(doc);
      render(<PagesTab studio={studio} doc={doc} />);
      const quote = allQuote(doc);
      expect(quote.heldBackIds).toEqual(['pg_2']);
      expect(quote.pageIds).toEqual(['pg_5', 'pg_6']);
      const button = within(header()).getByRole('button', { name: 'Draw 2 pages' });
      const note = document.getElementById(button.getAttribute('aria-describedby')!)!;
      expect(note).toHaveTextContent(`≈ ${formatUsd(quote.usd)}`);
      expect(note).toHaveTextContent('page 2 is held back: too much text for its panels');
      expect(within(header()).queryByRole('button', { name: /more/ })).toBeNull();
      // The run is the server's Render all (it holds the same page back and offers the free fixes).
      fireEvent.click(button);
      expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', quotedUsd: Q });
      expect(boundQuote(studio)).toBeCloseTo(quote.usd, 6);
    });

    it('in a draft the approval counts the pages too', () => {
      const doc = makeSampleDoc((d) => overfill(d, 'pg_2'));
      render(<PagesTab studio={dollarStudio(doc)} doc={doc} />);
      expect(within(header()).getByRole('button', { name: 'Approve and draw 2 pages' })).toBeInTheDocument();
    });

    it('every page left is held back: no draw button and no price, a plain line and the way on', () => {
      const doc = makeSampleDoc((d) => {
        for (const id of ['pg_2', 'pg_5', 'pg_6']) overfill(d, id);
        d.planStatus = 'approved';
      });
      const studio = dollarStudio(doc);
      render(<PagesTab studio={studio} doc={doc} />);
      expect(allQuote(doc)).toMatchObject({ pageIds: [], nothing: true, heldBackIds: ['pg_2', 'pg_5', 'pg_6'] });
      expect(within(header()).queryByRole('button', { name: DRAW_ALL })).toBeNull();
      expect(within(header()).queryByRole('button', { name: /^Draw/ })).toBeNull();
      expect(document.getElementById('pages-draw-all-price')).toBeNull();
      expect(header()).toHaveTextContent('Pages 2, 5 and 6 are held back: too much text for their panels. Fit the words, or draw them anyway from the page.');
      expect(header().textContent).not.toContain('$');
      fireEvent.click(within(header()).getByRole('button', { name: 'Open page 2' }));
      expect(studio.openPage).toHaveBeenCalledWith('pg_2');
      expect(studio.act).not.toHaveBeenCalled();
    });

    it('every page left is held back and a layout fits: the free fix is offered first, and it only patches', async () => {
      const say = (n: number, seed = 0) => Array.from({ length: n }, (_, i) => WORDS[(seed + i) % WORDS.length]).join(' ');
      const sp = (id: string, n: number, seed = 0) => ({ id, kind: 'speech' as const, speakerId: 'ch_maya', text: say(n, seed) });
      const pn = (n: number, over: Partial<Page['panels'][number]>): Page['panels'][number] => ({ id: `pg_2_p${n}`, n, size: 'medium', shot: 'medium', action: `Beat ${n}.`, castIds: ['ch_maya'], lines: [], ...over });
      const doc = makeSampleDoc((d) => {
        const p2 = d.pages.find((p) => p.id === 'pg_2')!;
        // Two equal / one wide / three small: panels 5 and 6 are too full for their small cells, and a blueprint fits.
        p2.layout = 'Row 1: two equal panels. Row 2: one wide panel. Row 3: three small panels.';
        p2.panels = [
          pn(1, { shot: 'wide', lines: [sp('l1', 10)] }),
          pn(2, { lines: [{ id: 'l2', kind: 'sfx', text: 'BZZT' }] }),
          pn(3, { size: 'wide', shot: 'wide' }),
          pn(4, { size: 'small', shot: 'insert', castIds: [], lines: [{ id: 'l4', kind: 'sfx', text: 'CLICK' }] }),
          pn(5, { size: 'small', shot: 'close_up', lines: [sp('l5', 17, 3)] }),
          pn(6, { size: 'small', lines: [sp('l6a', 15, 5), sp('l6b', 14, 9)] })
        ];
        d.pages = d.pages.filter((p) => p.id === 'pg_1' || p.id === 'pg_2');
        d.planStatus = 'approved';
      });
      const layout = splitHeldBack(doc, ['pg_2']).heldBack[0]?.layoutFix;
      const ops = layoutFitFix(doc, doc.pages.find((p) => p.id === 'pg_2')!, layout);
      expect(ops).not.toBeNull();
      expect(allQuote(doc)).toMatchObject({ pageIds: [], heldBackIds: ['pg_2'] });
      const studio = dollarStudio(doc);
      render(<PagesTab studio={studio} doc={doc} />);
      fireEvent.click(within(header()).getByRole('button', { name: /^Use the layout that fits page 2/ }));
      await new Promise((r) => setTimeout(r, 0));
      expect(studio.patch).toHaveBeenCalledWith(ops, { label: 'Use the layout that fits' });
      expect(studio.act).not.toHaveBeenCalled();
    });

    it('governed: the held-back words beside a share of the usage, never dollars', () => {
      const doc = makeSampleDoc((d) => overfill(d, 'pg_2'));
      const { container } = render(<PagesTab studio={governedStudio(doc)} doc={doc} />);
      expect(document.getElementById('pages-draw-all-price')).toHaveTextContent(/% of your usage.*page 2 is held back/);
      expect(container.textContent).not.toContain('$');
    });
  });

  it('the draw-all draws the pages and nothing else: the cover is drawn after them, on its own card', () => {
    const studio = dollarStudio();
    const doc = studio.doc!;
    render(<PagesTab studio={studio} doc={doc} />);
    expect(screen.queryByRole('checkbox', { name: /cover/i })).toBeNull();
    const quote = quoteRenderPages(doc, { byok: true, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride });
    const button = screen.getByRole('button', { name: 'Approve and draw all' });
    expect(document.getElementById(button.getAttribute('aria-describedby')!)).toHaveTextContent(`≈ ${formatUsd(quote.usd)}`);
    fireEvent.click(button);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', quotedUsd: Q });
    expect(boundQuote(studio)).toBeCloseTo(quote.usd, 6);
  });

  it('while a page-render approval is open, the banner above holds its one price: no Draw-all, no second price, one muted line', () => {
    for (const studio of [dollarStudio(gatedDoc(gateFor({ type: 'render_pages' }))), governedStudio(gatedDoc(gateFor({ type: 'render_pages' })))]) {
      const { unmount } = render(<PagesTab studio={studio} doc={studio.doc!} />);
      expect(screen.queryByRole('button', { name: DRAW_ALL })).toBeNull();
      expect(document.getElementById('pages-draw-all-price')).toBeNull();
      const line = within(header()).getByText('Waiting for your OK above');
      expect(line.className).toContain('text-[var(--ds-muted)]');
      // No price of any kind in the header: never "$", never usage words.
      expect(header().textContent).not.toMatch(/\$|¢|usage/);
      // The free plan approval stays; it spends nothing.
      expect(within(header()).getByRole('button', { name: 'Approve plan only' })).toBeInTheDocument();
      unmount();
    }
  });

  it('while a page-render approval is open, the cards it draws print no price and no draw button of their own; cards outside it keep theirs', () => {
    const action: RenderPagesAction = { type: 'render_pages' };
    for (const make of [dollarStudio, governedStudio]) {
      const studio = make(gatedDoc(gateFor(action)));
      const doc = studio.doc!;
      const { unmount } = render(<PagesTab studio={studio} doc={doc} />);
      const inGate = gateDraws(doc, action).pageIds;
      // Render all draws the planned, out-of-date and failed pages (not the drawn page 1, not the two busy ones).
      expect(inGate).toEqual(['pg_2', 'pg_5', 'pg_6']);
      for (const id of inGate) {
        const c = card(doc.pages.find((p) => p.id === id)!.n);
        expect(within(c).getByText(WAITING).className).toContain('text-[var(--ds-muted)]');
        expect(within(c).queryByRole('button', { name: /^(Draw|Try again)/ })).toBeNull();
        expect(c.textContent).not.toMatch(/\$|¢|usage/);
      }
      // One price per spend: only a spend outside the approval keeps its own price (the cover). A drawn page asks for
      // nothing: drawing it again is a row of its menu, with its price.
      expect(cardPrices()).toEqual(['price-cover']);
      expect(within(card(1)).queryByRole('button', { name: /^Draw/ })).toBeNull();
      for (const n of [1, 3, 4]) expect(within(card(n)).queryByText(WAITING)).toBeNull();
      unmount();
    }
  });

  it('"No cover": the pages stand without a cover card, so nothing offers to draw one', () => {
    const base = gatedDoc(gateFor({ type: 'render_pages' }));
    const studio = dollarStudio({ ...base, book: { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true, cover: 'none' } });
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(screen.queryByTestId('cover-card')).toBeNull();
    expect(screen.getByRole('switch', { name: 'No cover' })).toBeChecked();
  });

  it('an approval that also draws the cover: the cover card waits too, without its price', () => {
    const studio = dollarStudio(gatedDoc(gateFor({ type: 'render_pages', includeCover: true })));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(gateDraws(studio.doc!, { type: 'render_pages', includeCover: true }).cover).toBe(true);
    const cover = screen.getByTestId('cover-card');
    expect(within(cover).getByText(WAITING)).toBeInTheDocument();
    expect(within(cover).queryByRole('button', { name: /^Make/ })).toBeNull();
    expect(cardPrices()).toEqual([]);
  });

  it('an approval for chosen pages: only those wait; the others keep their price, and no card button is primary beside Approve', () => {
    const action: RenderPagesAction = { type: 'render_pages', pageIds: ['pg_6'], force: true };
    const studio = dollarStudio(gatedDoc(gateFor(action)));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(gateDraws(studio.doc!, action).pageIds).toEqual(['pg_6']);
    expect(within(card(6)).getByText(WAITING)).toBeInTheDocument();
    expect(within(card(6)).queryByRole('button', { name: /^Try again/ })).toBeNull();
    expect(cardPrices()).toEqual(['price-cover', 'price-pg_2']);
    // The planned page 2 is its own spend (its price stays), but it steps back while the approval is open.
    const draw = within(card(2)).getByRole('button', { name: /^Draw page 2/ });
    expect(document.getElementById(draw.getAttribute('aria-describedby')!)).toHaveTextContent(/≈ \$\d/);
    expect(isPrimary(draw)).toBe(false);
  });

  it('with no approval open the failed card keeps its primary Try again', () => {
    const studio = dollarStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(isPrimary(within(card(6)).getByRole('button', { name: /^Try again/ }))).toBe(true);
    expect(cardPrices()).toEqual(['price-cover', 'price-pg_2', 'price-pg_6']);
  });

  it('while a page-render approval is open, a selection cannot start a second priced render: the bar waits too', () => {
    for (const make of [dollarStudio, governedStudio]) {
      const studio = make(gatedDoc(gateFor({ type: 'render_pages' })));
      const { unmount } = render(<PagesTab studio={studio} doc={studio.doc!} />);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select page 2' }));
      const region = screen.getByRole('region', { name: 'Selected pages' });
      expect(region).toHaveTextContent('1 page selected');
      expect(within(region).getByText(WAITING).className).toContain('text-[var(--ds-muted)]');
      expect(within(region).queryByRole('button', { name: /Draw selected/ })).toBeNull();
      expect(document.getElementById('pages-selected-price')).toBeNull();
      // No price and no primary button anywhere in the header: the banner's Approve is the one.
      expect(header().textContent).not.toMatch(/\$|¢|usage/);
      expect(Array.from(header().querySelectorAll('button')).filter(isPrimary)).toEqual([]);
      fireEvent.click(within(region).getByRole('button', { name: 'Clear' }));
      expect(screen.queryByRole('region', { name: 'Selected pages' })).toBeNull();
      unmount();
    }
  });

  it('while another approval is open (character sheets), Render selected keeps its price but steps back from primary', () => {
    const studio = dollarStudio(gatedDoc(gateFor({ type: 'render_sheets' })));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select page 2' }));
    const region = screen.getByRole('region', { name: 'Selected pages' });
    const button = within(region).getByRole('button', { name: /Draw selected/ });
    expect(isPrimary(button)).toBe(false);
    expect(document.getElementById(button.getAttribute('aria-describedby')!)).toHaveTextContent(/≈ \$\d/);
    expect(within(region).queryByText(WAITING)).toBeNull();
    expect(cardPrices()).toEqual(['price-cover', 'price-pg_2', 'price-pg_6']);
  });

  it('an open approval for something else (character sheets) keeps the Draw-all and its price', () => {
    const studio = dollarStudio(gatedDoc(gateFor({ type: 'render_sheets' })));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const button = screen.getByRole('button', { name: 'Approve and draw all' });
    expect(document.getElementById(button.getAttribute('aria-describedby')!)).toHaveTextContent(/≈ \$\d/);
    expect(screen.queryByText('Waiting for your OK above')).toBeNull();
  });

  it.each(['approved', 'declined'] as const)('a %s page-render approval is closed: the Pages header is as without one', (status) => {
    const studio = dollarStudio(gatedDoc(gateFor({ type: 'render_pages' }, status)));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const button = screen.getByRole('button', { name: 'Approve and draw all' });
    expect(document.getElementById(button.getAttribute('aria-describedby')!)).toHaveTextContent(/≈ \$\d/);
    expect(screen.queryByText('Waiting for your OK above')).toBeNull();
    // The cards are as without one too: every card that can draw prints its own price, and Retry is primary again.
    expect(cardPrices()).toEqual(['price-cover', 'price-pg_2', 'price-pg_6']);
    expect(isPrimary(within(card(6)).getByRole('button', { name: /^Try again/ }))).toBe(true);
  });

  it('with no approval open the header has no waiting line', () => {
    const studio = dollarStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(within(header()).getByRole('button', { name: 'Approve and draw all' })).toBeInTheDocument();
    expect(screen.queryByText('Waiting for your OK above')).toBeNull();
  });

  it('governed users never see dollars on the Pages tab', () => {
    const studio = governedStudio();
    const { container } = render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(container).toHaveTextContent(/% of your usage/);
    expect(container.textContent).not.toMatch(/\$\d/);
  });

  it('after approval it offers the pages still to draw (the strip and the Pages badge say the count)', () => {
    const studio = makeStudio(makeSampleDoc((d) => (d.planStatus = 'approved')));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    // One of the three has a picture that changed: "more" would be wrong.
    expect(screen.getByRole('button', { name: 'Draw 3 pages' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve plan only' })).toBeNull();
  });

  it('renders a selection of pages (skipping ones already drawing)', () => {
    const studio = dollarStudio();
    const doc = studio.doc!;
    render(<PagesTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select page 1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select page 3' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select page 5' }));
    const region = screen.getByRole('region', { name: 'Selected pages' });
    expect(region).toHaveTextContent('3 pages selected');
    const price = estimateDraw(doc, pagesForIds(doc, ['pg_1', 'pg_5']), byokFromDoc(doc)).estimate.usd;
    expect(region).toHaveTextContent(formatUsd(price));
    fireEvent.click(within(region).getByRole('button', { name: /Draw selected/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_1', 'pg_5'], force: true, quotedUsd: Q });
    expect(boundQuote(studio)).toBeCloseTo(price, 6);
    expect(screen.queryByRole('region', { name: 'Selected pages' })).toBeNull();
  });

  it('flips a drawn page to its script and back', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(menuRow(1, 'Show the script'));
    expect(within(card(1)).getByText('Maya slips a saffron tin into her satchel.')).toBeInTheDocument();
    fireEvent.click(menuRow(1, 'Show the art'));
    expect(within(card(1)).getByRole('img', { name: /Page 1/ })).toBeInTheDocument();
  });

  describe('a page whose script is open shows its new picture when it is drawn', () => {
    const pageRender = (n: number, patch: Partial<ComicDoc['pages'][number]['render']> = {}) =>
      makeStudio(makeSampleDoc((d) => void (d.pages[n - 1].render = { ...d.pages[n - 1].render, ...patch })));
    const show = (studio: StudioController) => <PagesTab studio={studio} doc={studio.doc!} />;
    const picture = (path: string) => ({ status: 'ready' as const, asset: asset(path), updatedAt: SAMPLE_NOW });
    const script = (n: number) => within(card(n)).queryByLabelText(`Page ${n} script`);

    it('the first drawing of a planned page', () => {
      const view = render(show(pageRender(2)));
      fireEvent.click(menuRow(2, 'Show the script'));
      expect(script(2)).toBeInTheDocument();
      view.rerender(show(pageRender(2, { status: 'rendering' })));
      view.rerender(show(pageRender(2, picture('u/proj/pages/p2.png'))));
      expect(within(card(2)).getByRole('img', { name: /Page 2/ })).toHaveAttribute('src', 'https://cdn.test/u/proj/pages/p2.png');
      expect(script(2)).toBeNull();
      // Asked for again it stays, whatever else changes on the page.
      fireEvent.click(menuRow(2, 'Show the script'));
      expect(script(2)).toBeInTheDocument();
      view.rerender(show(pageRender(2, { ...picture('u/proj/pages/p2.png'), status: 'stale' })));
      expect(script(2)).toBeInTheDocument();
    });

    it('a new take of a drawn page, drawn while this tab was away', () => {
      const view = render(show(pageRender(1)));
      fireEvent.click(menuRow(1, 'Show the script'));
      expect(script(1)).toBeInTheDocument();
      view.rerender(show(pageRender(1, picture('u/proj/pages/p1-take2.png'))));
      expect(script(1)).toBeNull();
      expect(within(card(1)).getByRole('img', { name: /Page 1/ })).toHaveAttribute('src', 'https://cdn.test/u/proj/pages/p1-take2.png');
      // And the first take, put back from Versions.
      view.rerender(show(pageRender(1)));
      expect(script(1)).toBeNull();
    });
  });

  it('leads with the cover and makes it on request', () => {
    const studio = dollarStudio();
    const doc = studio.doc!;
    render(<PagesTab studio={studio} doc={doc} />);
    const cover = screen.getByTestId('cover-card');
    expect(cover.compareDocumentPosition(card(1)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const price = estimateOne(doc, 'cover', byokFromDoc(doc)).usd;
    expect(cover).toHaveTextContent(`≈ ${formatUsd(price)}`);
    fireEvent.click(within(cover).getByRole('button', { name: /^Make the cover/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_cover', quotedUsd: Q });
    expect(boundQuote(studio)).toBeCloseTo(price, 6);
  });

  it('a textless cover shows its typed title on the art, and the empty card says how the title is made', () => {
    const drawn = (lettering?: 'overlay') =>
      makeSampleDoc((d) => {
        if (lettering) d.cover.lettering = lettering;
        d.cover.render = { status: 'ready', history: [], asset: asset('u/proj/cover.png', { w: 1000, h: 1500 }) };
      });
    const overlay = drawn('overlay');
    const { unmount } = render(<PagesTab studio={makeStudio(overlay)} doc={overlay} />);
    const cover = screen.getByTestId('cover-card');
    expect(within(cover).getByRole('img', { name: /^Cover of/ })).toBeInTheDocument();
    expect(within(cover).getByTestId('cover-title')).toBeInTheDocument();
    unmount();
    const painted = drawn();
    const second = render(<PagesTab studio={makeStudio(painted)} doc={painted} />);
    expect(within(screen.getByTestId('cover-card')).queryByTestId('cover-title')).toBeNull();
    second.unmount();
    const empty = makeSampleDoc((d) => (d.cover.lettering = 'overlay'));
    render(<PagesTab studio={makeStudio(empty)} doc={empty} />);
    const blank = screen.getByTestId('cover-card');
    expect(blank).toHaveTextContent('The title is typed over the art, so you can change it for free.');
    expect(blank).not.toHaveTextContent('lettered in');
    expect(within(blank).queryByTestId('cover-title')).toBeNull();
  });

  it('edits the cover text', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit the title and words of the cover' }));
    const tagline = screen.getByLabelText('Tagline');
    fireEvent.focus(tagline);
    fireEvent.change(tagline, { target: { value: 'One tin. One chance.' } });
    fireEvent.blur(tagline);
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'cover', patch: { tagline: 'One tin. One chance.' } }]);
  });

  it('art drawn at the wrong shape says so, with a free Fit', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].render.asset = asset('u/proj/pages/p1.png', { w: 1024, h: 1024 });
    });
    const studio = makeStudio(doc);
    render(<PagesTab studio={studio} doc={doc} />);
    expect(within(card(1)).getByText('1:1 · book is 2:3')).toBeInTheDocument();
    fireEvent.click(within(card(1)).getByRole('button', { name: /Fit to 2:3/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'fit_render', target: { kind: 'page', id: 'pg_1' }, mode: 'auto' });
  });

  it('a blocked page is never an <img>: Redraw safer and Check again', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].render.asset = asset('u/proj/pages/p1.png', { w: 1000, h: 1500, safety: { assessed: 'X', by: 'check', at: SAMPLE_NOW } });
    });
    const studio = makeStudio(doc);
    render(<PagesTab studio={studio} doc={doc} />);
    expect(within(card(1)).queryByRole('img', { name: /Page 1/ })).toBeNull();
    expect(within(card(1)).getByRole('img', { name: 'Image withheld' })).toBeInTheDocument();
    expect(studio.urlFor).not.toHaveBeenCalledWith(expect.objectContaining({ path: 'u/proj/pages/p1.png' }), expect.anything());
    fireEvent.click(within(card(1)).getByRole('button', { name: /^Redraw safer/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_1'], force: true, safe: true, quotedUsd: Q });
    expect(boundQuote(studio)).toBeGreaterThan(0);
    fireEvent.click(within(card(1)).getByRole('button', { name: 'Check again' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'safety_recheck', target: { kind: 'page', id: 'pg_1' } });
  });

  it('"Redraw safer" carries its price for THIS user: usage terms when governed, dollars on their own key', () => {
    const blocked = () =>
      makeSampleDoc((d) => {
        d.pages[0].render.asset = asset('u/proj/pages/p1.png', { w: 1000, h: 1500, safety: { assessed: 'X', by: 'check', at: SAMPLE_NOW } });
        d.cover.render = { status: 'ready', history: [], asset: asset('u/proj/cover.png', { w: 1000, h: 1500, safety: { assessed: 'X', by: 'check', at: SAMPLE_NOW } }) };
      });
    const governed = governedStudio(blocked());
    const { unmount } = render(<PagesTab studio={governed} doc={governed.doc!} />);
    const pageSafer = within(card(1)).getByRole('button', { name: /^Redraw safer/ });
    expect(pageSafer).toHaveTextContent(/^Redraw safer · .*% of your usage$/);
    expect(pageSafer).not.toHaveTextContent('$');
    const coverSafer = within(screen.getByTestId('cover-card')).getByRole('button', { name: /^Redraw safer/ });
    expect(coverSafer).toHaveTextContent(/% of your usage$/);
    expect(coverSafer).not.toHaveTextContent('$');
    unmount();

    const own = dollarStudio(blocked());
    render(<PagesTab studio={own} doc={own.doc!} />);
    expect(within(card(1)).getByRole('button', { name: /^Redraw safer/ })).toHaveTextContent(/^Redraw safer · ≈ \$\d/);
    expect(within(screen.getByTestId('cover-card')).getByRole('button', { name: /^Redraw safer/ })).toHaveTextContent(/^Redraw safer · ≈ \$\d/);
  });

  it('an over-rating page is blurred behind the veil with a way to change the rating', () => {
    const doc = makeSampleDoc((d) => {
      d.brief.audience = 'kids 6-9';
      d.pages[0].render.asset = asset('u/proj/pages/p1.png', { w: 1000, h: 1500, safety: { assessed: 'PG-13', by: 'check', at: SAMPLE_NOW } });
    });
    const studio = makeStudio(doc);
    render(<PagesTab studio={studio} doc={doc} />);
    expect(within(card(1)).getByText(/Rated PG-13 — your comic is PG/)).toBeInTheDocument();
    fireEvent.click(within(card(1)).getByRole('button', { name: 'Change rating' }));
    expect(studio.setTab).toHaveBeenCalledWith('story');
  });

  it('every card has the clip menu (⋯ and right-click / long-press): duplicate is free with an undo toast', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(within(card(1)).getByRole('button', { name: 'Page 1 actions' }));
    const menu = screen.getByRole('menu', { name: 'Page 1 actions' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Duplicate/ }));
    const [ops, opts] = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(ops).toEqual([{ op: 'page_duplicate', id: 'pg_1', newId: expect.stringMatching(/^pg_/) }]);
    expect(opts).toMatchObject({ label: 'Duplicate page' });
    expect(screen.getByText('Copied page 1')).toBeInTheDocument();

    fireEvent.contextMenu(card(2));
    expect(screen.getByRole('menu', { name: 'Page 2 actions' })).toBeInTheDocument();
  });

  it('the card menu never hijacks a text field or a dialog opened from the card', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].render.history = [asset('u/proj/pages/p1-old.png', { w: 1000, h: 1500 })];
    });
    const studio = makeStudio(doc);
    render(<PagesTab studio={studio} doc={doc} />);
    // Right-click in the cover title keeps the browser's own text menu (copy / paste).
    fireEvent.click(within(screen.getByTestId('cover-card')).getByRole('button', { name: 'Edit the title and words of the cover' }));
    const title = within(screen.getByTestId('cover-card')).getByLabelText('Title on the cover');
    expect(fireEvent.contextMenu(title)).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
    // A right-click inside the versions dialog (portalled, but a React child of the card) stays there.
    fireEvent.click(menuRow(1, /^Versions/));
    const dialog = screen.getByRole('dialog');
    expect(card(1).contains(dialog)).toBe(false);
    fireEvent.contextMenu(dialog);
    expect(screen.queryByRole('menu', { name: 'Page 1 actions' })).toBeNull();
    // The card itself still opens it.
    fireEvent.contextMenu(card(1));
    expect(screen.getByRole('menu', { name: 'Page 1 actions' })).toBeInTheDocument();
  });

  it('compact cards keep "Fit · Free" short enough for two columns on a 320 px phone', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].render.asset = asset('u/proj/pages/p1.png', { w: 1024, h: 1024 });
    });
    const studio = makeStudio(doc);
    render(<PagesTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    const fit = within(card(1)).getByRole('button', { name: 'Fit to 2:3 · Free' });
    expect(fit).toHaveTextContent(/^Fit · Free$/);
    fireEvent.click(fit);
    expect(studio.act).toHaveBeenCalledWith({ type: 'fit_render', target: { kind: 'page', id: 'pg_1' }, mode: 'auto' });
  });

  it('the clip menu prices a redraw for THIS user (never dollars for governed users)', () => {
    const studio = governedStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(within(card(1)).getByRole('button', { name: 'Page 1 actions' }));
    const redraw = within(screen.getByRole('menu', { name: 'Page 1 actions' })).getByRole('menuitem', { name: /Redraw/ });
    expect(redraw).toHaveTextContent(/% of your usage/);
    expect(redraw).not.toHaveTextContent('$');
    fireEvent.click(redraw);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_1'], force: true, quotedUsd: Q });
    // Governed people read a share, but the click still binds the dollar quote the server re-checks.
    expect(boundQuote(studio)).toBeGreaterThan(0);
  });

  it('a page that still needs a sheet: its menu row and the quote it binds are the card’s one price, the server’s quote', () => {
    const studio = dollarStudio();
    const doc = studio.doc!;
    // Page 2 is undrawn and Arjun (support cast on it) has no sheet yet: the server draws and bills that sheet first.
    const server = quoteRenderPages(doc, { pageIds: ['pg_2'], byok: true, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride });
    expect(server.sheetIds).toEqual(['ch_arjun']);
    render(<PagesTab studio={studio} doc={doc} />);
    expect(document.getElementById('price-pg_2')).toHaveTextContent(`≈ ${formatUsd(server.usd)}`);
    fireEvent.click(within(card(2)).getByRole('button', { name: 'Page 2 actions' }));
    const draw = within(screen.getByRole('menu', { name: 'Page 2 actions' })).getByRole('menuitem', { name: /Draw this page/ });
    expect(draw).toHaveTextContent(`≈ ${formatUsd(server.usd)}`);
    fireEvent.click(draw);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_2'], quotedUsd: Q });
    expect(boundQuote(studio)).toBeCloseTo(server.usd, 6);
  });

  it('who pays is the server’s answer: an older own-key spend never prices a draw the allowance pays for', () => {
    // The latest image spend was on the person's own key, but the server (caps.byok, studio.byok) says the allowance
    // pays now: the bound quote is the server's estimate with the platform markup, so the tap starts at once.
    const doc = makeSampleDoc();
    expect(byokFromDoc(doc)).toBe(true);
    const studio = Object.assign(makeStudio(doc), { byok: false });
    render(<PagesTab studio={studio} doc={doc} />);
    fireEvent.click(within(card(2)).getByRole('button', { name: /^Draw page/ }));
    const quote = (byok: boolean) => quoteRenderPages(doc, { pageIds: ['pg_2'], force: true, byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride }).usd;
    expect(boundQuote(studio)).toBeCloseTo(quote(false), 6);
    expect(quote(false)).toBeGreaterThan(quote(true));
  });

  it('density: compact cards fit two columns on a phone and the choice is remembered', () => {
    localStorage.setItem(DENSITY_KEY, '1');
    const studio = makeStudio();
    const { container } = render(<PagesTab studio={studio} doc={studio.doc!} />);
    const grid = container.querySelector('[data-pages-grid]') as HTMLElement;
    expect(grid.getAttribute('data-pages-grid')).toBe('1');
    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    expect(container.querySelector('[data-pages-grid]')!.getAttribute('data-pages-grid')).toBe('2');
    expect(container.querySelector('[data-pages-grid]')!.className).toContain('minmax(min(100%,128px),1fr)');
    expect(localStorage.getItem(DENSITY_KEY)).toBe('2');
    // Compact cards drop the long script view (the art / sketch stays).
    expect(within(card(2)).queryByText('“You owe me an explanation, Maya.”')).toBeNull();
    // Small sketches look alike, so a planned page still says what it is about.
    expect(within(card(2)).getByText('The spice market at dawn, stalls opening under striped awnings.')).toBeInTheDocument();
  });

  describe('card size with no choice made', () => {
    const size = () => document.querySelector('[data-pages-grid]')!.getAttribute('data-pages-grid');
    /** The sample comic with every page drawn; `planned` leaves the last one as a plan. */
    const book = (planned = false, id = 'proj_sample') =>
      makeSampleDoc((d) => {
        d.id = id;
        d.planStatus = 'approved';
        d.pages.forEach((p, i) => void (p.render = { status: 'ready', history: [], asset: asset(`u/proj/pages/p${i + 1}.png`) }));
        if (planned) d.pages[5].render = { status: 'none', history: [] };
      });
    const show = (doc: ComicDoc, w = 1440) => (
      <FormFactorProvider value={formFactorFor({ w, h: 900 })}>
        <PagesTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    beforeEach(() => localStorage.removeItem(DENSITY_KEY));

    it('small while a page has no picture, large once every page has one', () => {
      const view = render(show(book(true)));
      expect(size()).toBe('2');
      view.rerender(show(book()));
      expect(size()).toBe('1');
      // Looking at it chose nothing: the next comic still decides for itself.
      expect(localStorage.getItem(DENSITY_KEY)).toBeNull();
    });

    it('a page that changed keeps its picture, so the cards stay large', () => {
      const doc = book();
      doc.pages[1].render = { ...doc.pages[1].render, status: 'stale' };
      render(show(doc));
      expect(size()).toBe('1');
    });

    it('always small on a phone, whatever is drawn', () => {
      render(show(book(), 390));
      expect(size()).toBe('2');
    });

    it('follows the book when another comic opens in the same tab', () => {
      const view = render(show(book(false, 'proj_a')));
      expect(size()).toBe('1');
      view.rerender(show(book(true, 'proj_b')));
      expect(size()).toBe('2');
    });

    it('a size the person chose wins, on every comic and every screen', () => {
      localStorage.setItem(DENSITY_KEY, '1');
      const planned = render(show(book(true)));
      expect(size()).toBe('1');
      planned.unmount();
      const phone = render(show(book(true), 390));
      expect(size()).toBe('1');
      phone.unmount();
      localStorage.setItem(DENSITY_KEY, '2');
      const view = render(show(book()));
      expect(size()).toBe('2');
      // Chosen here, it holds from now on.
      fireEvent.click(screen.getByRole('radio', { name: 'Large' }));
      view.rerender(show(book(true, 'proj_b')));
      expect(size()).toBe('1');
      expect(localStorage.getItem(DENSITY_KEY)).toBe('1');
    });
  });

  describe('one thing for sale at a time', () => {
    const MONEY = /\$|¢|% of your usage/;
    type Edit = (d: ComicDoc) => void;
    /** Twelve pages: drawn, or still a plan. */
    const twelve = (drawn: boolean, edit?: Edit) =>
      makeSampleDoc((d) => {
        d.planStatus = 'approved';
        const first = d.pages[1];
        d.pages = Array.from({ length: 12 }, (_, i) => ({
          ...first,
          id: `pg_${i + 1}`,
          n: i + 1,
          panels: first.panels.map((p) => ({ ...p, id: `${p.id}_${i + 1}`, lines: p.lines.map((l) => ({ ...l, id: `${l.id}_${i + 1}` })) })),
          render: drawn ? { status: 'ready' as const, history: [], asset: asset(`u/proj/pages/p${i + 1}.png`) } : { status: 'none' as const, history: [] },
          balloons: []
        }));
        edit?.(d);
      });
    const plan = (status: WorkPlan['status'], kinds: { pages?: 'todo' | 'done'; cover?: 'todo' | 'done' } = { pages: 'todo', cover: 'todo' }): WorkPlan => ({
      id: 'wp_1',
      kind: 'book',
      status,
      createdAt: SAMPLE_NOW,
      steps: [
        ...(kinds.pages ? [{ id: 's1', kind: 'pages' as const, label: 'Draw 12 pages', count: 12, usd: 0.8, status: kinds.pages }] : []),
        ...(kinds.cover ? [{ id: 's2', kind: 'cover' as const, label: 'Paint the cover', count: 1, usd: 0.08, status: kinds.cover }] : [])
      ]
    });
    const change: Edit = (d) => d.pages.forEach((p) => void (p.render = { ...p.render, status: 'stale' }));
    /** Everything the board could say a price in: the tab, and any menu open over it. */
    const words = () => document.body.textContent ?? '';
    const tray = () => screen.queryByTestId('redraw-tray');
    /** Buttons that would spend: their description is a price, or they name one. */
    const selling = () => screen.queryAllByRole('button').filter((b) => MONEY.test(`${b.textContent} ${document.getElementById(b.getAttribute('aria-describedby') ?? '')?.textContent ?? ''}`));

    it.each([
      ['on the person’s own key', dollarStudio],
      ['on an allowance', governedStudio]
    ])('%s: while the Book card waits, no card has a price or a draw button, and each still opens', (_, make) => {
      const studio = make(twelve(false, (d) => void (d.workPlan = plan('proposed'))));
      render(<PagesTab studio={studio} doc={studio.doc!} />);
      expect(words()).not.toMatch(MONEY);
      expect(cardPrices()).toEqual([]);
      expect(screen.queryByRole('button', { name: /^(Draw|Make the cover|Try again|Redraw)/ })).toBeNull();
      expect(screen.queryByText(WAITING)).toBeNull();
      expect(header()).toHaveTextContent('Your Book card has the price. Approve it in the chat.');
      // Held is not locked: the page is planned, says so, and opens to be edited.
      expect(within(card(2)).getByText('Planned')).toBeInTheDocument();
      expect(within(card(2)).getByRole('img', { name: 'Page 2 plan sketch' })).toBeInTheDocument();
      fireEvent.click(within(card(2)).getByRole('button', { name: 'Open page 2' }));
      expect(studio.openPage).toHaveBeenCalledWith('pg_2');
      // The page's own menu keeps its single draw, with the price beside it.
      expect(menuRow(2, /^Draw/)).toHaveTextContent(MONEY);
    });

    it('a small held card says Planned too: there it has no other word for it', () => {
      localStorage.setItem(DENSITY_KEY, '2');
      const studio = dollarStudio(twelve(false, (d) => void (d.workPlan = plan('proposed'))));
      const view = render(<PagesTab studio={studio} doc={studio.doc!} />);
      expect(within(card(2)).getByText('Planned')).toBeInTheDocument();
      const free = dollarStudio(twelve(false));
      view.rerender(<PagesTab studio={free} doc={free.doc!} />);
      expect(within(card(2)).queryByText('Planned')).toBeNull();
      expect(within(card(2)).getByRole('button', { name: 'Draw page 2' })).toBeInTheDocument();
    });

    it.each([
      ['running', 'Your pages are being drawn, one step after another.'],
      ['paused', 'The drawing is paused. Resume or end it in the chat.']
    ] as const)('a %s plan with pages to draw holds every price; done or ended, they are back', (status, line) => {
      const show = (doc: ComicDoc) => <PagesTab studio={dollarStudio(doc)} doc={doc} />;
      const view = render(show(twelve(false, (d) => void (d.workPlan = plan(status)))));
      expect(header()).toHaveTextContent(line);
      expect(words()).not.toMatch(MONEY);
      expect(selling()).toEqual([]);
      expect(within(header()).queryByRole('button', { name: 'See your book' })).toBeNull();
      view.rerender(show(twelve(false, (d) => void (d.workPlan = plan('declined')))));
      expect(within(header()).getByRole('button', { name: 'Draw all pages' })).toBeInTheDocument();
      expect(cardPrices()).toHaveLength(13);
    });

    it('pages drawn and only the cover left in the run: the cover waits for it, without a price', () => {
      const studio = dollarStudio(twelve(true, (d) => void (d.workPlan = plan('running', { pages: 'done', cover: 'todo' }))));
      render(<PagesTab studio={studio} doc={studio.doc!} />);
      expect(within(screen.getByTestId('cover-card')).queryByRole('button', { name: /^Make/ })).toBeNull();
      expect(words()).not.toMatch(MONEY);
      expect(header()).toHaveTextContent('Your cover is being drawn.');
    });

    it('a selection of pages waits with them, and can still be cleared', () => {
      const studio = dollarStudio(twelve(false, (d) => void (d.workPlan = plan('proposed'))));
      render(<PagesTab studio={studio} doc={studio.doc!} />);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select page 2' }));
      const region = screen.getByRole('region', { name: 'Selected pages' });
      expect(within(region).queryByRole('button', { name: /Draw selected/ })).toBeNull();
      expect(region).toHaveTextContent('Approve it in the chat.');
      expect(words()).not.toMatch(MONEY);
      fireEvent.click(within(region).getByRole('button', { name: 'Clear' }));
      expect(screen.queryByRole('region', { name: 'Selected pages' })).toBeNull();
    });

    it('a book drawn another way leaves its old offer behind: the cover has its price again', () => {
      const studio = dollarStudio(twelve(true, (d) => void (d.workPlan = plan('proposed'))));
      render(<PagesTab studio={studio} doc={studio.doc!} />);
      expect(cardPrices()).toEqual(['price-cover']);
      expect(selling()).toHaveLength(1);
    });

    it.each([
      ['on the person’s own key', dollarStudio, true],
      ['on an allowance', governedStudio, false]
    ])('%s, twelve changed pages: one button on the whole board, one action, and the price of the quote', async (_, make, byok) => {
      const doc = twelve(true, change);
      const studio = Object.assign(make(doc), { byok });
      render(<PagesTab studio={studio} doc={doc} />);
      const button = await screen.findByTestId('tray-offer');
      const quote = quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, holdBack: {} });
      expect(quote.pageIds).toHaveLength(12);
      expect(screen.getByTestId('tray-line')).toHaveTextContent(/^12 pages changed$/);
      expect(button).toHaveTextContent(/^Redraw the changed pages · ≈/);
      if (byok) expect(button).toHaveTextContent(formatUsd(quote.usd));
      else expect(words()).not.toMatch(/\$|¢/);
      expect(selling()).toEqual([button]);
      expect(cardPrices()).toEqual([]);
      expect(document.getElementById('pages-draw-all-price')).toBeNull();
      expect(within(header()).queryByRole('button', { name: DRAW_ALL })).toBeNull();
      // The cover would be out of date again after them: it waits its turn, and says nothing.
      expect(within(screen.getByTestId('cover-card')).queryByRole('button', { name: /^Make/ })).toBeNull();
      fireEvent.click(button);
      expect(studio.act).toHaveBeenCalledTimes(1);
      expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', quotedUsd: quote.usd });
    });

    it('one page changed: the tray sells that page and nothing else has a price', async () => {
      const doc = twelve(true, (d) => void (d.pages[3].render = { ...d.pages[3].render, status: 'stale' }));
      const studio = dollarStudio(doc);
      render(<PagesTab studio={studio} doc={doc} />);
      expect(await screen.findByTestId('tray-line')).toHaveTextContent(/^Page 4 changed$/);
      expect(screen.queryByTestId('tray-offer')).toBeNull();
      const price = estimateDraw(doc, pagesForIds(doc, ['pg_4']), true).estimate.usd;
      for (const b of selling()) expect(tray()!.contains(b)).toBe(true);
      expect(new Set(selling().map((b) => /\$[\d.]+/.exec(b.textContent!)![0]))).toEqual(new Set([/\$[\d.]+/.exec(formatUsd(price))![0]]));
      expect(cardPrices()).toEqual([]);
    });

    it('an approval open for one page: its card says it waits, the others keep still, and declined the offer is back', async () => {
      const doc = twelve(true, (d) => {
        change(d);
        d.gate = gateFor({ type: 'render_pages', pageIds: ['pg_4'], force: true });
      });
      const view = render(<PagesTab studio={dollarStudio(doc)} doc={doc} />);
      expect(within(card(4)).getByText(WAITING)).toBeInTheDocument();
      expect(within(card(5)).queryByText(WAITING)).toBeNull();
      expect(words()).not.toMatch(MONEY);
      const after = { ...doc, gate: { ...doc.gate!, status: 'declined' as const } };
      view.rerender(<PagesTab studio={dollarStudio(after)} doc={after} />);
      expect(await screen.findByTestId('tray-offer')).toBeInTheDocument();
      expect(within(card(4)).queryByText(WAITING)).toBeNull();
      expect(selling()).toHaveLength(1);
    });

    it('pages right and the cover left: Make the cover, at the price of the server', () => {
      const doc = twelve(true);
      const studio = dollarStudio(doc);
      render(<PagesTab studio={studio} doc={doc} />);
      expect(tray()).toBeNull();
      const [make, ...rest] = selling();
      expect(rest).toEqual([]);
      expect(make).toHaveTextContent('Make the cover');
      expect(document.getElementById(make.getAttribute('aria-describedby')!)).toHaveTextContent(formatUsd(estimateOne(doc, 'cover', true).usd));
    });

    it('a cover that shows an older title is made again on its card, once the pages are right', () => {
      const outdated: Edit = (d) => void (d.cover.render = { status: 'stale', history: [], asset: asset('u/proj/cover.png', { w: 1000, h: 1500 }) });
      const doc = twelve(true, outdated);
      const { unmount } = render(<PagesTab studio={dollarStudio(doc)} doc={doc} />);
      expect(within(screen.getByTestId('cover-card')).getByRole('button', { name: /^Make another cover/ })).toBeInTheDocument();
      unmount();
      const both = twelve(true, (d) => (outdated(d), change(d)));
      render(<PagesTab studio={dollarStudio(both)} doc={both} />);
      expect(within(screen.getByTestId('cover-card')).queryByRole('button', { name: /^Make/ })).toBeNull();
    });

    it('while the changed pages are being drawn the cover still waits, and its button comes when the last page is there', () => {
      const outdated: Edit = (d) => void (d.cover.render = { status: 'stale', history: [], asset: asset('u/proj/cover.png', { w: 1000, h: 1500 }) });
      const drawing = twelve(true, (d) => {
        outdated(d);
        d.pages.slice(3).forEach((p, i) => void (p.render = { ...p.render, status: i ? 'queued' : 'rendering' }));
      });
      const view = render(<PagesTab studio={dollarStudio(drawing)} doc={drawing} />);
      expect(within(screen.getByTestId('cover-card')).queryByRole('button', { name: /^Make/ })).toBeNull();
      expect(words()).not.toMatch(MONEY);
      const done = twelve(true, outdated);
      view.rerender(<PagesTab studio={dollarStudio(done)} doc={done} />);
      expect(within(screen.getByTestId('cover-card')).getByRole('button', { name: /^Make another cover/ })).toBeInTheDocument();
    });

    it('an older cover the safety check holds back has one price: Redraw safer', () => {
      const doc = twelve(true, (d) => void (d.cover.render = { status: 'stale', history: [], asset: asset('u/proj/cover.png', { safety: { assessed: 'X', at: 1 } }) }));
      render(<PagesTab studio={dollarStudio(doc)} doc={doc} />);
      expect(selling().map((b) => b.textContent)).toEqual([expect.stringMatching(/^Redraw safer · /)]);
      expect(cardPrices()).toEqual([]);
    });

    it('while the look is being picked, the one line is about the look, on the header and on an empty tab', () => {
      const looks: Edit = (d) => {
        d.workPlan = plan('proposed');
        d.gate = gateFor({ type: 'render_style_options' } as Gate['action']);
      };
      const studio = dollarStudio(twelve(false, looks));
      const view = render(<PagesTab studio={studio} doc={studio.doc!} />);
      expect(header()).toHaveTextContent('Pick a look in the chat first.');
      expect(screen.queryByRole('button', { name: 'See your book' })).toBeNull();
      expect(words()).not.toMatch(MONEY);
      const empty = dollarStudio(twelve(false, (d) => (looks(d), (d.pages = []))));
      view.rerender(<PagesTab studio={empty} doc={empty.doc!} />);
      expect(words()).toContain('Pick a look in the chat first.');
      expect(screen.queryByRole('button', { name: /See your book|Write the pages/ })).toBeNull();
      expect(words()).not.toMatch(MONEY);
    });

    it('the last redraw of several pages failed and nothing changed: one button draws them again', () => {
      const failed: Edit = (d) => [2, 5].forEach((i) => void (d.pages[i].render = { ...d.pages[i].render, status: 'failed', error: 'The drawing timed out.' }));
      const doc = twelve(true, failed);
      const studio = dollarStudio(doc);
      render(<PagesTab studio={studio} doc={doc} />);
      const button = within(header()).getByRole('button', { name: 'Redraw 2 pages' });
      const quote = quoteRenderPages(doc, { byok: true, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, holdBack: {} });
      expect(quote.pageIds).toEqual(['pg_3', 'pg_6']);
      expect(document.getElementById('pages-draw-all-price')).toHaveTextContent(formatUsd(quote.usd));
      fireEvent.click(button);
      expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', quotedUsd: quote.usd });
    });
  });

  it('the select box sits over the art corner, beside the art and never inside its tap, on large and compact cards', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].render.asset = asset('u/proj/pages/p1.png', { w: 1024, h: 1024 });
    });
    const studio = makeStudio(doc);
    render(<PagesTab studio={studio} doc={doc} />);
    for (const size of ['Large', 'Compact']) {
      fireEvent.click(screen.getByRole('radio', { name: size }));
      const c1 = card(1);
      const box = within(c1).getByRole('checkbox', { name: 'Select page 1' });
      const art = within(c1).getByTestId('page-art');
      expect(art.contains(box)).toBe(false);
      expect(art.parentElement!.contains(box)).toBe(true);
      const label = within(c1).getByTestId('page-select');
      expect(label.className).toContain('absolute');
      expect(label.className).toContain('coarse:after:h-[var(--ds-density-touch)]');
      // Quiet until it is wanted: shown on hover and focus, and on every card while any page is selected.
      expect(label.className).toContain('focus-within:opacity-100');
      expect(label.className).toContain('opacity-0');
      // The wrong-shape note keeps the other corner, clear of the box.
      expect(within(c1).getByText(/book is/).closest('span.pointer-events-none')!.className).toContain('left-1.5');
    }
    const c1 = card(1);
    fireEvent.click(within(c1).getByRole('checkbox', { name: 'Select page 1' }));
    expect(studio.openPage).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: 'Selected pages' })).toHaveTextContent('1 page selected');
    for (const label of screen.getAllByTestId('page-select')) expect(label.className).not.toMatch(/(^| )opacity-0/);
    // On touch there is no hover: the menu starts the selection.
    expect(menuRow(2, 'Select this page')).toBeInTheDocument();
  });

  it('compact cards: an overline title read as "Page n", then Open and ⋯', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    const c1 = card(1);
    // The title is the overline recipe; it reads "Page 1" and shows "P1" where the card has no room for more.
    const title = within(c1).getByRole('heading', { name: 'Page 1' });
    expect(title.className).toContain('uppercase');
    expect(within(c1).getByTestId('page-short-title')).toHaveTextContent(/^P1$/);
    expect(within(c1).getByTestId('page-short-title')).toHaveAttribute('aria-hidden', 'true');
    expect(within(c1.querySelector('header')!).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Open page 1', 'Page 1 actions']);
  });

  it('a card shows at most one action with a price, and a drawn page none: the rest is in its menu', () => {
    const studio = dollarStudio(makeSampleDoc((d) => (d.planStatus = 'approved')));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const buttons = (n: number) => within(card(n)).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(buttons(1)).toEqual(['Open page 1', 'Page 1 actions']);
    expect(buttons(2)).toEqual(['Open page 2', 'Page 2 actions', 'Draw page 2']);
    expect(buttons(3)).toEqual(['Open page 3', 'Page 3 actions']);
    // A page that changed has its one price in the tray above the grid.
    expect(buttons(5)).toEqual(['Open page 5', 'Page 5 actions']);
    expect(buttons(6)).toEqual(['Details', 'Open page 6', 'Page 6 actions', 'Try again page 6']);
    fireEvent.click(within(card(1)).getByRole('button', { name: 'Page 1 actions' }));
    const rows = within(screen.getByRole('menu', { name: 'Page 1 actions' })).getAllByRole('menuitem').map((el) => el.textContent);
    for (const row of ['Open page', 'Redraw (new take)', 'Change a panel', 'Make panels editable', 'Show the script', 'Check continuity', 'Select this page', 'Duplicate', 'Delete page']) {
      expect(rows.some((r) => r?.startsWith(row))).toBe(true);
    }
    // A row that spends says its price; the card's own rows are free and say so or say nothing.
    expect(rows.filter((r) => r?.includes('$'))).toEqual([expect.stringMatching(/^Redraw \(new take\)/)]);
  });

  it('in the studio strip the tools stand in its row, and an approval there leaves nothing else to draw beside it', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const open = dollarStudio(makeSampleDoc((d) => (d.planStatus = 'approved')));
    const { unmount } = render(<PagesTab studio={open} doc={open.doc!} toolsHost={host} />);
    const draw = within(host).getByRole('button', { name: 'Draw 3 pages' });
    // The strip steps its own Next aside for this one (stage/StageStrip.tsx).
    expect(draw).toHaveAttribute('data-draws-next');
    expect(host).toHaveTextContent(/≈ \$\d/);
    expect(document.querySelector('[data-pages-header="inline"]')).toBeNull();
    unmount();
    const waiting = dollarStudio(gatedDoc(gateFor({ type: 'render_sheets' })));
    render(<PagesTab studio={waiting} doc={waiting.doc!} toolsHost={host} />);
    expect(within(host).queryByRole('button', { name: DRAW_ALL })).toBeNull();
    expect(host.textContent).not.toMatch(/\$/);
    expect(within(host).getByRole('radio', { name: 'Compact' })).toBeInTheDocument();
    host.remove();
  });

  it('while the comic’s offer waits, or its run draws the pages, the header says so and offers no draw-all of its own', () => {
    const step = { id: 's1', kind: 'pages' as const, label: 'Draw 3 pages', count: 3, usd: 0.2, status: 'todo' as const };
    const withPlan = (status: WorkPlan['status'], kind: 'pages' | 'sheets' = 'pages', atRest = false) =>
      dollarStudio(makeSampleDoc((d) => {
        d.planStatus = 'approved';
        d.workPlan = { id: 'wp_1', kind: 'run', status, createdAt: SAMPLE_NOW, steps: [{ ...step, kind }] };
        if (atRest) for (const r of [...d.pages.map((p) => p.render), ...d.cast.map((c) => c.sheet)]) if (r.status === 'queued' || r.status === 'rendering') r.status = 'none';
      }));
    const show = (studio: StudioController) => <PagesTab studio={studio} doc={studio.doc!} />;
    // A picture is on its way: the card has no Approve yet, and the board says so in the card's words.
    const view = render(show(withPlan('proposed')));
    expect(header()).toHaveTextContent('A picture is being drawn right now. You can approve the rest as soon as it is done.');
    expect(within(header()).queryByRole('button', { name: 'See your book' })).toBeNull();
    const proposed = withPlan('proposed', 'pages', true);
    view.rerender(show(proposed));
    expect(header()).toHaveTextContent('Your Book card has the price. Approve it in the chat.');
    fireEvent.click(within(header()).getByRole('button', { name: 'See your book' }));
    expect(proposed.runClientAction).toHaveBeenCalledWith({ type: 'show_book' });
    // Approving the plan of pages alone is no second Approve beside the card.
    expect(within(header()).queryByRole('button', { name: /Approve plan only/ })).toBeNull();
    expect(within(header()).queryByRole('button', { name: DRAW_ALL })).toBeNull();
    expect(header()).not.toHaveTextContent(/\$/);
    // Nothing on the board has a price of its own: not one page, not the cover.
    expect(cardPrices()).toEqual([]);
    expect(document.body.textContent).not.toMatch(/\$/);
    view.rerender(show(withPlan('paused')));
    expect(header()).toHaveTextContent('Resume or end it in the chat.');
    view.rerender(show(withPlan('running')));
    expect(within(header()).queryByRole('button', { name: DRAW_ALL })).toBeNull();
    // An offer waits for its answer whatever it draws: one thing for sale at a time.
    view.rerender(show(withPlan('proposed', 'sheets')));
    expect(within(header()).queryByRole('button', { name: DRAW_ALL })).toBeNull();
    // A run that draws no pages, and a plan that is over, leave the draw-all to the person.
    view.rerender(show(withPlan('running', 'sheets')));
    expect(isPrimary(within(header()).getByRole('button', { name: DRAW_ALL }))).toBe(false);
    expect(cardPrices()).toEqual(['price-cover', 'price-pg_2', 'price-pg_6']);
    view.rerender(show(withPlan('declined')));
    expect(isPrimary(within(header()).getByRole('button', { name: DRAW_ALL }))).toBe(true);
    expect(header()).not.toHaveTextContent('Your Book card');
  });

  it('the Book section toggles free software pages with an undo', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const book = screen.getByRole('region', { name: 'Book pages' });
    expect(book).toHaveTextContent('Free, made by the editor');
    fireEvent.click(within(book).getByRole('switch', { name: 'Title page' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'book', patch: { titlePage: true } }], { label: 'Change book pages' });
    fireEvent.click(within(book).getByRole('switch', { name: 'Back cover' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'book', patch: { backCover: 'auto' } }], { label: 'Change book pages' });
  });

  it('the Book section holds the page numbers, the maker’s name, the last page’s words and No cover', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const book = screen.getByRole('region', { name: 'Book pages' });
    const sent = (patch: object) => expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'book', patch }], { label: 'Change book pages' });
    fireEvent.click(within(book).getByRole('switch', { name: 'Page numbers' }));
    sent({ pageNumbers: true });
    fireEvent.click(within(book).getByRole('switch', { name: 'No cover' }));
    sent({ cover: 'none' });
    fireEvent.click(within(book).getByRole('radio', { name: 'To be continued' }));
    sent({ closing: 'to_be_continued' });
    const name = within(book).getByLabelText('Your name');
    fireEvent.change(name, { target: { value: '  Mina   Vale ' } });
    fireEvent.blur(name);
    sent({ author: 'Mina Vale' });
    expect(within(book).queryByText(/A shared link does not show it/)).toBeNull();
  });

  it('a child reads what a shared link does with a name', () => {
    const doc = makeSampleDoc();
    render(<PagesTab studio={makeStudio(doc, { caps: { ...DEFAULT_CAPS, youngCreator: true } })} doc={doc} />);
    expect(screen.getByLabelText('Your name')).toHaveAccessibleDescription('First name or a pen name. It prints in your book. A shared link does not show it.');
  });

  it('offers nothing to draw once every page is drawn (Read is in the studio header)', () => {
    const studio = makeStudio(
      makeSampleDoc((d) => {
        d.planStatus = 'approved';
        d.pages = d.pages.slice(0, 1);
      })
    );
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(screen.queryByRole('button', { name: DRAW_ALL })).toBeNull();
    expect(document.getElementById('pages-draw-all-price')).toBeNull();
  });

  it('offers to write the pages when there are none, with its price on the button, and sends the price it showed', () => {
    const studio = dollarStudio(makeSampleDoc((d) => ((d.pages = []), (d.planStatus = 'none'))));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const write = screen.getByRole('button', { name: /^Write the pages · .*\$\d/ });
    fireEvent.click(write);
    expect(studio.act).toHaveBeenCalledWith({ type: 'plan_pages', quotedUsd: expect.any(Number) });
    expect(document.querySelector('[data-empty-art="pages"]')).not.toBeNull();
  });

  it('while the Book card waits, an empty Pages tab points at it and has no price of its own', () => {
    const studio = dollarStudio(
      makeSampleDoc((d) => {
        d.pages = [];
        d.planStatus = 'none';
        d.workPlan = { id: 'wp_1', kind: 'book', status: 'proposed', createdAt: SAMPLE_NOW, steps: [{ id: 's0', kind: 'plan', label: 'Write the story', count: 4, usd: 0.02, status: 'todo' }, { id: 's1', kind: 'pages', label: 'Draw 4 pages', count: 4, usd: 0.3, status: 'todo' }] };
      })
    );
    const { container } = render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(screen.queryByRole('button', { name: /Write the pages/ })).toBeNull();
    expect(container.textContent).not.toMatch(/\$/);
    fireEvent.click(screen.getByRole('button', { name: 'See your book' }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'show_book' });
  });
});
