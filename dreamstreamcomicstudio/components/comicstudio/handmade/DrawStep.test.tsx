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
import { revealOf, SELF_CHECK_WORDS } from '../../../shared/comic/handmade/draw';
import { handmadeStyle } from '../../../shared/comic/handmade/style';
import { buildSource } from '../../../shared/comic/handmade/source';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory';
import { makeFakeStudio, resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { ComicReaderView } from '../reader/ComicReaderView';
import { gateReasonCopy } from '../conversation/cards/GateCard';
import { ComesAlive } from './ComesAlive';
import { DrawStep } from './DrawStep';
import { theirPagesMap } from './theirPages';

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

  it('keeps a budget stop’s own words on the bench card', () => {
    const doc = { ...applyOps(bookDoc([page(1), page(2)]), [{ op: 'handmade_pilot', pageId: 'pg1' }]), gate: gate(['pg1'], 0.07, 'budget') };
    step(doc);
    expect(screen.getByText(/Approve to go over it just this once/)).toBeInTheDocument();
    expect(screen.queryByText(/The cover is the artist’s own drawing/)).toBeNull();
    expect(screen.getByRole('button', { name: /Draw page 1 first/ })).toBeInTheDocument();
  });

  it('shows a card for every page that came back on its own (a budget stop on "Draw all")', () => {
    const doc = { ...applyOps(bookDoc([page(1), page(2), page(3)]), [{ op: 'handmade_pilot', pageId: 'pg1' }]), gate: gate(['pg1', 'pg2', 'pg3'], 0.21, 'budget') };
    step(doc);
    expect(screen.getByRole('button', { name: /^Approve/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'See what it costs' })).toBeNull();
  });

  it('words the card for the rest as what is still to draw, not a new plan', () => {
    const doc = bookDoc([page(1, drawn(1)), page(2), page(3)]);
    expect(gateReasonCopy(gate(['pg2', 'pg3'], 0.14, 'plan_review'), doc)).toBe('The pages drawn so far stay as they are. Nothing more is drawn until you approve.');
    // Any other comic keeps its words.
    expect(gateReasonCopy(gate(['pg2', 'pg3'], 0.14, 'plan_review'), { ...doc, handmade: undefined })).toMatch(/^The page plan is new/);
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

  it('a Redraw of page 1 that failed keeps the Style check, says so, and offers the Redraw again (page 1 never moves)', () => {
    const base = bookDoc([page(1, { ...drawn(1), status: 'failed', error: 'Busy.' }), page(2), page(3)]);
    const doc = applyOps(base, [{ op: 'handmade_pilot', pageId: 'pg1' }, { op: 'handmade_pilot', verdict: 'not_quite' }]);
    const { container } = step(doc);
    expect(container.querySelector('[data-phase="style_check"]')).not.toBeNull();
    expect(screen.getByText('That redraw didn’t finish: page 1 is as it was. You can ask for it again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Redraw page 1/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'See what it costs' })).toBeNull();
  });

  it('a rest card that is a budget stop says so beside its Approve', () => {
    const doc = { ...checked(), gate: gate(['pg2', 'pg3'], 0.14, 'budget'), settings: { ...checked().settings, budgetUsd: 0.1 } };
    step(doc);
    expect(screen.getByText(/Approve to go over it just this once/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /draw the other 2, over budget/ })).toBeInTheDocument();
  });

  it('a look the check never reads says to compare it yourself (no hourglass that never ends)', () => {
    const doc = applyOps(bookDoc([page(1, { ...drawn(1), qc: { score: 0.9, issues: [], checkedAt: 1 } }), page(2)]), [{ op: 'handmade_pilot', pageId: 'pg1' }]);
    step(doc);
    expect(screen.getByText(SELF_CHECK_WORDS)).toBeInTheDocument();
    expect(screen.queryByText('Checking the style…')).toBeNull();
  });

  it('a measured book still checking says so', () => {
    const base = bookDoc([page(1, drawn(1)), page(2)]);
    const book = { ...base.handmade!, paper: { base: '#f7f5ee', rule: { color: '#96bae2', pitch: 0.035, first: 0.1, width: 0.0025 }, aspect: 0.75 }, hand: { strokeW: 0.011, crayonHf: 0.3, shadingLf: 0.05, detail: 0.2, palette: ['#d43a48'] } };
    const doc = applyOps({ ...base, handmade: book, style: { ...base.style, ...handmadeStyle(book.hand) } }, [{ op: 'handmade_pilot', pageId: 'pg1' }]);
    step(doc);
    expect(screen.getByText('Checking the style…')).toBeInTheDocument();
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
    // The drawing mounts transparent over the handwriting, and fades in only once its pixels have loaded: the opacity
    // really changes on a mounted image, so the browser runs the fade (and fires its transitionend).
    const art = container.querySelector<HTMLImageElement>('[data-page="pg1"] img[src$="p1.webp"]')!;
    expect(art.className).toContain('opacity-0');
    expect(art.getAttribute('aria-hidden')).toBe('true');
    const hand = container.querySelector<HTMLImageElement>('[data-page="pg1"] img:not([src$="p1.webp"])');
    if (hand) expect(hand.className).toContain('opacity-100');
    fireEvent.load(art);
    expect(art.className).toContain('opacity-100');
    expect(art.className).toContain('motion-reduce:transition-none');
    expect(screen.getByAltText('Page 1, drawn')).toBe(art);
    if (hand) expect(hand.className).toContain('opacity-0');
    // Nothing here ever set a timer or an interval.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fades a redrawn page in afresh: the new drawing is a new image that starts transparent', () => {
    const urlFor = (p?: string) => (p ? `https://cdn.test/${p}` : undefined);
    const { container, rerender } = render(<ComesAlive view={stream([drawn(1)])} urlFor={urlFor} presentation="desktop" />);
    const first = container.querySelector<HTMLImageElement>('img[src$="p1.webp"]')!;
    fireEvent.load(first);
    expect(first.className).toContain('opacity-100');
    rerender(<ComesAlive view={stream([{ status: 'ready', asset: { path: 'u/u1/p/c1/img/p1-again.webp', source: 'generated', at: 2 } }])} urlFor={urlFor} presentation="desktop" />);
    const again = container.querySelector<HTMLImageElement>('img[src$="p1-again.webp"]')!;
    expect(again.className).toContain('opacity-0');
    fireEvent.load(again);
    expect(again.className).toContain('opacity-100');
  });

  it('shows page 1 alone while it is drawn first', () => {
    const pilotDoc = applyOps(bookDoc([page(1, { status: 'rendering' }), page(2), page(3)]), [{ op: 'handmade_pilot', pageId: 'pg1' }]);
    const { container } = step(pilotDoc);
    expect(container.querySelector('[data-phase="pilot_drawing"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-slot="handmade-comes-alive"] [data-page]')).toHaveLength(1);
    expect(screen.getByText('Drawing page 1…')).toBeInTheDocument();
    expect(screen.queryByText(/of 3 drawn/)).toBeNull();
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
    // The drawing is there, transparent, before it fades: the fade is a real change of a mounted image.
    const art = document.querySelector<HTMLImageElement>('img[src$="p2.webp"]')!;
    expect(art.className).toContain('opacity-0');
    fireEvent.load(art);
    expect(art.className).toContain('opacity-100');
    expect(studio.runClientAction).not.toHaveBeenCalled();
    fireEvent.transitionEnd(art, { propertyName: 'opacity' });
    expect(onClose).toHaveBeenCalled();
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_reader', immersive: true, intro: true });
  });

  it('redrawing one page of a finished book stays on the bench (the reader opens only when the book is first drawn)', () => {
    const studio = makeFakeStudio({ doc: bookDoc([page(1, drawn(1)), page(2, { ...drawn(2), status: 'rendering' })]) });
    const onClose = vi.fn();
    const urlFor = (p?: string) => (p ? `https://cdn.test/${p}` : undefined);
    const { rerender } = render(<DrawStep studio={studio} presentation="desktop" urlFor={urlFor} onClose={onClose} />);
    (studio as { doc: ComicDoc }).doc = bookDoc([page(1, drawn(1)), page(2, { status: 'ready', asset: { path: 'u/u1/p/c1/img/p2-again.webp', source: 'generated', at: 2 } })]);
    rerender(<DrawStep studio={studio} presentation="desktop" urlFor={urlFor} onClose={onClose} />);
    const art = document.querySelector<HTMLImageElement>('img[src$="p2-again.webp"]')!;
    fireEvent.load(art);
    fireEvent.transitionEnd(art, { propertyName: 'opacity' });
    expect(onClose).not.toHaveBeenCalled();
    expect(studio.runClientAction).not.toHaveBeenCalled();
    expect(screen.getByText('Your book is drawn.')).toBeInTheDocument();
  });

  it('a redraw that failed on a finished book keeps the book drawn, and that page says so with its priced Redraw', async () => {
    const failed = { ...drawn(2), status: 'failed' as const, error: 'The image model was busy.', qc: { score: 0.9, issues: [], checkedAt: 1, handmade: { fit: { score: 0.4, flags: ['thin_lines' as const] } } } };
    const { studio } = step(bookDoc([page(1, drawn(1)), page(2, failed)]));
    expect(screen.getByText('Your book is drawn.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Read your book/ })).toBeInTheDocument();
    expect(screen.getByText('That redraw didn’t finish: this is still its last drawing.')).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Redraw closer to the cover/ })));
    expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_redraw', pageId: 'pg2', quotedUsd: expect.any(Number) });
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
    // The focus lands on the sheet (its close button); Escape closes it and gives the focus back to the toggle.
    expect(screen.getByRole('button', { name: 'Back to the comic page' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Back to the comic page' }), { key: 'Escape' });
    expect(screen.queryByTestId('reader-their-page-sheet')).toBeNull();
    expect(button).toHaveFocus();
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
