// The Layout sheet, the family sheet and the layout card (LAY-1; docs/features/page-compositions.md): the Director's
// pick first, a radiogroup that arrows and [ ] move through, Enter and a tap that lay an undrawn page out (free, with
// Undo), "Same as page N" on a layout that would repeat a neighbour, the kids sheet (three big cards and Try another,
// no fit jargon), a drawn page's Redraw as a direct ask with its price in usage words for people on the allowance (never
// a $), the card's exact Undo, and (LAY-2) the free re-crop of a drawn page made editable, with "Redraw page N to fit
// this layout" where the drawing doesn't fit. Synthetic docs only.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type Panel } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { chooseCompositions, withChoices } from '../../../shared/comic/composition/choose';
import { familyChangeOps, layoutChangeCardFor, pickComposition, undoLayoutChange } from '../../../shared/comic/composition/change';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { makeStudio } from '../board/__fixtures__/sampleDoc';
import type { StudioController } from '../types';
import { LayoutPicker, layoutCopy } from './LayoutSheet';
import { FamilyPicker } from './FamilySheet';
import { LayoutChangeChatCard } from './LayoutChangeCard';
import { framesFor, KIDS_CARDS, layoutSheetView } from './layoutModel';
import { compositionById } from '../../../shared/comic/composition/catalog';
import { cellsOn } from '../../../shared/comic/composition/cells';
import { solvedFor } from '../../../shared/comic/composition/ops';
import { artModeOf } from '../../../shared/comic/doc';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-layouts' } }) }));

const panelsOf = (pageN: number, count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({
    id: `pn_${pageN}_${k + 1}`,
    n: k + 1,
    size: 'medium',
    shot: k === 0 ? 'wide' : 'medium',
    action: `Beat ${k + 1}.`,
    castIds: [],
    lines: []
  })) as Panel[];

/** Three undrawn pages of three panels, laid out by the Director in the Classic family. */
const bookOf = (edit?: (doc: ComicDoc) => void): ComicDoc => {
  const doc = createEmptyDoc('doc_layout_ui', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', layoutFamily: 'classic', layoutVariety: 'varied' };
  doc.pages = [1, 2, 3].map((n) => ({ id: `pg_${n}`, n, summary: `Page ${n}.`, layout: '', panels: panelsOf(n, 3), render: emptyRender(), balloons: [] }) as unknown as Page);
  doc.pages = withChoices(doc.pages, chooseCompositions(doc, { family: 'classic' }));
  edit?.(doc);
  return doc;
};

const drawn = (doc: ComicDoc, pageId: string): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (p.id === pageId ? { ...p, render: { ...p.render, status: 'ready', asset: { path: `u/proj/pages/${pageId}.png`, w: 1000, h: 1500 } } } : p)) as Page[]
});

const studioFor = (doc: ComicDoc, caps: StudioCaps = DEFAULT_CAPS, act: StudioController['act'] = vi.fn(async () => ({ ok: true, gated: false }) as never)) =>
  makeStudio(doc, { caps, patch: vi.fn(async () => undefined), act });

const patches = (studio: StudioController) => (studio.patch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as DocOp[]);
const radios = () => within(screen.getByRole('radiogroup')).getAllByRole('radio');
const checked = () => radios().find((r) => r.getAttribute('aria-checked') === 'true')!;

/** No hue, accent, spark or status colour on the cards, the price or the Redraw button. */
const COLOUR = /--ds-(?:hue|accent|spark|art|success|warning|danger|info|wash)|\b(?:text|bg|border)-(?:red|amber|green|emerald|orange|blue|sky|rose|ds-hue)/;

beforeEach(() => resetUsageStatus());
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

