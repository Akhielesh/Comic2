// The Draw step on the Book bench (invented story and generated shapes only): the approval card with page 1 first as
// its default and "Draw all" priced on the same card, the Style check beside the cover with its free look chips and a
// priced Redraw, the Comes Alive stage fed by a fake stream (no timer, one making sweep, the handwriting giving way to
// the drawing), no dollar for a governed reader, no hue near a spend, and "Their page" only in the owner's reader.

import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc, type Gate, type Page } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { castIdOfName } from '../../../shared/comic/handmade/cast';
import { revealOf } from '../../../shared/comic/handmade/draw';
import { buildSource } from '../../../shared/comic/handmade/source';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory';
import { makeFakeStudio, resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { ComicReaderView } from '../reader/ComicReaderView';
import { ComesAlive } from './ComesAlive';
import { DrawStep } from './DrawStep';
import { theirPagesMap } from './drawModel';

vi.mock('../usage/useStudioPrices', () => ({ useStudioPrices: () => undefined }));
const pdfMock = vi.hoisted(() => ({ exportComicPdf: vi.fn() }));
vi.mock('../export/pdfExport', () => pdfMock);

beforeEach(showDollarPrices);
afterEach(() => {
  resetUsageStatus();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const PIP = castIdOfName('n_pip');
const page = (n: number, extra: Partial<Page['render']> = {}): Page => ({
  id: `pg${n}`,
  n,
  summary: '',
  layout: 'Row 1: one wide panel.',
  panels: [{ id: `pg${n}_1`, n: 1, size: 'wide', shot: 'full', action: 'Pip flies a kite.', castIds: [PIP], lines: [] }],
  render: { status: 'none', history: [], ...extra },
  balloons: []
});
const drawn = (n: number): Partial<Page['render']> => ({ status: 'ready', asset: { path: `u/u1/p/c1/img/p${n}.webp`, source: 'generated', at: 1 } });

const bookDoc = (pages: Page[], extra: Partial<ComicDoc> = {}): ComicDoc => {
  const doc = normalizeDoc({ ...createEmptyDoc('c1'), handmade: goldenBook() });
  const withCast = applyOps(doc, [{ op: 'character', id: PIP, patch: { name: 'Pip', tier: 'lead', look: { summary: '' }, refs: [] } }]);
  return {
    ...withCast,
    cast: withCast.cast.map((c) => ({ ...c, artSource: 'artwork' as const, sheet: { status: 'ready' as const, origin: 'adopted' as const, asset: { path: 'u/u1/p/c1/ref/pip.webp', source: 'derived' as const, at: 1 }, history: [] } })),
    cover: { ...withCast.cover, render: { status: 'ready', history: [], asset: { path: 'u/u1/p/c1/ref/cover-flat.webp', source: 'derived', at: 1 } } },
    pages,
    ...extra
  };
};

const gate = (pageIds: string[], usd: number, reason: Gate['reason']): Gate => ({
  id: `gate_${pageIds.join('_')}`,
  action: { type: 'render_pages', pageIds, includeCover: false },
  title: pageIds.length === 1 ? 'Draw page 1 first?' : `Draw the other ${pageIds.length} pages?`,
  summary: `${pageIds.length} pages on Nano Banana 2.1 (2K) · ≈ $${usd}.`,
  estimateUsd: usd,
  imageCount: pageIds.length,
  model: 'Nano Banana 2.1',
  createdAt: 1,
  status: 'open',
  reason
});

const step = (doc: ComicDoc, presentation: 'phone' | 'tablet' | 'desktop' = 'desktop') => {
  const studio = makeFakeStudio({ doc });
  studio.act.mockImplementation(async () => ({ ok: true, aborted: false, retryable: false, gated: false }));
  const r = render(<DrawStep studio={studio} presentation={presentation} urlFor={(p) => (p ? `https://cdn.test/${p}` : undefined)} />);
  return { studio, ...r };
};

describe('the approval card', () => {
  it('heads the card with the whole book, approves page 1 first by default, and offers every page on the same card', async () => {
    const pilotDoc = bookDoc([page(1), page(2), page(3)]);
    const doc = { ...applyOps(pilotDoc, [{ op: 'handmade_pilot', pageId: 'pg1' }]), gate: gate(['pg1'], 0.07, 'first_render') };
    const { studio } = step(doc);
    expect(screen.getByText(/^Draw your comic: 3 pages · ≈ \$/)).toBeInTheDocument();
    expect(screen.getByText(/The cover is the artist’s own drawing and is never drawn/)).toBeInTheDocument();
    const first = screen.getByRole('button', { name: /Draw page 1 first/ });
    expect(first).toHaveFocus();
    expect(first.textContent).toBe('Draw page 1 first · ≈$0.07');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Draw all 3 pages/ })));
    const sent = studio.act.mock.calls.map((c) => c[0]);
    expect(sent[0]).toMatchObject({ type: 'render_pages', pageIds: ['pg1', 'pg2', 'pg3'], includeCover: false });
    expect((sent[0] as { quotedUsd: number }).quotedUsd).toBeGreaterThan(0.07);
    await act(async () => fireEvent.click(first));
    expect(studio.act.mock.calls.map((c) => c[0])[1]).toEqual({ type: 'approve_gate', gateId: 'gate_pg1' });
  });

  it('never shows a dollar to a governed reader', () => {
    showUsagePrices();
    const doc = { ...applyOps(bookDoc([page(1), page(2)]), [{ op: 'handmade_pilot', pageId: 'pg1' }]), gate: gate(['pg1'], 0.07, 'first_render') };
    const { container } = step(doc);
    expect(container.textContent).not.toMatch(/\$|¢/);
    expect(container.textContent).toMatch(/Draw page 1 first · [≈<]/);
  });

  it('asks for the quote (free) when there is no card yet', async () => {
    const { studio } = step(bookDoc([page(1), page(2)]));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'See what it costs' })));
    expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_draw', scope: 'first' });
  });
});

