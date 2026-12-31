// quick2 Q-PROG: a run of several pages reads as ONE compact progress card in the chat, not one loading tile per page.
// "Drawing pages · 3 of 8", a thin determinate bar, the page drawing now, and one strip of small thumbnails that fill in
// as pages finish; a failure is one quiet line in the same card; per-page rows wait behind "Details"; a finished run
// is one line ("8 pages drawn · View") with nothing left moving. A finished card always has one page picked, with that
// page's own line and next step under the pictures (PageStepRow), all of it free. Everything is read from the stored doc, so a remount
// (the studio reloading the doc) shows the same card.
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import type { AssetRef, Card, ComicDoc, Msg, NextStep, Page, QcReport, RenderState } from '../../../../shared/comic/doc';
import type { CardSettle } from '../../../../shared/comic/settle';
import { jobModel } from '../../board/boardModel';
import { registerStudioRefresh } from '../../board/ui';
import type { ComicStudioController } from '../../useStudio';
import { CardRenderer } from './CardRenderer';
import { resetRendersDetails, retryAllFailed } from './RendersCard';
import { TILE_CLOCK_MS } from './renderTile';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../testing/fixtures';

const T0 = 1_780_000_000_000;

type Phase = 'drawn' | 'drawing' | 'queued' | 'failed' | 'none';

const stored = (name: string): AssetRef => ({
  path: `u/x/p/${name}.png`,
  w: 1536,
  h: 1920,
  source: 'generated',
  at: T0,
  variants: [
    { path: `u/x/p/${name}_w480.webp`, w: 480, h: 600 },
    { path: `u/x/p/${name}_w1080.webp`, w: 1080, h: 1350 }
  ]
});

const renderOf = (phase: Phase, id: string, since = T0): RenderState => {
  switch (phase) {
    case 'drawn':
      return { status: 'ready', history: [], asset: stored(id), updatedAt: T0 - 60_000 };
    case 'drawing':
      return { status: 'rendering', history: [], updatedAt: since };
    case 'queued':
      return { status: 'queued', history: [], updatedAt: since };
    case 'failed':
      return { status: 'failed', history: [], error: 'Provider said 429: rate limited', updatedAt: T0 - 30_000 };
    default:
      return { status: 'none', history: [] };
  }
};

/** The sample comic stretched to `phases.length` pages, each in its phase. */
const runDoc = (phases: Phase[]): ComicDoc => {
  const base = makeSampleDoc();
  const template = base.pages[0];
  const pages: Page[] = phases.map((phase, i) => ({ ...template, id: `pg_${i + 1}`, n: i + 1, render: renderOf(phase, `pg_${i + 1}`) }));
  return { ...base, pages };
};

const runCard = (doc: ComicDoc, label = 'Drawing pages 1–8'): Card => ({ type: 'renders', id: 'card_run', label, targets: doc.pages.map((p) => ({ kind: 'page' as const, id: p.id })) });

/** The signer's contract: a width picks the smallest stored variant (≤ 480w for a chat thumbnail). */
const urlFor = (asset?: AssetRef | string | null, opts?: { width?: number }) => {
  if (!asset) return undefined;
  if (typeof asset === 'string') return `https://cdn.test/${asset}`;
  const small = opts?.width && asset.variants?.length ? asset.variants[0].path : asset.path;
  return `https://cdn.test/${small}`;
};

const MID: Phase[] = ['drawn', 'drawn', 'drawn', 'drawing', 'drawing', 'queued', 'queued', 'queued'];

const show = (doc: ComicDoc, card: Card = runCard(doc), extra: Partial<ComicStudioController> = {}) => {
  const studio = makeFakeStudio({ doc, urlFor, ...extra });
  const utils = render(<CardRenderer card={card} studio={studio} />);
  return { studio, ...utils };
};

beforeEach(() => {
  resetRendersDetails();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(T0 + 12_000);
  showDollarPrices();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetUsageStatus();
});

/** The run's message is in the chat, so the line above the message box counts it (runNews.ts). */
const inChat = (doc: ComicDoc, card: Card = runCard(doc)): ComicDoc => ({ ...doc, conversation: [...doc.conversation, { id: 'm_run', role: 'assistant', text: 'Drawing your pages.', at: T0, cards: [card] }] });