describe('layoutSheetView: the options for one page', () => {
  it("puts the Director's pick first; every option fits the page's panel count", () => {
    const doc = bookOf();
    const view = layoutSheetView(doc, doc.pages[1]);
    expect(view.lock).toBeNull();
    expect(view.options[0].pick).toBe(true);
    expect(view.options.every((o) => o.entry.panels === 3)).toBe(true);
    expect(new Set(view.options.map((o) => o.key)).size).toBe(view.options.length);
    expect(view.options[0].why.startsWith(`${view.options[0].name}: `)).toBe(true);
  });

  it('marks a layout that would repeat the page before it "Same as page 1" and ranks it after the others', () => {
    const base = bookOf();
    const other = layoutSheetView(base, base.pages[1]).options.find((o) => !o.pick && !o.current && o.sameAs === null)!;
    const op = pickComposition(base, base.pages[0], other.entry)!;
    const doc = applyOps(base, [op]);
    const view = layoutSheetView(doc, doc.pages[1]);
    const same = view.options.find((o) => o.key === other.key)!;
    expect(same.sameAs).toBe(1);
    const firstSame = view.options.findIndex((o) => o.sameAs !== null && !o.pick && !o.current);
    const lastFree = view.options.map((o) => o.sameAs === null).lastIndexOf(true);
    expect(firstSame).toBeGreaterThan(lastFree);
  });

  it('kids get three cards from the calm families and no More layouts', () => {
    const doc = bookOf();
    const view = layoutSheetView(doc, doc.pages[1], { kids: true });
    expect(view.options.length).toBeLessThanOrEqual(KIDS_CARDS);
    expect(view.more).toBe(0);
    expect(view.options.every((o) => o.entry.energy <= 3)).toBe(true);
  });

  it('a page whose frames were placed by hand, and an empty page, are locked with their words', () => {
    const doc = bookOf((d) => {
      d.pages[2] = { ...d.pages[2], panels: [] };
    });
    expect(layoutSheetView(doc, doc.pages[2]).lock).toBe('empty');
    expect(layoutSheetView(doc, doc.pages[2]).options).toEqual([]);
  });
});

