// Pages tab (models.md §4.2, §5.1 acceptance): one row per drawn target with spend, versions, model and size,
// quiet badges for mixed sizes / older models, and a redraw quote on the locked model — no request of its own.

import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

const getMock = vi.hoisted(() => vi.fn());
vi.mock('../../../services/apiClient', () => ({ get: getMock }));

import { getImageModel, imageJobUsd, QC_USD_PER_PAGE } from '../../../shared/comic/models';
import { redrawQuote } from '../../../shared/comic/modelLock';
import { byTarget } from '../../../shared/comic/modelInsights';
import { LAKE_MODEL, makeLakeComic } from '../../../shared/comic/__fixtures__/lakeComic';
import { DOLLAR_CONTEXT } from '../../../services/costDisplay';
import { costFormat } from '../conversation/cost';
import { insightsMoney } from './insightsModel';
import { PagesTab, insightsPriceBook } from './PagesTab';

const dollars = insightsMoney(costFormat(DOLLAR_CONTEXT));
const governed = insightsMoney(costFormat({ governed: true, pctPerUsd: 20 }));
const row = (label: string) => screen.getByRole('listitem', { name: label });

describe('Pages tab', () => {
  it('acceptance: page 1 at 2K, pages 2–5 at 1K; spend, versions, model and size per row; no request', () => {
    render(<PagesTab doc={makeLakeComic()} money={dollars} byok />);
    const rows = within(screen.getByRole('list', { name: 'Spend per page' })).getAllByRole('listitem');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['Cover', 'Page 1', 'Page 2', 'Page 3', 'Page 4', 'Page 5', 'THE BABY sheet', 'DUCKLINGS sheet', 'FROG sheet', 'BUNNY sheet']);
    expect(within(row('Page 1')).getByText('2K')).toBeInTheDocument();
    for (const n of [2, 3, 4, 5]) {
      expect(within(row(`Page ${n}`)).getByText('1K')).toBeInTheDocument();
      expect(within(row(`Page ${n}`)).queryByText('2K')).toBeNull();
    }
    expect(row('Page 1')).toHaveTextContent('Nano Banana 2.1 · 1856×2304 (4:5) · 2 versions');
    expect(row('Page 1')).toHaveTextContent('$0.1277 spent'); // two renders + two QC passes, from the ledger
    expect(getMock).not.toHaveBeenCalled();
  });

  it('a redraw is quoted on the locked model from the registry list, never under this comic’s observed cost', () => {
    const dearer = makeLakeComic((d) => d.spend.entries.forEach((e) => (e.usd *= 1.2)));
    const { unmount } = render(<PagesTab doc={dearer} money={dollars} byok />);
    // Page 2 is 1K: an observed median of $0.0563 (n = 4) beats the $0.0496 list with thinking and references → $0.0563 + QC.
    expect(QC_USD_PER_PAGE).toBe(0.003);
    expect(row('Page 2')).toHaveTextContent('Redraw now on Nano Banana 2.1: ≈$0.0593');
    unmount();
    // The lake pages' own median, $0.047, is under the list, so the list with its references is quoted: $0.0496 + QC.
    render(<PagesTab doc={makeLakeComic()} money={dollars} byok />);
    expect(row('Page 2')).toHaveTextContent('Redraw now on Nano Banana 2.1: ≈$0.0526');
    const spec = getImageModel(LAKE_MODEL)!;
    expect(document.body).toHaveTextContent(`from our price list, ${spec.factsAsOf}`);
    // Standard draws sheets at 2K whatever size is asked: no sheet calls at 2K → the list price.
    const book = insightsPriceBook(makeLakeComic((d) => { d.settings.quality = 'standard'; }), null);
    expect(book.unit(LAKE_MODEL, '1K', 'sheet')).toEqual({ usd: imageJobUsd(spec, '2K', 'sheet'), basis: 'registry' });
  });

  it('a redraw is priced at the size this comic’s tier draws now, not the size the old image was drawn at', () => {
    // Draft draws at 1K: page 1 (drawn at 2K) redraws at 1K like the others.
    render(<PagesTab doc={makeLakeComic()} money={dollars} byok />);
    expect(row('Page 1')).toHaveTextContent('Redraw now on Nano Banana 2.1: ≈$0.0526');
    expect(within(row('Page 1')).getByText('2K')).toBeInTheDocument(); // the badge still says how it was drawn
  });

  it('pages drawn at 1K under a tier raised to Standard are quoted at 2K, matching redrawQuote', () => {
    const doc = makeLakeComic((d) => {
      d.settings.quality = 'standard';
    });
    render(<PagesTab doc={doc} money={dollars} byok />);
    // 2K pages: the $0.0664 list with thinking and references is above the observed median $0.06 (n = 6) → $0.0664 + QC $0.003.
    expect(row('Page 2')).toHaveTextContent('Redraw now on Nano Banana 2.1: ≈$0.0694');
    const book = insightsPriceBook(doc, null);
    const pages = byTarget(doc, book).filter((r) => r.target.kind === 'page');
    const quoted = redrawQuote(doc, LAKE_MODEL, 'pages_cover', book, true).lines.find((l) => l.label === 'Pages')!.usd!;
    expect(pages.reduce((s, r) => s + (r.redrawUsd ?? 0), 0)).toBeCloseTo(quoted, 4);
  });

  it('an older-model page and mixed sizes get quiet badges; held catalog rows price the redraw', () => {
    const doc = makeLakeComic((d) => {
      d.pages[2].render.asset!.model = 'nano-banana-pro';
    });
    const rows = [{ id: LAKE_MODEL, price: { '1K': { usd: 0.05, basis: 'openrouter_endpoint' } }, fetchedAt: { catalog: '2026-10-29T10:00:00Z' } }] as never;
    render(<PagesTab doc={doc} money={dollars} byok rows={rows} />);
    expect(within(row('Page 3')).getByText('older model')).toBeInTheDocument();
    expect(document.body).toHaveTextContent(/OpenRouter, (Oct 29, )?\d\d:00/);
  });

  it('the redraw source names OpenRouter only for a live price; a registry fallback is the dated list; a failed refresh says so', () => {
    const spec = getImageModel(LAKE_MODEL)!;
    const registryRow = [{ id: LAKE_MODEL, price: { '1K': { usd: 0.0336, basis: 'registry', note: `from our price list, ${spec.factsAsOf}` } }, fetchedAt: { catalog: '2026-10-29T10:00:00Z' }, stale: false }] as never;
    const { unmount } = render(<PagesTab doc={makeLakeComic()} money={dollars} byok rows={registryRow} />);
    expect(document.body).not.toHaveTextContent('OpenRouter');
    expect(document.body).toHaveTextContent(`from our price list, ${spec.factsAsOf}`);
    unmount();
    const staleRow = [{ id: LAKE_MODEL, price: { '1K': { usd: 0.05, basis: 'openrouter_endpoint' } }, fetchedAt: { catalog: '2026-10-29T10:00:00Z' }, stale: true }] as never;
    render(<PagesTab doc={makeLakeComic()} money={dollars} byok rows={staleRow} />);
    expect(document.body).toHaveTextContent(/as of (Oct 29, )?\d\d:00 · couldn't refresh/);
    expect(document.body).not.toHaveTextContent(/OpenRouter, /);
  });

  it('governed viewers never see dollars; platform redraws carry the markup into the share', () => {
    const doc = makeLakeComic((d) => {
      d.spend.entries = d.spend.entries.map((e) => ({ ...e, byok: false }));
    });
    const { container } = render(<PagesTab doc={doc} money={governed} byok={false} />);
    expect(container.textContent).not.toMatch(/\$/);
    expect(row('Page 2')).toHaveTextContent(/Redraw now on Nano Banana 2\.1: (≈[\d.]+%|<0\.1%) of your usage/);
  });

  // Two columns from the named `medium` screen (600 px): arbitrary `min-[…]:` screens throw in this Tailwind config
  // (tailwind.config.cjs screens note; layoutLint.test.ts rule 2). models.md §4.7 said 480 px; the lead accepted the
  // 600 px step (docs/features/comic-studio-v4.md §5): rows stay stacked from 480 to 599 px, the safe direction.
  it('rows stack below the medium screen (one column) and long words wrap', () => {
    render(<PagesTab doc={makeLakeComic()} money={dollars} byok />);
    for (const li of within(screen.getByRole('list', { name: 'Spend per page' })).getAllByRole('listitem')) {
      expect(li.className).toContain('medium:grid-cols-');
      expect(li.className).not.toMatch(/(?:min|max)-\[/);
      expect(li.className).not.toMatch(/(^|\s)grid-cols-/);
    }
  });
});