describe('the Style check', () => {
  const checked = (verdict?: 'not_quite') => {
    const base = bookDoc([page(1, { ...drawn(1), qc: { score: 0.9, issues: [], checkedAt: 1, handmade: { fit: { score: 0.4, flags: ['thin_lines'] }, sameHand: 0.8 } } }), page(2), page(3)]);
    const ops = [{ op: 'handmade_pilot' as const, pageId: 'pg1' }, ...(verdict ? [{ op: 'handmade_pilot' as const, verdict }] : [])];
    return { ...applyOps(base, ops), gate: gate(['pg2', 'pg3'], 0.14, 'plan_review') };
  };

  it('shows page 1 beside the cover with the check in words; "Looks like the cover" says so, then approves the rest', async () => {
    const { studio } = step(checked());
    expect(screen.getByText('Your cover')).toBeInTheDocument();
    expect(screen.getByText('Page 1')).toBeInTheDocument();
    expect(screen.getByText('Drifted from the cover’s style: lines too thin.')).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Looks like the cover: draw the other 2/ })));
    expect(studio.act.mock.calls.map((c) => c[0])).toEqual([
      { type: 'patch', ops: [{ op: 'handmade_pilot', verdict: 'looks_right' }] },
      { type: 'approve_gate', gateId: 'gate_pg2_pg3' }
    ]);
  });

  it('"Not quite" opens free look chips and a priced Redraw of page 1 (a direct ask)', async () => {
    const { studio } = step(checked('not_quite'), 'phone');
    // A phone swipes between the two.
    expect(screen.getByRole('group', { name: 'Swipe between your cover and page 1' })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Thicker outlines' })));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'style', patch: { spec: expect.stringContaining('Outlines even thicker') } }], expect.anything());
    const redraw = screen.getByRole('button', { name: /Redraw page 1/ });
    expect(redraw.textContent).toMatch(/^Redraw page 1 · ≈\$/);
    await act(async () => fireEvent.click(redraw));
    expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_redraw', pageId: 'pg1', quotedUsd: expect.any(Number) });
  });
});

describe('Comes Alive', () => {
  const stream = (states: Partial<Page['render']>[]) => {
    const doc = bookDoc(states.map((s, i) => page(i + 1, s)));
    return revealOf(doc, buildSource(doc.handmade!));
  };

  it('follows the stream with no timer, sweeps only the page being drawn, and fades the handwriting into the drawing', () => {
    vi.useFakeTimers();
    const urlFor = (p?: string) => (p ? `https://cdn.test/${p}` : undefined);
    const first = stream([{ status: 'rendering' }, { status: 'queued' }, {}]);
    const { container, rerender } = render(<ComesAlive view={first} urlFor={urlFor} presentation="desktop" />);
    expect(container.querySelectorAll('.ds-making-sweep')).toHaveLength(1);
    expect(container.querySelector('[data-making="true"]')!.closest('[data-page]')!.getAttribute('data-page')).toBe('pg1');
    expect(screen.getByText('0 of 3 drawn')).toBeInTheDocument();
    // The stream lands page 1 and starts page 2.
    const next = stream([drawn(1), { status: 'rendering' }, { status: 'queued' }]);
    rerender(<ComesAlive view={next} urlFor={urlFor} presentation="desktop" />);
    expect(screen.getByText('1 of 3 drawn')).toBeInTheDocument();
    expect(container.querySelectorAll('.ds-making-sweep')).toHaveLength(1);
    expect(container.querySelector('[data-making="true"]')!.closest('[data-page]')!.getAttribute('data-page')).toBe('pg2');
    const art = screen.getByAltText('Page 1, drawn');
    expect(art.className).toContain('opacity-100');
    expect(art.className).toContain('motion-reduce:transition-none');
    // Nothing here ever set a timer or an interval.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shows Then and now side by side on a tablet', () => {
    render(<ComesAlive view={stream([drawn(1), {}])} urlFor={(p) => p} presentation="tablet" />);
    expect(screen.getByRole('region', { name: 'Then and now' })).toBeInTheDocument();
    expect(screen.getAllByText('Then')).toHaveLength(2);
    expect(screen.getAllByText('Now')).toHaveLength(2);
  });
});