describe('LayoutPicker: an undrawn page', () => {
  it('is a radiogroup: arrows and ] move the choice, Enter lays the page out through one page_composition op', () => {
    const doc = bookOf();
    const studio = studioFor(doc);
    render(<LayoutPicker studio={studio} pageId="pg_2" byok={false} />);
    expect(screen.getByRole('radiogroup', { name: 'Layouts for page 2' })).toBeTruthy();
    const first = checked();
    expect(first.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const second = checked();
    expect(second).not.toBe(first);
    fireEvent.keyDown(second, { key: ']' });
    const third = checked();
    expect(third).not.toBe(second);
    expect(patches(studio)).toHaveLength(0);
    fireEvent.keyDown(third, { key: 'Enter' });
    const ops = patches(studio);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toEqual([expect.objectContaining({ op: 'page_composition', pageId: 'pg_2', composition: expect.objectContaining({ id: third.getAttribute('data-key'), by: 'person' }) })]);
    expect(screen.getByRole('status').textContent).toMatch(/^Page 2 is now /);
  });

  it('a tap on a card lays the page out; Shuffle asks the chooser for another; nothing is priced', () => {
    const doc = bookOf();
    const studio = studioFor(doc);
    render(<LayoutPicker studio={studio} pageId="pg_2" byok={false} />);
    const card = radios()[1];
    fireEvent.click(card);
    expect(patches(studio)[0][0]).toMatchObject({ op: 'page_composition', pageId: 'pg_2' });
    fireEvent.click(screen.getByTestId('layout-shuffle'));
    expect(patches(studio)).toHaveLength(2);
    expect(screen.getByTestId('layout-picker').textContent).not.toMatch(/\$|usage/);
  });

  it('under reduced motion no card or button eases (the popover reveal and the first focus start no transition)', () => {
    render(<LayoutPicker studio={studioFor(bookOf())} pageId="pg_2" byok={false} />);
    expect(screen.getByTestId('layout-picker').className.split(/\s+/)).toContain('motion-reduce:[&_button]:transition-none');
    cleanup();
    render(<FamilyPicker studio={studioFor(bookOf())} />);
    expect(screen.getByTestId('family-picker').className.split(/\s+/)).toContain('motion-reduce:[&_button]:transition-none');
  });

  it('shows "Same as page 1" on a card that repeats page 1, dimmed', () => {
    const base = bookOf();
    const other = layoutSheetView(base, base.pages[1]).options.find((o) => !o.pick && !o.current && o.sameAs === null)!;
    const doc = applyOps(base, [pickComposition(base, base.pages[0], other.entry)!]);
    render(<LayoutPicker studio={studioFor(doc)} pageId="pg_2" byok={false} />);
    const escaped = other.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const card = screen.getByRole('radio', { name: new RegExp(`^${escaped}\\..*Same as page 1`) });
    expect(card.getAttribute('data-same')).toBe('1');
    // The picture recedes; the words keep their full ink so "Same as page 1" stays readable (4.5:1).
    expect(card.querySelector('svg')?.getAttribute('class')).toMatch(/opacity-60/);
    expect(card.className).not.toMatch(/opacity-/);
    expect(card.textContent).toContain('Same as page 1');
    // A card's name and note wrap; no card cuts its words with an ellipsis.
    for (const span of Array.from(card.querySelectorAll(':scope > span'))) {
      expect(span.className).not.toMatch(/\btruncate\b/);
      expect(span.className).toMatch(/\[overflow-wrap:anywhere\]/);
    }
  });

  it('kids: three big cards, "Try another", plain words, no fit jargon and no "child", age or name', () => {
    const doc = bookOf();
    render(<LayoutPicker studio={studioFor(doc, { ...DEFAULT_CAPS, youngCreator: true as const })} pageId="pg_2" byok={false} />);
    expect(radios().length).toBeLessThanOrEqual(KIDS_CARDS);
    expect(screen.getByRole('radiogroup', { name: 'Ways to lay out page 2' })).toBeTruthy();
    expect(screen.getByTestId('layout-shuffle').textContent).toContain('Try another');
    const text = screen.getByTestId('layout-picker').textContent ?? '';
    expect(text).not.toMatch(/Tight|Too full|More layouts|\bFits\b/);
    expect(text).not.toMatch(/\bchild|\bages?\b|\bkids?\b|\byoung/i);
  });

  it('kids: the words are about where the panels go, never a "look" (that is the style of the art)', () => {
    const young = { ...DEFAULT_CAPS, youngCreator: true as const };
    const planned = bookOf();
    const { unmount } = render(<LayoutPicker studio={studioFor(planned, young)} pageId="pg_2" byok={false} />);
    expect(screen.getByRole('heading', { name: 'Panels on page 2' })).toBeTruthy();
    expect(screen.getByTestId('layout-picker').textContent).not.toMatch(/\blooks?\b/i);
    unmount();
    const done = drawn(bookOf(), 'pg_2');
    render(<LayoutPicker studio={studioFor(done, young)} pageId="pg_2" byok={false} />);
    expect(screen.getByTestId('layout-picker')).toHaveTextContent('Page 2 is drawn. Pick another way to place the panels, then draw it again.');
    expect(layoutCopy(true, 2).recrop).toBe('Page 2 is drawn. Pick another way to place the panels and the picture is cut to fit, free.');
    expect(layoutCopy(true, 2).nothing).toBe('Nothing else fits this page.');
    // Every line of the plain sheet keeps its own words.
    expect(layoutCopy(false, 2)).toMatchObject({ heading: 'Layout · page 2', nothing: 'No other layout fits this page.' });
  });
});

describe('LayoutPicker: a drawn page', () => {
  it('previews a layout; Redraw is the direct ask: the layout, then render_pages with force and the quoted price', async () => {
    const doc = drawn(bookOf(), 'pg_2');
    const studio = studioFor(doc, { ...DEFAULT_CAPS, byok: true });
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    expect(screen.getByText(/Page 2 is drawn/)).toBeTruthy();
    expect(screen.queryByTestId('layout-redraw')).toBeNull();
    fireEvent.click(radios().find((r) => r.getAttribute('aria-checked') !== 'true')!);
    expect(patches(studio)).toHaveLength(0);
    const redraw = screen.getByTestId('layout-redraw');
    expect(redraw.textContent).toMatch(/Redraw page 2 to this layout≈ \$\d/);
    expect(redraw.innerHTML).not.toMatch(COLOUR);
    await act(async () => {
      fireEvent.click(within(redraw).getByRole('button'));
    });
    expect(patches(studio)[0][0]).toMatchObject({ op: 'page_composition', pageId: 'pg_2' });
    const call = (studio.act as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call).toMatchObject({ type: 'render_pages', pageIds: ['pg_2'], force: true });
    expect(typeof call.quotedUsd).toBe('number');
  });

  it('people on the allowance read the price as a share of their usage, never $; a refusal puts the old layout back', async () => {
    showUsagePrices(1);
    const doc = drawn(bookOf(), 'pg_2');
    const studio = studioFor(doc, DEFAULT_CAPS, vi.fn(async () => ({ ok: false, gated: false }) as never));
    render(<LayoutPicker studio={studio} pageId="pg_2" byok={false} />);
    fireEvent.click(radios().find((r) => r.getAttribute('aria-checked') !== 'true')!);
    const redraw = screen.getByTestId('layout-redraw');
    expect(redraw.textContent).not.toContain('$');
    expect(redraw.textContent).toMatch(/usage/);
    await act(async () => {
      fireEvent.click(within(redraw).getByRole('button'));
    });
    const calls = patches(studio);
    expect(calls).toHaveLength(2);
    expect(calls[1][0]).toMatchObject({ op: 'page_composition', pageId: 'pg_2', restore: { layout: doc.pages[1].layout } });
    expect((studio.patch as ReturnType<typeof vi.fn>).mock.calls[1][1]).toMatchObject({ undo: false });
    expect(screen.getByRole('status').textContent).toBe("Page 2 wasn't redrawn, so its layout is back as it was.");
  });

  it('a redraw with no answer keeps the new layout and says it may still be drawing', async () => {
    for (const out of [{ lost: true }, { aborted: true }, { unanswered: true, error: "Couldn't reach the studio server." }]) {
      const doc = drawn(bookOf(), 'pg_2');
      const studio = studioFor(doc, DEFAULT_CAPS, vi.fn(async () => ({ ok: false, gated: false, retryable: true, ...out }) as never));
      const { unmount } = render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
      fireEvent.click(radios().find((r) => r.getAttribute('aria-checked') !== 'true')!);
      await act(async () => {
        fireEvent.click(within(screen.getByTestId('layout-redraw')).getByRole('button'));
      });
      expect(patches(studio)).toHaveLength(1);
      expect(screen.getByRole('status').textContent).toBe('The connection dropped. Page 2 may still be drawing. It shows here when it lands.');
      unmount();
    }
  });

  it('a redraw the server turns down says why, and that the old layout is back', async () => {
    const doc = drawn(bookOf(), 'pg_2');
    const studio = studioFor(doc, DEFAULT_CAPS, vi.fn(async () => ({ ok: false, gated: false, refused: true, code: 'BILLING_DENIED', error: 'Not enough credit.' }) as never));
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    fireEvent.click(radios().find((r) => r.getAttribute('aria-checked') !== 'true')!);
    await act(async () => {
      fireEvent.click(within(screen.getByTestId('layout-redraw')).getByRole('button'));
    });
    expect(patches(studio)).toHaveLength(2);
    expect(screen.getByRole('status').textContent).toBe("Not enough left for this drawing. The chat says how to go on. Page 2 wasn't redrawn, so its layout is back as it was.");
  });

  it('a layout that fails to save never spends: no redraw, and the note says so', async () => {
    const doc = drawn(bookOf(), 'pg_2');
    const actFn = vi.fn(async () => ({ ok: true, gated: false }) as never);
    const studio = makeStudio(doc, {
      caps: DEFAULT_CAPS,
      act: actFn,
      patch: vi.fn(async (_ops: DocOp[], opts?: { onFailed?: () => void }) => {
        opts?.onFailed?.();
      }) as unknown as StudioController['patch']
    });
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    fireEvent.click(radios().find((r) => r.getAttribute('aria-checked') !== 'true')!);
    await act(async () => {
      fireEvent.click(within(screen.getByTestId('layout-redraw')).getByRole('button'));
    });
    expect(actFn).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe("That layout didn't save, so page 2 wasn't redrawn. Try again.");
  });

  it('a redraw that waits for Approve says the page shows the new layout until then, and Undo puts the old one back', async () => {
    const doc = drawn(bookOf(), 'pg_2');
    const studio = studioFor(doc, DEFAULT_CAPS, vi.fn(async () => ({ ok: false, gated: true }) as never));
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    const other = radios().find((r) => r.getAttribute('aria-checked') !== 'true')!;
    fireEvent.click(other);
    await act(async () => {
      fireEvent.click(within(screen.getByTestId('layout-redraw')).getByRole('button'));
    });
    expect(patches(studio)).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toMatch(/^Waiting for your Approve in the chat\. Page 2 shows .+ until it is redrawn; Undo puts its old layout back\.$/);
  });

  it('a page drawing now shows why its layout waits, and no layouts to pick', () => {
    const doc = bookOf();
    doc.pages[1] = { ...doc.pages[1], render: { ...doc.pages[1].render, status: 'rendering' } } as Page;
    render(<LayoutPicker studio={studioFor(doc)} pageId="pg_2" byok />);
    expect(screen.getByText('Page 2 is drawing now, so its layout waits. Ask again when the drawing is done.')).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});

/** A drawn page made editable: shown in frames at its layout's own shapes, cut by detection. */
const editable = (doc: ComicDoc, pageId: string): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((page) => {
    if (page.id !== pageId) return page;
    const boxes = framesFor(doc, page, compositionById(page.composition?.id)!, page.composition?.params);
    return {
      ...page,
      artMode: 'panels',
      panels: page.panels.map((p, k) => ({ ...p, frame: { box: boxes[k] } })),
      render: {
        ...page.render,
        status: 'ready',
        asset: { path: `u/proj/pages/${pageId}.png`, source: 'generated', at: 1, w: 1000, h: 1500 },
        cuts: { status: 'ok', by: 'detect', at: 1, cuts: page.panels.map((p, k) => ({ panelId: p.id, drawn: k + 1, box: boxes[k], conf: 0.9 })) }
      }
    } as Page;
  })
});

const COMPOSED = { ...DEFAULT_CAPS, byok: true, composedPages: true } as StudioCaps;

describe('LayoutPicker: a drawn page made editable (LAY-2 re-crop)', () => {
  it('re-crops on a tap: free, one page_composition op, nothing spent; each card says whether the drawing fits', () => {
    const doc = editable(bookOf(), 'pg_2');
    const studio = studioFor(doc, COMPOSED);
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    expect(screen.getByText(/Page 2 is drawn and its panels are editable/)).toBeTruthy();
    expect(checked().getAttribute('data-drawing')).toBe('fits');
    expect(checked().getAttribute('aria-label')).toContain('Fits the drawing');
    expect(radios().every((r) => r.hasAttribute('data-drawing'))).toBe(true);
    fireEvent.click(radios().find((r) => r.getAttribute('aria-checked') !== 'true')!);
    expect(patches(studio)).toHaveLength(1);
    expect(patches(studio)[0][0]).toMatchObject({ op: 'page_composition', pageId: 'pg_2' });
    expect(studio.act).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toMatch(/^Page 2 is re-cropped as /);
    expect(screen.queryByTestId('layout-redraw')).toBeNull();
  });

  it('a re-crop the drawing does not fit offers "Redraw page 2 to fit this layout" with its price: a direct ask, no colour', async () => {
    const base = editable(bookOf(), 'pg_2');
    const misfit = layoutSheetView(base, base.pages[1], { more: true }).options.find((o) => o.drawing?.word === 'Needs a redraw to fit')!;
    expect(misfit).toBeTruthy();
    const doc = applyOps(base, [pickComposition(base, base.pages[1], misfit.entry, misfit.params)!]);
    expect(layoutSheetView(doc, doc.pages[1]).options.find((o) => o.current)?.drawing?.word).toBe('Needs a redraw to fit');
    const studio = studioFor(doc, COMPOSED);
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    expect(screen.getByTestId('layout-preview').textContent).toMatch(/Needs a redraw to fit · ≈ \$\d/);
    const fit = screen.getByTestId('layout-redraw-fit');
    expect(fit.textContent).toMatch(/Redraw page 2 to fit this layout≈ \$\d/);
    expect(fit.innerHTML).not.toMatch(COLOUR);
    await act(async () => {
      fireEvent.click(within(fit).getByRole('button'));
    });
    expect(patches(studio)).toHaveLength(0);
    const call = (studio.act as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call).toMatchObject({ type: 'render_pages', pageIds: ['pg_2'], force: true });
    expect(typeof call.quotedUsd).toBe('number');
    expect(screen.getByRole('status').textContent).toMatch(/^Redrawing page 2 as /);
  });

  /** An editable page of a book without cells (lettering in the art), re-cropped to a layout its drawing doesn't fit. */
  const misfitNoCells = () => {
    const base = editable(bookOf((d) => void (d.format = { ...d.format, lettering: 'in_art' })), 'pg_2');
    expect(cellsOn(base, COMPOSED)).toBe(false);
    const misfit = layoutSheetView(base, base.pages[1], { more: true }).options.find((o) => o.drawing?.word === 'Needs a redraw to fit')!;
    expect(misfit).toBeTruthy();
    const doc = applyOps(base, [pickComposition(base, base.pages[1], misfit.entry, misfit.params)!]);
    // The re-crop moved only the frames: the sentence the drawing follows is still the old layout's.
    expect(doc.pages[1].layout).toBe(base.pages[1].layout);
    return { doc, misfit };
  };

  it('without cells, Redraw to fit first takes the layout’s sentence and leaves the frames, so the page redraws as the picked layout', async () => {
    const { doc, misfit } = misfitNoCells();
    const studio = studioFor(doc, COMPOSED);
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    await act(async () => {
      fireEvent.click(within(screen.getByTestId('layout-redraw-fit')).getByRole('button'));
    });
    const [ops] = patches(studio);
    expect(patches(studio)).toHaveLength(1);
    expect(ops[0]).toEqual({ op: 'page_frames', pageId: 'pg_2', artMode: null });
    expect(ops[1]).toMatchObject({ op: 'page_composition', pageId: 'pg_2', composition: { id: misfit.entry.id } });
    const page = applyOps(doc, ops).pages[1];
    expect(artModeOf(page)).toBe('page');
    expect(page.composition?.id).toBe(misfit.entry.id);
    expect(page.layout).toBe(solvedFor(doc, doc.pages[1], doc.pages[1].composition!)!.layout);
    expect(page.layout).not.toBe(doc.pages[1].layout);
    const call = (studio.act as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call).toMatchObject({ type: 'render_pages', pageIds: ['pg_2'], force: true });
    expect(typeof call.quotedUsd).toBe('number');
    expect(screen.getByRole('status').textContent).toMatch(/^Redrawing page 2 as /);
  });

  it('without cells, a refused redraw puts the frames and the old sentence back at once', async () => {
    const { doc } = misfitNoCells();
    const studio = studioFor(doc, COMPOSED, vi.fn(async () => ({ ok: false, gated: false }) as never));
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    await act(async () => {
      fireEvent.click(within(screen.getByTestId('layout-redraw-fit')).getByRole('button'));
    });
    const [ops, back] = patches(studio);
    expect((studio.patch as ReturnType<typeof vi.fn>).mock.calls[1][1]).toMatchObject({ undo: false });
    const page = applyOps(applyOps(doc, ops), back).pages[1];
    expect(page.artMode).toBe('panels');
    expect(page.layout).toBe(doc.pages[1].layout);
    expect(page.panels.map((p) => p.frame)).toEqual(doc.pages[1].panels.map((p) => p.frame));
    expect(screen.getByRole('status').textContent).toBe("Page 2 wasn't redrawn, so its layout is back as it was.");
  });

  it('without cells, a redraw with no answer keeps the page as it was laid out and says it may still be drawing', async () => {
    const { doc } = misfitNoCells();
    const studio = studioFor(doc, COMPOSED, vi.fn(async () => ({ ok: false, gated: false, lost: true, retryable: true }) as never));
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    await act(async () => {
      fireEvent.click(within(screen.getByTestId('layout-redraw-fit')).getByRole('button'));
    });
    expect(patches(studio)).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toBe('The connection dropped. Page 2 may still be drawing. It shows here when it lands.');
  });

  it('a save that fails spends nothing', async () => {
    const { doc } = misfitNoCells();
    const studio = makeStudio(doc, {
      caps: COMPOSED,
      patch: vi.fn(async (_ops: DocOp[], opts?: { onFailed?: () => void }) => opts?.onFailed?.()) as never,
      act: vi.fn(async () => ({ ok: true, gated: false }) as never)
    });
    render(<LayoutPicker studio={studio} pageId="pg_2" byok />);
    await act(async () => {
      fireEvent.click(within(screen.getByTestId('layout-redraw-fit')).getByRole('button'));
    });
    expect(studio.act).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toMatch(/wasn't redrawn/);
  });
});

describe('FamilyPicker', () => {
  it('lists every family this kind of book has pages for (kids: three) and Use applies the same ops arrange_book commits', () => {
    const doc = bookOf();
    const studio = studioFor(doc);
    const { unmount } = render(<FamilyPicker studio={studio} />);
    expect(within(screen.getByRole('radiogroup', { name: 'Page family' })).getAllByRole('radio')).toHaveLength(8);
    fireEvent.click(screen.getByRole('radio', { name: /Cinematic/ }));
    fireEvent.click(screen.getByTestId('family-use'));
    expect(patches(studio)[0]).toEqual(familyChangeOps(doc, 'cinematic', 'varied').ops);
    unmount();
    render(<FamilyPicker studio={studioFor(doc, { ...DEFAULT_CAPS, youngCreator: true as const })} />);
    expect(within(screen.getByRole('radiogroup', { name: 'How the pages look' })).getAllByRole('radio').map((r) => r.textContent?.replace(/ · now$/, ''))).toEqual([
      expect.stringMatching(/^Picture book/),
      expect.stringMatching(/^Quiet/),
      expect.stringMatching(/^Classic/)
    ]);
    expect(screen.queryByText('Bold')).toBeNull();
  });
});

describe('LayoutChangeChatCard', () => {
  it('shows each page before → after and Undo puts the pages back exactly while they are as the change left them', () => {
    const before = bookOf();
    const { ops } = familyChangeOps(before, 'cinematic', 'varied');
    const after = applyOps(before, ops);
    const card = layoutChangeCardFor('lc_1', before, after, before.pages.map((p) => p.id), { before: 'classic', after: 'cinematic', variety: 'varied', beforeVariety: 'varied' })!;
    const studio = studioFor(after);
    const { unmount } = render(<LayoutChangeChatCard card={card} studio={studio} />);
    expect(screen.getByText('Pages: Classic → Cinematic, varied')).toBeTruthy();
    expect(screen.getAllByRole('listitem').length).toBe(card.changes.length);
    fireEvent.click(screen.getByTestId('layout-change-undo'));
    expect(patches(studio)[0]).toEqual(undoLayoutChange(card));
    unmount();
    // The pages moved on since: the card can no longer undo here.
    const moved = applyOps(after, [{ op: 'format', patch: { layoutFamily: 'quiet' } }]);
    render(<LayoutChangeChatCard card={card} studio={studioFor(moved)} />);
    expect(screen.queryByTestId('layout-change-undo')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/can no longer be undone/);
  });
});