describe('several pages drawing at once', () => {
  it('counted above the message box: the headline names the pages and has no number of its own, and the bar says it aloud', () => {
    const doc = inChat(runDoc(MID));
    const { container } = show(doc);
    const headline = container.querySelector('[data-progress-headline]')!;
    expect(headline).toHaveTextContent(/^Drawing pages 4 and 5 · 12s$/);
    expect(headline).toHaveAttribute('title', 'Drawing pages 4 and 5 · 12s');
    expect(container.querySelectorAll('[role=progressbar]')).toHaveLength(1);
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuetext', '3 of 8 drawn');
    // Its name stays while the pages change.
    expect(bar).toHaveAccessibleName('Drawing pages');
  });

  it('counted, before the first page starts; with a look; and an older run beside a newer one', () => {
    const waiting = show(inChat(runDoc(['queued', 'queued', 'queued'])));
    expect(waiting.container.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing pages · waiting to start$/);
    waiting.unmount();

    const looks = makeSampleDoc(); // opt_a drawn, opt_b drawing, opt_c failed
    const card: Card = { type: 'renders', id: 'card_styles', label: 'Drawing 3 looks', targets: looks.style.options.map((o) => ({ kind: 'style_option' as const, id: o.id })) };
    const styles = show(inChat(looks, card), card);
    expect(styles.container.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing looks · Pastel/);
    styles.unmount();

    // The line counts the newest run alone: the older card still says its own.
    const both = runDoc(MID);
    const old: Card = { ...(runCard(both) as Extract<Card, { type: 'renders' }>), id: 'card_old', targets: both.pages.slice(0, 5).map((p) => ({ kind: 'page' as const, id: p.id })) };
    const older = show(inChat(inChat(both, old)), old);
    expect(older.container.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing pages · 3 of 5 · pages 4 and 5/);
  });

  it('eight pages in flight render ONE compact card, not eight loading tiles', () => {
    const doc = runDoc(MID);
    const { container } = show(doc);
    const cards = container.querySelectorAll('[data-renders-progress]');
    expect(cards).toHaveLength(1);
    const card = cards[0] as HTMLElement;
    // One line says where the run is: what, how far, and the page drawing now.
    expect(card.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing pages · 3 of 8 · pages 4 and 5 · 12s$/);
    // One thin determinate bar.
    const bar = within(card).getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '3');
    expect(bar).toHaveAttribute('aria-valuemax', '8');
    expect(bar).toHaveAccessibleName(/Drawing pages/);
    expect(container.querySelectorAll('[role=progressbar]')).toHaveLength(1);
    // No per-page loading tiles: no shimmer, no "Drawing…" / "Queued" pills, no sweeping bars, no time lines per tile.
    expect(container.querySelector('.studio-shimmer')).toBeNull();
    expect(container.querySelector('[data-progress-bar]')).toBeNull();
    expect(container.querySelector('[data-tile-progress]')).toBeNull();
    expect(screen.queryByText('Drawing…')).toBeNull();
    expect(screen.queryByText('Queued')).toBeNull();
    // At most one live pulse in the view.
    expect(container.querySelectorAll('.ds-live-dot').length).toBeLessThanOrEqual(1);
    // One strip of small thumbnails in a single row that scrolls, never a grid that wraps.
    const strip = within(card).getByRole('list', { name: 'Pages in this run' });
    expect(within(strip).getAllByRole('listitem')).toHaveLength(8);
    expect(strip.className).toMatch(/\bflex-nowrap\b/);
    expect(strip.className).toMatch(/\boverflow-x-auto\b/);
    expect(strip.className).not.toMatch(/\bgrid\b/);
    // The three drawn pages fill in as small (480w) lazy pictures; the rest are still placeholders.
    const imgs = [...strip.querySelectorAll('img')];
    expect(imgs).toHaveLength(3);
    for (const img of imgs) {
      expect(img.getAttribute('src')).toMatch(/_w480\.webp$/);
      expect(img).toHaveAttribute('loading', 'lazy');
    }
  });

  it('per-page rows wait behind Details (collapsed by default)', () => {
    const doc = runDoc(MID);
    show(doc);
    expect(screen.queryByRole('list', { name: 'Each page' })).toBeNull();
    const details = screen.getByRole('button', { name: /Details/ });
    expect(details).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(details);
    expect(details).toHaveAttribute('aria-expanded', 'true');
    const rows = within(screen.getByRole('list', { name: 'Each page' })).getAllByRole('listitem');
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent('Page 1');
    expect(rows[0]).toHaveTextContent('Drawn');
    expect(rows[3]).toHaveTextContent('Drawing');
    expect(rows[3]).toHaveTextContent('12s · usually ~25s');
    expect(rows[5]).toHaveTextContent('Waiting');
    // The model is named once, on the first page drawing.
    expect(screen.getAllByText(new RegExp(jobModel(doc, 'page').nickname))).toHaveLength(1);
  });

  it('a drawn thumbnail opens its page', () => {
    const doc = runDoc(MID);
    const { studio } = show(doc);
    fireEvent.click(screen.getByRole('button', { name: 'Open page 2' }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
  });

  it('one clock for the card: it ticks without the network and stops once nothing draws', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const doc = runDoc(MID);
    const { container, rerender, studio } = show(doc);
    act(() => void vi.advanceTimersByTime(5 * TILE_CLOCK_MS));
    expect(container.querySelector('[data-progress-headline]')).toHaveTextContent('· 17s');
    const done = runDoc(MID.map(() => 'drawn'));
    rerender(<CardRenderer card={runCard(done)} studio={{ ...studio, doc: done } as ComicStudioController} />);
    expect(vi.getTimerCount()).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a page far past its usual time says so once, with a free Check again', () => {
    const refresh = vi.fn();
    const off = registerStudioRefresh(refresh);
    try {
      const doc = runDoc(['drawn', 'drawing', 'queued']);
      vi.setSystemTime(T0 + 251_000);
      const intervals = vi.spyOn(globalThis, 'setInterval');
      const { container } = show(doc);
      expect(screen.getByText(/Page 2 is taking much longer than usual/)).toBeInTheDocument();
      expect(container.querySelector('.ds-live-dot')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
      expect(refresh).toHaveBeenCalledTimes(1);
      // The clock stays stopped: a stuck run never ticks (and Check again is a tap, never a timer).
      expect(intervals).not.toHaveBeenCalled();
    } finally {
      off();
    }
  });

  it('a lead page that passes its stuck time between two ticks still says so, and the other pages keep their clocks', () => {
    const refresh = vi.fn();
    const off = registerStudioRefresh(refresh);
    try {
      // Page 2 has drawn since T0 (usually ~25 s: stuck past 250 s); the clock's last tick lands right on the line.
      vi.setSystemTime(T0 + 245_000);
      const doc = runDoc(['drawn', 'drawing', 'queued']);
      const { container, rerender, studio } = show(doc);
      act(() => void vi.advanceTimersByTime(5 * TILE_CLOCK_MS));
      expect(container.querySelector('[data-renders-stuck]')).toBeNull();
      // 400 ms later, before the next tick, page 3 starts: a doc update re-renders the card.
      vi.setSystemTime(T0 + 250_400);
      const next = runDoc(['drawn', 'drawing', 'drawing']);
      next.pages[2] = { ...next.pages[2], render: { status: 'rendering', history: [], updatedAt: T0 + 250_400 } };
      rerender(<CardRenderer card={runCard(next)} studio={{ ...studio, doc: next } as ComicStudioController} />);
      expect(container.querySelector('[data-renders-stuck]')).toHaveTextContent('Page 2 is taking much longer than usual');
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
      expect(refresh).toHaveBeenCalledTimes(1);
      // Page 3 still draws normally: the clock keeps running for it, and its time in Details moves on.
      fireEvent.click(screen.getByRole('button', { name: /Details/ }));
      const row3 = () => within(screen.getByRole('list', { name: 'Each page' })).getAllByRole('listitem')[2];
      expect(row3()).toHaveTextContent(/Drawing · 0s/);
      act(() => void vi.advanceTimersByTime(5 * TILE_CLOCK_MS));
      expect(row3()).toHaveTextContent(/Drawing · [4-5]s/);
      expect(container.querySelector('[data-renders-stuck]')).not.toBeNull();
      expect(container.querySelectorAll('.ds-live-dot').length).toBeLessThanOrEqual(1);
      // Once page 3 lands too, nothing ticks: the clock stops.
      const landed = runDoc(['drawn', 'drawing', 'drawn']);
      rerender(<CardRenderer card={runCard(landed)} studio={{ ...studio, doc: landed } as ComicStudioController} />);
      // One-off UI timeouts run out within a few seconds; the clock's interval would still be counted after them.
      act(() => void vi.advanceTimersByTime(5 * TILE_CLOCK_MS));
      expect(vi.getTimerCount()).toBe(0);
      expect(container.querySelector('[data-renders-stuck]')).not.toBeNull();
    } finally {
      off();
    }
  });

  it('a run whose pages all wait for an image slot reads as waiting, never as finished', () => {
    const doc = runDoc(Array.from({ length: 8 }, (): Phase => 'queued'));
    const { container } = show(doc);
    const card = container.querySelector('[data-renders-progress]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing pages · 0 of 8 · waiting to start$/);
    expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    expect(container.querySelector('[data-renders-done]')).toBeNull();
  });

  it('one page waiting for a slot reads "Drawing page 2 · waiting to start"', () => {
    const doc = runDoc(['drawn', 'queued']);
    const card: Card = { type: 'renders', id: 'card_one', label: 'Drawing page 2', targets: [{ kind: 'page', id: 'pg_2' }] };
    const { container } = show(doc, card);
    expect(container.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing page 2 · waiting to start$/);
    expect(container.querySelector('[data-renders-done]')).toBeNull();
  });
});

describe('when the run finishes', () => {
  it('the card settles to its row of pages, with no line, no View and no spinner left', () => {
    const doc = runDoc(MID);
    const { container, rerender, studio } = show(doc);
    expect(container.querySelector('[data-renders-progress]')).not.toBeNull();
    const done = runDoc(MID.map(() => 'drawn'));
    const doneStudio = { ...studio, doc: done } as ComicStudioController;
    rerender(<CardRenderer card={runCard(done)} studio={doneStudio} />);
    expect(container.querySelector('[data-renders-progress]')).toBeNull();
    expect(container.querySelector('[data-renders-done]')).toBeNull();
    expect(screen.queryByRole('button', { name: /View/ })).toBeNull();
    expect(container.querySelector('[role=progressbar]')).toBeNull();
    expect(container.querySelector('.ds-live-dot')).toBeNull();
    expect(container.querySelector('.animate-spin')).toBeNull();
    expect(container.querySelector('.studio-shimmer')).toBeNull();
    // Each page once, a tap away from the board.
    expect(container.querySelectorAll('img')).toHaveLength(8);
    fireEvent.click(screen.getByRole('radio', { name: 'Page 1' }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_1');
  });

  it('a run that was stopped says how many were drawn', () => {
    const doc = runDoc(['drawn', 'drawn', 'drawn', 'drawn', 'drawn', 'drawn', 'none', 'none']);
    const { container } = show(doc);
    expect(container.querySelector('[data-renders-done]')).toHaveTextContent(/^6 of 8 pages drawn · 2 not drawn\s*View/);
    // Details names which two.
    fireEvent.click(screen.getByRole('button', { name: /Details/ }));
    const rows = within(screen.getByRole('list', { name: 'Each page' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual(['Page 7 · Not drawn', 'Page 8 · Not drawn']);
  });

  it('a run stopped before anything drew says it once, with nothing to View', () => {
    const doc = runDoc(['none', 'none', 'none']);
    const { container } = show(doc);
    const line = container.querySelector('[data-renders-done]') as HTMLElement;
    expect(line.textContent).toBe('3 pages not drawn');
    expect(within(line).queryByRole('button')).toBeNull();
    expect(container.querySelector('.lucide-check')).toBeNull();
  });

  it('a take the content check blocked is withheld, never counted as drawn', () => {
    const doc = runDoc(['drawn', 'drawn']);
    const blocked = doc.pages[1].render;
    doc.pages[1] = { ...doc.pages[1], render: { ...blocked, asset: { ...blocked.asset!, safety: { assessed: 'X', quarantined: true, at: T0 } } } };
    const { container } = show(doc);
    const line = container.querySelector('[data-renders-done]') as HTMLElement;
    expect(line).toHaveTextContent(/^1 of 2 pages drawn · 1 withheld\s*View/);
    // No success mark: not everything was drawn.
    expect(line.querySelector('.lucide-check')).toBeNull();
    fireEvent.click(within(line).getByRole('button', { name: /Details/ }));
    const rows = within(screen.getByRole('list', { name: 'Each page' })).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(/^Page 2 · Withheld \(didn’t pass the content check\)$/);
  });

  it('one page withheld says so and why', () => {
    const doc = runDoc(['drawn', 'drawn']);
    const blocked = doc.pages[1].render;
    doc.pages[1] = { ...doc.pages[1], render: { ...blocked, asset: { ...blocked.asset!, safety: { assessed: 'X', at: T0 } } } };
    const card: Card = { type: 'renders', id: 'card_one', label: 'Drawing page 2', targets: [{ kind: 'page', id: 'pg_2' }] };
    const { container } = show(doc, card);
    expect(container.querySelector('[data-renders-done]')).toHaveTextContent(/^Page 2 was withheld · didn’t pass the content check\s*View/);
    expect(container.querySelector('.lucide-check')).toBeNull();
  });

  it('a stopped redraw counts only the pages this run drew; the rest show earlier pictures', () => {
    // The run queued its 8 pages at `since`; 5 landed, then Stop put the earlier pictures back on the other 3.
    const since = T0 - 60_000;
    const doc = runDoc(MID.map(() => 'drawn'));
    doc.pages = doc.pages.map((pg, i) =>
      i < 5 ? pg : { ...pg, render: { ...pg.render, asset: { ...pg.render.asset!, at: since - 3_600_000 }, updatedAt: T0 } }
    );
    const card: Card = { ...runCard(doc), since } as Card;
    const { container, studio } = show(doc, card);
    const line = container.querySelector('[data-renders-done]') as HTMLElement;
    expect(line).toHaveTextContent(/^5 of 8 pages drawn · 3 show earlier pictures\s*View/);
    expect(line.querySelector('.lucide-check')).toBeNull();
    fireEvent.click(within(line).getByRole('button', { name: /Details/ }));
    const rows = within(screen.getByRole('list', { name: 'Each page' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual(['Page 6 · Earlier picture', 'Page 7 · Earlier picture', 'Page 8 · Earlier picture']);
    fireEvent.click(within(line).getByRole('button', { name: /View/ }));
    expect(studio.setTab).toHaveBeenCalledWith('pages');
  });

  it('a take this run drew still counts after an earlier version is put back (Use version)', () => {
    const since = T0 - 60_000;
    const doc = runDoc(['drawn', 'drawn']);
    const pg = doc.pages[1];
    // The run's take moved into history; the current picture is an older one.
    doc.pages[1] = { ...pg, render: { ...pg.render, asset: { ...pg.render.asset!, path: 'u/x/p/old.png', at: since - 1 }, history: [{ ...pg.render.asset! }] } };
    const { container } = show(doc, { ...runCard(doc), since } as Card);
    // Both count as drawn, so the row stands alone (a page that did not would bring the line).
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(container.querySelector('[data-renders-done]')).toBeNull();
  });
});

describe('the result of a run, in the message that says it', () => {
  const at = T0 + 1000;
  const result = (doc: ComicDoc, text: string, over: { card?: Partial<Extract<Card, { type: 'renders' }>>; msg?: Partial<Msg> } = {}) => {
    const card = { ...(runCard(doc) as Extract<Card, { type: 'renders' }>), ...over.card };
    const message: Msg = { id: 'm_run', role: 'assistant', text, at, cards: [card], ...over.msg };
    const full = { ...doc, conversation: [message] };
    const studio = makeFakeStudio({ doc: full, urlFor });
    return { studio, ...render(<CardRenderer card={card} studio={studio} message={message} />) };
  };
  const all = (n: number): Phase[] => Array.from({ length: n }, () => 'drawn' as const);
  const two = [{ pageId: 'pg_2', why: 'layout' as const }];

  it('every page is there: the row of pages is the result, whatever the words say, with no line and no View', () => {
    for (const words of ['All 3 pages are drawn. That cost $0.21.', 'Your comic is finished. It cost $0.21.', 'Your harbour pages, with the fog.']) {
      const { container, unmount } = result(runDoc(all(3)), words);
      expect(container.querySelector('[data-renders-done]')).toBeNull();
      expect(container.querySelectorAll('img')).toHaveLength(3);
      expect(screen.queryByRole('button', { name: /View/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /Details/ })).toBeNull();
      unmount();
    }
  });

  it('a finished book with its cover: the row, and nothing under it but the picked page', () => {
    const doc = runDoc(all(2));
    doc.cover = { ...doc.cover, render: { status: 'ready', history: [], asset: stored('cover'), updatedAt: T0 } };
    const { container } = result(doc, 'Your comic is finished. It cost $0.21.', { card: { targets: [{ kind: 'page', id: 'pg_1' }, { kind: 'page', id: 'pg_2' }, { kind: 'cover' }] } });
    expect(container).not.toHaveTextContent(/pages and the cover drawn|View/);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Open the cover', 'Read from here: page 1']);
  });

  it('a page is missing or held back: the card says how many there are, and View stays', () => {
    const missing = result(runDoc(['drawn', 'drawn', 'none']), 'I drew everything I could.');
    expect(missing.container.querySelector('[data-renders-done]')).toHaveTextContent(/^2 of 3 pages drawn · 1 not drawn\s*View/);
    missing.unmount();
    const doc = runDoc(all(3));
    doc.pages[1].render.asset = { ...doc.pages[1].render.asset!, safety: { assessed: 'X', quarantined: true, at: T0 } };
    const held = result(doc, 'I drew everything I could.');
    expect(held.container.querySelector('[data-renders-done]')).toHaveTextContent(/^2 of 3 pages drawn · 1 withheld\s*View/);
    held.unmount();
    // The words say what failed: View and Details stay under the row.
    const { studio } = result(runDoc(['drawn', 'drawn', 'failed']), 'Pages 1 and 2 are drawn. Page 3 could not be drawn.');
    fireEvent.click(screen.getByRole('button', { name: 'View the pages' }));
    expect(studio.setTab).toHaveBeenCalledWith('pages');
  });

  it('a page to look at carries a mark on its picture, said in its name, is picked first, and a tap opens that page', () => {
    const { container, studio } = result(runDoc(all(3)), 'All 3 pages are drawn. Have a look at page 2.', { card: { attention: two } });
    expect(container.querySelectorAll('[data-attention]')).toHaveLength(1);
    const marked = screen.getByRole('radio', { name: 'Page 2. It came out differently from the plan' });
    expect(marked).toBeChecked();
    fireEvent.click(marked);
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
  });

  it('a marked page drawn again since is not marked any more', () => {
    const doc = runDoc(all(3));
    doc.pages[1] = { ...doc.pages[1], render: { ...doc.pages[1].render, asset: { ...stored('pg_2b'), at: at + 5000 } } };
    const { container } = result(doc, 'All 3 pages are drawn.', { card: { attention: two } });
    expect(container.querySelector('[data-attention]')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Page 2' })).not.toBeChecked();
  });

  it('a mark this build does not know, and one for a page that is gone, are left out', () => {
    const { container } = result(runDoc(all(2)), 'Both pages are drawn.', { card: { attention: [{ pageId: 'pg_1', why: 'later' as never }, { pageId: 'pg_9', why: 'layout' }] } });
    expect(container.querySelector('[data-attention]')).toBeNull();
  });

  it('Try again shows once: on the reply when it has the chip, else on the card', () => {
    const doc = runDoc(['drawn', 'failed']);
    const chip: NextStep = { label: 'Try again', action: { type: 'render_pages', pageIds: ['pg_2'], force: true, quotedUsd: 0.07 } as never, usd: 0.07 };
    const words = 'Page 1 is drawn. Page 2 could not be drawn.';
    const withChip = result(doc, words, { msg: { nextSteps: [chip] } });
    expect(withChip.container.querySelector('[data-renders-failed]')).toBeNull();
    // What failed and why is still one tap away.
    fireEvent.click(screen.getByRole('button', { name: /Details/ }));
    expect(screen.getByRole('list', { name: 'Each page' })).toHaveTextContent(/Page 2/);
    withChip.unmount();
    const without = result(doc, words);
    expect(without.container.querySelector('[data-renders-failed]')).toHaveTextContent(/Page 2 didn’t draw/);
    without.unmount();
    // Once the chat moved on the chip is gone from the screen, so the card offers it.
    const card = runCard(doc) as Extract<Card, { type: 'renders' }>;
    const message: Msg = { id: 'm_run', role: 'assistant', text: words, at, cards: [card], nextSteps: [chip] };
    const later = { ...doc, conversation: [message, { id: 'm_next', role: 'user', text: 'and the end?', at: at + 1 } as Msg] };
    const { container } = render(<CardRenderer card={card} studio={makeFakeStudio({ doc: later, urlFor })} message={message} />);
    expect(container.querySelector('[data-renders-failed]')).not.toBeNull();
  });

  it('one picture alone is shown large, from a small file', () => {
    const { container } = result(runDoc(['drawn']), 'Page 1 is drawn.');
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.sizes).toBe('160px');
    expect(img.src).toContain('_w480.webp');
    expect(screen.queryByRole('button', { name: 'View the pages' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open page 1' })).toBeInTheDocument();
  });
});

// ── The picked page and its one line ─────────────────────────────────────────

describe('one page is always picked, with its own next step', () => {
  const at = T0 + 1000;
  const all = (n: number): Phase[] => Array.from({ length: n }, () => 'drawn' as const);
  type RendersCardData = Extract<Card, { type: 'renders' }>;
  const finished = (doc: ComicDoc, card: Partial<RendersCardData> = {}, extra: Partial<ComicStudioController> = {}) => {
    const data = { ...(runCard(doc) as RendersCardData), ...card };
    const message: Msg = { id: 'm_run', role: 'assistant', text: 'All the pages are drawn.', at, cards: [data] };
    const studio = makeFakeStudio({ doc: { ...doc, conversation: [message] }, urlFor, runClientAction: vi.fn(), runNextStep: vi.fn(async () => undefined), ...extra });
    return { studio, ...render(<CardRenderer card={data} studio={studio} message={message} />) };
  };
  const edit = (doc: ComicDoc, n: number, change: (page: Page) => Page): ComicDoc => ({ ...doc, pages: doc.pages.map((p) => (p.n === n ? change(p) : p)) });
  /** A check that found the map missing in panel 2; `measured`: it also measured both panels' edges. */
  const withFault = (doc: ComicDoc, n: number, measured = true): ComicDoc =>
    edit(doc, n, (p) => ({
      ...p,
      render: {
        ...p.render,
        qc: {
          score: 0.5,
          issues: [],
          checkedAt: T0 + 1,
          findings: [{ id: 'f1', panel: 2, kind: 'identity', severity: 'major', note: 'The map is missing.' }],
          ...(measured ? { boxesFrom: 'vision', panelBoxes: [{ x: 0, y: 0, w: 1, h: 0.48 }, { x: 0, y: 0.52, w: 1, h: 0.48 }], panelShapes: ['rect', 'rect'], beats: [1, 2], crosses: [] } : {})
        } as unknown as QcReport
      }
    }));
  const line = () => document.querySelector<HTMLElement>('[data-page-step]')!;
  const said = () => line().querySelector('p')!.textContent;
  const group = () => screen.getByRole('radiogroup', { name: 'Pages in this run' });
  const page = (n: number) => within(group()).getByRole('radio', { name: new RegExp(`^Page ${n}\\b`) });
  /** What the line offers, in order, as it is read out. */
  const offers = () => within(line()).getAllByRole('button').map((b) => b.getAttribute('aria-label'));

  it('one picture: one line under it, with its step; the picture still opens the page', () => {
    const { studio } = finished(runDoc(['drawn']));
    expect(document.querySelectorAll('[data-page-step]')).toHaveLength(1);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(said()).toBe('Page 1 is ready to read.');
    expect(offers()).toEqual(['Read from here: page 1']);
    fireEvent.click(screen.getByRole('button', { name: 'Open page 1' }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_1');
  });

  it('twelve pictures: still one line, for one picked page, and no button under any small picture', () => {
    const { container } = finished(runDoc(all(12)));
    expect(document.querySelectorAll('[data-page-step]')).toHaveLength(1);
    expect(within(group()).getAllByRole('radio')).toHaveLength(12);
    expect(within(group()).getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true')).toEqual([page(1)]);
    expect(within(group()).queryByRole('button')).toBeNull();
    expect(offers()).toEqual(['Read from here: page 1']);
    for (const img of container.querySelectorAll('img')) expect(img.getAttribute('src')).toMatch(/_w480\.webp$/);
  });

  it('the marked page is picked first; without a mark, the first one worth a look; else page 1', () => {
    const marked = finished(withFault(runDoc(all(12)), 3), { attention: [{ pageId: 'pg_7', why: 'layout' }] });
    expect(page(7)).toBeChecked();
    expect(said()).toBe('Page 7: it came out differently from the plan.');
    marked.unmount();
    const fault = finished(withFault(runDoc(all(12)), 5), { id: 'card_b' });
    expect(page(5)).toBeChecked();
    expect(said()).toBe('Page 5: the map is missing.');
    fault.unmount();
    finished(runDoc(['drawn', 'failed', 'drawn']), { id: 'card_c' });
    expect(page(2)).toBeChecked();
    expect(said()).toBe('Page 2 could not be drawn.');
  });

  it('a tap picks a page and changes the line; a second tap opens it', () => {
    const { studio } = finished(withFault(runDoc(all(3)), 3));
    fireEvent.click(page(2));
    expect(page(2)).toBeChecked();
    expect(page(3)).not.toBeChecked();
    expect(said()).toBe('Page 2 is ready to read.');
    expect(studio.openPage).not.toHaveBeenCalled();
    fireEvent.click(page(2));
    expect(studio.openPage).toHaveBeenCalledTimes(1);
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
  });

  it('by keyboard: one Tab stop, the arrows, Home and End pick, and nothing scrolls the page', () => {
    const focused = vi.spyOn(HTMLElement.prototype, 'focus');
    const into = vi.fn();
    (HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = into;
    finished(runDoc(all(4)));
    const stops = () => within(group()).getAllByRole('radio').filter((r) => r.tabIndex === 0);
    expect(stops()).toEqual([page(1)]);
    page(1).focus();
    fireEvent.keyDown(page(1), { key: 'ArrowRight' });
    expect(page(2)).toBeChecked();
    expect(page(2)).toHaveFocus();
    fireEvent.keyDown(page(2), { key: 'End' });
    expect(page(4)).toHaveFocus();
    fireEvent.keyDown(page(4), { key: 'ArrowRight' });
    expect(page(1)).toHaveFocus();
    fireEvent.keyDown(page(1), { key: 'ArrowLeft' });
    expect(page(4)).toHaveFocus();
    fireEvent.keyDown(page(4), { key: 'Home' });
    expect(stops()).toEqual([page(1)]);
    // The browser's own shortcuts stay the browser's.
    fireEvent.keyDown(page(1), { key: 'ArrowRight', altKey: true });
    expect(page(1)).toBeChecked();
    // Every focus the card moves says so: it never scrolls the conversation.
    expect(focused.mock.calls.slice(1).every(([options]) => options?.preventScroll === true)).toBe(true);
    expect(into).not.toHaveBeenCalled();
    delete (HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('the arrows follow the reading direction', () => {
    const doc = runDoc(all(3));
    const card = runCard(doc);
    render(
      <div dir="rtl">
        <CardRenderer card={card} studio={makeFakeStudio({ doc, urlFor })} />
      </div>
    );
    fireEvent.keyDown(page(1), { key: 'ArrowLeft' });
    expect(page(2)).toBeChecked();
  });

  it('the line is polite, holds two lines at most, and keeps its room when another page says more', () => {
    const first = finished(runDoc(all(3)));
    const words = () => line().querySelector('p')!;
    expect(words()).toHaveAttribute('aria-live', 'polite');
    expect(words().className).toMatch(/\bline-clamp-2\b/);
    // Short lines everywhere: nothing to reserve.
    expect(words().style.minHeight).toBe('');
    first.unmount();
    finished(runDoc(all(3)), { id: 'card_b', attention: [{ pageId: 'pg_2', why: 'layout' }] });
    const kept = words().style.minHeight;
    expect(kept).not.toBe('');
    fireEvent.click(page(1));
    expect(words().style.minHeight).toBe(kept);
    // Nothing waits on a timer to say it.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the pages are chosen in the row: no line has a "Next page"', () => {
    finished(runDoc(all(3)));
    for (const n of [1, 2, 3]) {
      fireEvent.click(page(n));
      expect(offers()).toEqual([`Read from here: page ${n}`]);
    }
    expect(screen.queryByRole('button', { name: /^Next/ })).toBeNull();
  });

  it('"Read from here" opens the reader at that page', () => {
    const { studio } = finished(runDoc(all(3)));
    fireEvent.click(page(2));
    fireEvent.click(screen.getByRole('button', { name: 'Read from here: page 2' }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_reader', immersive: true, pageId: 'pg_2' });
    expect(studio.openPage).not.toHaveBeenCalled();
  });

  it('"See what changed" opens the page that changed since it was drawn', () => {
    const { studio } = finished(edit(runDoc(all(2)), 2, (p) => ({ ...p, render: { ...p.render, status: 'stale' } })));
    expect(said()).toBe('Page 2 changed since it was drawn.');
    fireEvent.click(screen.getByRole('button', { name: 'See what changed: page 2' }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
  });

  it('"Fix something" opens the fixes of that very panel; closing hands the focus back', async () => {
    const { studio } = finished(withFault(runDoc(all(3)), 2));
    vi.useRealTimers();
    const fix = screen.getByRole('button', { name: 'Fix something: page 2' });
    fix.focus();
    fireEvent.click(fix);
    const sheet = await screen.findByTestId('panel-sheet');
    expect(within(sheet).getByText(/Page 2 · Panel 2/)).toBeInTheDocument();
    expect(within(sheet).getByRole('tab', { name: /Fix/ })).toHaveAttribute('aria-selected', 'true');
    expect(studio.openPage).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('panel-sheet')).toBeNull());
    expect(fix).toHaveFocus();
    // The card stays on the page the person worked on, even once its fault is gone.
    expect(page(2)).toBeChecked();
  });

  it('a fix that starts drawing takes its sheet along: the focus stays with the card, not at the top of the page', async () => {
    const doc = withFault(runDoc(['drawn']), 1);
    const card = runCard(doc) as RendersCardData;
    const view = (now: ComicDoc, settle: CardSettle) => {
      const studio = makeFakeStudio({ doc: now, urlFor });
      return <CardRenderer card={card} studio={studio} settle={settle} />;
    };
    const { rerender } = render(view(doc, { state: 'live' }));
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Fix something: page 1' }));
    const sheet = await screen.findByTestId('panel-sheet');
    within(sheet).getByRole('button', { name: /Brighter/ }).focus();
    const drawing = edit(doc, 1, (p) => ({ ...p, render: { ...p.render, status: 'rendering', updatedAt: Date.now() } }));
    rerender(view(drawing, { state: 'live' }));
    expect(screen.queryByTestId('panel-sheet')).toBeNull();
    await waitFor(() => expect(document.querySelector('[data-renders-progress]')).toHaveFocus());
    // The run posts its own card, and this one folds to its line: the focus goes along.
    rerender(view(drawing, { state: 'settled', outcome: 'newer' }));
    await waitFor(() => expect(document.querySelector('[data-card-state="settled"]')!.contains(document.activeElement)).toBe(true));
  });

  it('a marked page whose note was set aside is not marked, and its line does not repeat it', () => {
    const found = withFault(runDoc(all(3)), 2);
    const aside = edit(found, 2, (p) => ({ ...p, render: { ...p.render, qc: { ...p.render.qc!, findings: p.render.qc!.findings!.map((f) => ({ ...f, dismissed: true })) } } }));
    // Every page came back in the shape the book asks for.
    const doc: ComicDoc = { ...aside, format: { ...aside.format, pageAspect: '4:5' } };
    finished(doc, { attention: [{ pageId: 'pg_2', why: 'layout' }] });
    expect(document.querySelector('[data-attention]')).toBeNull();
    expect(page(1)).toBeChecked();
    fireEvent.click(page(2));
    expect(said()).toBe('Page 2 is ready to read.');
  });

  it('a panel whose edges are not checked, and the big-picture controls, open the page instead', () => {
    const unchecked = finished(withFault(runDoc(all(2)), 2, false));
    fireEvent.click(screen.getByRole('button', { name: 'Fix something: page 2' }));
    expect(unchecked.studio.openPage).toHaveBeenCalledWith('pg_2');
    unchecked.unmount();
    const young = finished(withFault(runDoc(all(2)), 2), { id: 'card_b' }, { caps: { ...DEFAULT_CAPS, youngCreator: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Fix something: page 2' }));
    expect(young.studio.openPage).toHaveBeenCalledWith('pg_2');
    expect(screen.queryByTestId('panel-sheet')).toBeNull();
  });

  it('a young creator reads the line in everyday words, aloud and in its title; everyone else reads it as written', () => {
    const found = edit(withFault(runDoc(all(2)), 2), 2, (p) => ({ ...p, render: { ...p.render, qc: { ...p.render.qc!, findings: p.render.qc!.findings!.map((f) => ({ ...f, note: 'The map is missing in this panel.' })) } } }));
    const grown = finished(found);
    expect(said()).toBe('Page 2: the map is missing in this panel.');
    grown.unmount();
    finished(found, { id: 'card_b' }, { caps: { ...DEFAULT_CAPS, simple: true, youngCreator: true } });
    expect(said()).toBe('Page 2: the map is missing in this picture.');
    expect(line().querySelector('p')).toHaveAttribute('title', 'Page 2: the map is missing in this picture.');
  });

  it('"2 versions" shows when there are others to pick from, and opens them', () => {
    const doc = edit(runDoc(all(2)), 1, (p) => ({ ...p, render: { ...p.render, history: [{ ...stored('pg_1_before'), at: T0 - 5000 }] } }));
    finished(doc);
    const versions = within(line()).getByRole('button', { name: /^Page 1: 2 versions/ });
    expect(versions).toHaveTextContent('2 versions');
    fireEvent.click(versions);
    expect(screen.getByRole('dialog', { name: /Page 1 · versions/ })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: /Close/ })[0]);
    fireEvent.click(page(2));
    expect(within(line()).queryByRole('button', { name: /versions/ })).toBeNull();
  });

  it('a page held back offers only its reason, and its page', () => {
    const doc = edit(runDoc(all(3)), 2, (p) => ({ ...p, render: { ...p.render, history: [stored('before')], asset: { ...p.render.asset!, safety: { assessed: 'X', quarantined: true, at: T0 } } } }));
    const { studio } = finished(doc, { attention: [{ pageId: 'pg_2', why: 'withheld' }] });
    expect(said()).toBe('Page 2 is held back by the safety check.');
    expect(offers()).toEqual(['See why: page 2']);
    fireEvent.click(screen.getByRole('button', { name: 'See why: page 2' }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
  });

  it('a page the run never reached can be picked, and its line says so', () => {
    finished(runDoc(['drawn', 'none']));
    fireEvent.click(screen.getByRole('radio', { name: 'Page 2, not drawn' }));
    expect(said()).toBe('Page 2 is not drawn yet.');
  });

  it('the cover and a character drawn in the same run stay beside the pages and open as before', () => {
    const doc = runDoc(all(2));
    doc.cover = { ...doc.cover, render: { status: 'ready', history: [], asset: stored('cover'), updatedAt: T0 } };
    const { studio } = finished(doc, { targets: [{ kind: 'sheet', id: 'c_maya' }, { kind: 'page', id: 'pg_1' }, { kind: 'page', id: 'pg_2' }, { kind: 'cover' }] });
    expect(within(group()).getAllByRole('radio')).toHaveLength(2);
    expect([...document.querySelectorAll('[data-progress-thumb]')].map((t) => t.getAttribute('aria-label'))).toEqual(['Open Maya’s picture', 'Page 1', 'Page 2', 'Open the cover']);
    fireEvent.click(screen.getByRole('button', { name: 'Open the cover' }));
    expect(studio.setTab).toHaveBeenCalledWith('read');
  });

  it('the picked page stays picked when the studio reloads the comic', () => {
    const doc = withFault(runDoc(all(4)), 2);
    finished(doc).unmount();
    const second = finished(doc);
    expect(page(2)).toBeChecked();
    fireEvent.click(page(4));
    second.unmount();
    finished(doc);
    expect(page(4)).toBeChecked();
  });

  it('nothing on the line spends or names a price: every page picked, every button pressed', () => {
    for (const show of [showDollarPrices, showUsagePrices]) {
      show();
      const doc = edit(withFault(edit(runDoc(all(5)), 3, (p) => ({ ...p, render: { ...p.render, status: 'stale' } })), 2, false), 4, (p) => ({ ...p, render: renderOf('failed', p.id) }));
      const { studio, unmount } = finished(doc);
      for (let n = 1; n <= 5; n += 1) {
        fireEvent.click(page(n));
        expect(line().textContent).not.toMatch(/[$¢€£%≈]|usage/);
        for (const button of within(line()).queryAllByRole('button')) fireEvent.click(button);
      }
      expect(studio.act).not.toHaveBeenCalled();
      expect(studio.patch).not.toHaveBeenCalled();
      expect(studio.send).not.toHaveBeenCalled();
      expect(studio.runNextStep).not.toHaveBeenCalled();
      unmount();
      resetRendersDetails();
    }
  });

  it('while the run draws nothing new shows: no picked page, no line', () => {
    const { rerender, studio } = show(runDoc(MID));
    expect(document.querySelector('[data-page-step]')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    // A page of the finished card drawn again: the card is the run again until it lands.
    const again = edit(runDoc(all(3)), 2, (p) => ({ ...p, render: renderOf('drawing', p.id) }));
    rerender(<CardRenderer card={runCard(again)} studio={{ ...studio, doc: again } as ComicStudioController} />);
    expect(document.querySelector('[data-page-step]')).toBeNull();
    expect(document.querySelector('[data-renders-progress]')).not.toBeNull();
  });

  it('a run that left no picture has no line of its own', () => {
    const stopped = finished(runDoc(['none', 'none']));
    expect(document.querySelector('[data-page-step]')).toBeNull();
    stopped.unmount();
    finished(runDoc(['failed', 'failed']), { id: 'card_b' });
    expect(document.querySelector('[data-page-step]')).toBeNull();
  });
});

describe('a page that did not draw', () => {
  const FAILED: Phase[] = ['drawn', 'drawn', 'drawn', 'drawn', 'failed', 'drawing', 'queued', 'queued'];

  it('is one quiet line inside the same card, never a failure tile', () => {
    const doc = runDoc(FAILED);
    const { container } = show(doc);
    expect(container.querySelectorAll('[data-renders-progress]')).toHaveLength(1);
    const line = container.querySelector('[data-renders-failed]') as HTMLElement;
    expect(line).toHaveTextContent(/Page 5 didn’t draw · rate limited/);
    expect(screen.getAllByText(/didn’t draw/)).toHaveLength(1);
    expect(container.querySelector('[data-failed]')).toBeNull();
    // The rest of the run is still drawing, and Retry works anyway: the server queues it behind the image slots.
    const retry = within(line).getByRole('button', { name: 'Try again: page 5' });
    expect(retry).toBeEnabled();
    expect(retry).not.toHaveAttribute('title');
    // The provider's words are under Details, not on the card.
    expect(line).not.toHaveTextContent(/Provider said/);
    fireEvent.click(screen.getByRole('button', { name: /Details/ }));
    expect(within(screen.getByRole('list', { name: 'Each page' })).getAllByRole('listitem')[4]).toHaveTextContent(/Provider said 429/);
  });

  it('Retry mid-run redraws the failed page at once, with its quote', () => {
    const doc = runDoc(FAILED);
    const { container, studio } = show(doc);
    const line = container.querySelector('[data-renders-failed]') as HTMLElement;
    const expected = retryAllFailed(doc, [{ target: { kind: 'page', id: 'pg_5' } }], false);
    expect(line).toHaveTextContent(/≈ \$/);
    fireEvent.click(within(line).getByRole('button', { name: 'Try again: page 5' }));
    expect(studio.act).toHaveBeenCalledWith(expected.actions[0]);
    expect(expected.actions[0]).toMatchObject({ type: 'render_pages', pageIds: ['pg_5'], force: true });
  });

  it('Retry redraws only the failed pages, with an honest quote, once the rest have finished', () => {
    const doc = runDoc(['drawn', 'drawn', 'drawn', 'drawn', 'failed', 'drawn', 'failed', 'drawn']);
    const { container, studio } = show(doc);
    expect(container.querySelector('[data-renders-done]')).toHaveTextContent(/^6 of 8 pages drawn/);
    const line = container.querySelector('[data-renders-failed]') as HTMLElement;
    expect(line).toHaveTextContent(/Pages 5 and 7 didn’t draw/);
    const expected = retryAllFailed(doc, [{ target: { kind: 'page', id: 'pg_5' } }, { target: { kind: 'page', id: 'pg_7' } }], false);
    const retry = within(line).getByRole('button', { name: 'Try again: 2 pages' });
    expect(retry).toBeEnabled();
    expect(line).toHaveTextContent(/≈ \$/);
    fireEvent.click(retry);
    expect(studio.act).toHaveBeenCalledWith(expected.actions[0]);
    expect(expected.actions[0]).toMatchObject({ type: 'render_pages', pageIds: ['pg_5', 'pg_7'], force: true });
  });

  it('governed users read the retry in usage words, never dollars', () => {
    resetUsageStatus();
    showUsagePrices();
    const doc = runDoc(['drawn', 'failed', 'drawn']);
    const { container } = show(doc);
    expect(container.querySelector('[data-renders-failed]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/[$¢]/);
  });
});

describe('remount mid-batch (the studio reloads the doc)', () => {
  it('a fresh mount over the stored doc shows the same card, and Details stays as the creator left it', () => {
    const doc = runDoc(MID);
    const first = show(doc);
    fireEvent.click(screen.getByRole('button', { name: /Details/ }));
    const before = first.container.querySelector('[data-progress-headline]')!.textContent;
    first.unmount();

    // The reload hands back a new doc object with the same stored state.
    const reloaded = JSON.parse(JSON.stringify(doc)) as ComicDoc;
    const second = show(reloaded);
    expect(second.container.querySelectorAll('[data-renders-progress]')).toHaveLength(1);
    expect(second.container.querySelector('[data-progress-headline]')!.textContent).toBe(before);
    expect(screen.getByRole('button', { name: /Details/ })).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('list', { name: 'Pages in this run' })).getAllByRole('listitem')).toHaveLength(8);
    second.unmount();

    // A later reload, after two more pages landed, picks up where the run is now.
    const later = runDoc(['drawn', 'drawn', 'drawn', 'drawn', 'drawn', 'drawing', 'queued', 'queued']);
    const third = show(later);
    expect(third.container.querySelector('[data-progress-headline]')).toHaveTextContent(/Drawing pages · 5 of 8 · page 6/);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5');
  });
});

describe('one page', () => {
  it('no "1 of 1" and no bar: just the page, then its picture and its one line', () => {
    const doc = runDoc(['drawn', 'drawing', 'drawn']);
    const card: Card = { type: 'renders', id: 'card_one', label: 'Drawing page 2', targets: [{ kind: 'page', id: 'pg_2' }] };
    const { container, rerender, studio } = show(doc, card);
    expect(container.querySelectorAll('[data-renders-progress]')).toHaveLength(1);
    expect(container.querySelector('[role=progressbar]')).toBeNull();
    expect(container.textContent).not.toMatch(/\bof 1\b/);
    expect(container.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing page 2 · 12s$/);
    expect(screen.queryByRole('list', { name: 'Pages in this run' })).toBeNull();
    expect(container.querySelectorAll('[data-progress-thumb]')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Details/ })).toBeNull();

    const done = runDoc(['drawn', 'drawn', 'drawn']);
    rerender(<CardRenderer card={card} studio={{ ...studio, doc: done } as ComicStudioController} />);
    expect(container.querySelector('[data-renders-done]')).toBeNull();
    expect(container.querySelector('[data-page-step]')).toHaveTextContent(/^Page 2 is ready to read\./);
    fireEvent.click(screen.getByRole('button', { name: 'Open page 2' }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
  });

  it('a single page that failed is one line with Retry', () => {
    const doc = runDoc(['drawn', 'failed']);
    const card: Card = { type: 'renders', id: 'card_one', label: 'Drawing page 2', targets: [{ kind: 'page', id: 'pg_2' }] };
    const { container } = show(doc, card);
    expect(container.querySelector('[data-renders-failed]')).toHaveTextContent(/Page 2 didn’t draw · rate limited/);
    expect(screen.getByRole('button', { name: 'Try again: page 2' })).toBeEnabled();
    expect(container.textContent).not.toMatch(/\bof 1\b/);
  });
});

describe('other runs read the same way', () => {
  it('pages and the cover; sheets; looks', () => {
    const doc = runDoc(['drawn', 'drawing', 'queued']);
    doc.cover = { ...doc.cover, render: { status: 'queued', history: [], updatedAt: T0 } };
    const withCover: Card = { type: 'renders', id: 'card_cover', label: 'Drawing pages 1–3 and the cover', targets: [...doc.pages.map((p) => ({ kind: 'page' as const, id: p.id })), { kind: 'cover' as const }] };
    const a = show(doc, withCover);
    expect(a.container.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing the pages and cover · 1 of 4 · page 2/);
    a.unmount();

    const sheets = makeSampleDoc();
    sheets.cast = sheets.cast.map((c, i) => ({ ...c, sheet: i === 0 ? { status: 'ready', history: [], asset: stored('maya'), updatedAt: T0 } : { status: 'rendering', history: [], updatedAt: T0 } }));
    const b = show(sheets, { type: 'renders', id: 'card_sheets', label: 'Drawing 3 sheets', targets: sheets.cast.map((c) => ({ kind: 'sheet' as const, id: c.id })) });
    expect(b.container.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing character pictures · 1 of 3 · Arjun and Vendor/);
    b.unmount();

    const styles = makeSampleDoc(); // opt_a drawn, opt_b drawing, opt_c failed
    const c = show(styles, { type: 'renders', id: 'card_styles', label: 'Drawing 3 looks', targets: styles.style.options.map((o) => ({ kind: 'style_option' as const, id: o.id })) });
    expect(c.container.querySelector('[data-progress-headline]')).toHaveTextContent(/^Drawing looks · 1 of 3 · Pastel/);
    expect(c.container.querySelector('[data-renders-failed]')).toHaveTextContent(/“Retro” didn’t draw/);
  });

  it('targets removed from the comic say so', () => {
    const doc = runDoc(['drawn']);
    const { container } = show(doc, { type: 'renders', id: 'gone', label: 'Drawing pages', targets: [{ kind: 'page', id: 'nope' }] });
    expect(container).toHaveTextContent('These pictures were removed from the comic.');
  });
});

describe('the card follows the house rules', () => {
  it('44 px targets on touch: Details, Retry, View, Check again and every thumbnail', () => {
    const doc = runDoc(['drawn', 'drawn', 'failed', 'drawing', 'queued']);
    show(doc);
    // The controls are ds Buttons (44 px tall under a coarse pointer: the density token); thumbnails are 56 px tall.
    for (const name of [/Details/, /Try again: page 3/]) {
      expect(screen.getByRole('button', { name }).className).toMatch(/coarse:min-h-\[var\(--ds-density-touch\)\]/);
    }
    for (const thumb of document.querySelectorAll('[data-progress-thumb]')) expect(thumb.className).toMatch(/\bh-14\b.*\bmin-w-11\b|\bmin-w-11\b.*\bh-14\b/);
    expect(screen.getByRole('button', { name: 'Open page 1' })).toHaveAttribute('data-progress-thumb');
  });

  it('tokens only: no spelled colours, radii or durations in the card', () => {
    const source = readFileSync(path.resolve(process.cwd(), 'components/comicstudio/conversation/cards/RendersCard.tsx'), 'utf8');
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/\b(?:text|bg|border)-(?:red|amber|green|orange|yellow|blue|slate|gray|zinc)-\d/);
    expect(source).not.toMatch(/\brounded-(?:lg|xl|2xl|3xl)\b/);
    expect(source).not.toMatch(/\bduration-\d/);
    expect(source).not.toMatch(/studio-shimmer/);
  });
});