describe('the book is drawn', () => {
  it('watched live, opens the reader on its cover intro once the last page has faded in (an event, not a timer)', () => {
    const drawing = bookDoc([page(1, drawn(1)), page(2, { status: 'rendering' })]);
    const studio = makeFakeStudio({ doc: drawing });
    const onClose = vi.fn();
    const urlFor = (p?: string) => (p ? `https://cdn.test/${p}` : undefined);
    const { rerender } = render(<DrawStep studio={studio} presentation="desktop" urlFor={urlFor} onClose={onClose} />);
    // The stream lands the last page.
    (studio as { doc: ComicDoc }).doc = bookDoc([page(1, drawn(1)), page(2, drawn(2))]);
    rerender(<DrawStep studio={studio} presentation="desktop" urlFor={urlFor} onClose={onClose} />);
    expect(studio.runClientAction).not.toHaveBeenCalled();
    fireEvent.transitionEnd(screen.getByAltText('Page 2, drawn'), { propertyName: 'opacity' });
    expect(onClose).toHaveBeenCalled();
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_reader', immersive: true, intro: true });
  });

  it('opened later on a finished book, waits for "Read your book"', () => {
    const studio = makeFakeStudio({ doc: bookDoc([page(1, drawn(1))]) });
    render(<DrawStep studio={studio} presentation="desktop" urlFor={(p) => p} onClose={vi.fn()} />);
    expect(studio.runClientAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Read your book/ }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_reader', immersive: true, intro: true });
  });
});

describe('colour and spark beside a spend', () => {
  const read = (rel: string) => readFileSync(path.resolve(__dirname, rel), 'utf8');
  it('uses no hue anywhere in the Draw step, and the making sweep once, in the stage only', () => {
    for (const file of ['DrawStep.tsx', 'StyleCheckCard.tsx', 'LookChips.tsx', 'ComesAlive.tsx', 'drawModel.ts']) {
      const src = read(file);
      expect(src, file).not.toMatch(/hueChip|HUE_|--ds-hue|CHART_|WASH_|SPARK_FILL|variant="create"|ART_SCOPE/);
      if (file !== 'ComesAlive.tsx') expect(src, file).not.toMatch(/MAKING_SWEEP/);
    }
    expect(read('ComesAlive.tsx').match(/making && MAKING_SWEEP/g)).toHaveLength(1);
  });
});

describe('"Their page"', () => {
  it('appears for the owner on a page with handwriting, and never in the public reader', () => {
    const doc = makeSampleDoc((d) => d.pages.forEach((p, i) => (p.render = { status: 'ready', history: [], asset: { path: `u/p${i}.png`, source: 'generated', at: 0, w: 1000, h: 1500 } })));
    const { unmount } = render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" initialPage={1} theirPages={{ [doc.pages[0].id]: ['u/u1/p/c1/ref/page1-flat.webp'] }} />);
    const button = screen.getByTestId('reader-their-page');
    fireEvent.click(button);
    expect(screen.getByTestId('reader-their-page-sheet')).toBeInTheDocument();
    expect(screen.getByAltText('The handwritten page')).toBeInTheDocument();
    unmount();
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" initialPage={1} />);
    expect(screen.queryByTestId('reader-their-page')).toBeNull();
    // The public reader never passes it (nothing of the child's handwriting leaves the owner's studio).
    expect(readFileSync(path.resolve(__dirname, '../PublicComicReader.tsx'), 'utf8')).not.toMatch(/theirPages/);
  });

  it('maps pages to the handwriting their words came from, and to nothing once the photos are removed', () => {
    const doc = bookDoc([page(1)]);
    const src = buildSource(doc.handmade!);
    const seg = src.scenes[0].segments[0];
    const lettered = { ...doc, pages: [{ ...doc.pages[0], panels: [{ ...doc.pages[0].panels[0], lines: [{ id: 'l1', kind: 'caption' as const, text: 'x', src: { segmentId: seg.id, from: seg.from, to: seg.to } }] }] }] };
    expect(theirPagesMap(lettered).pg1?.length).toBeGreaterThan(0);
    const removed = { ...lettered, handmade: { ...lettered.handmade!, photos: lettered.handmade!.photos.map((p) => ({ ...p, flat: undefined })) } };
    expect(theirPagesMap(removed)).toEqual({});
  });
});
