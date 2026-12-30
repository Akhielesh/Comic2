// BookTimeline: the video-editor style dock (timeline.md §4.2, §7 client).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { emptyRender, type ComicDoc } from '../../../shared/comic/doc';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { BookTimeline, DOCK_OPEN_KEY, LONG_PRESS_MS, dragShift, dropIndex, stripScrollDelta } from './BookTimeline';
import { BoardPane } from '../board/BoardPane';
import { makeStudio } from '../board/__fixtures__/sampleDoc';
import { computeAccessibleName } from 'dom-accessibility-api';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { clipThumbWidth } from './TimelineClip';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { formatUsd } from '../../../shared/comic/models';
import { quoteRenderPages } from '../../../shared/comic/plan';
import { OPEN_HISTORY_EVENT, type OpenHistoryRequest } from '../history/openHistory';
import type { StudioTab } from '../types';
import { BOOK_SIZE_KEY, bookThumbMax } from './useBookPanelSize';
import { LIFTED, REFUSE, SETTLE, TONE_CHIP_ON_ART } from '../../chat/studioDesign';
import { __resetFeel, TICK_MS } from '../mobile/feedback';

const setWidth = (w: number) => Object.defineProperty(window, 'innerWidth', { value: w, configurable: true, writable: true });

const options = () => screen.getAllByRole('option');
/** Clips are named by their own content (no aria-label that could drift from the visible text). */
const nameOf = (el: Element) => computeAccessibleName(el);
const optionNamed = (re: RegExp) => options().find((o) => re.test(nameOf(o)))!;
const lastPatch = (studio: ReturnType<typeof makeFakeStudio>) => studio.patch.mock.calls[studio.patch.mock.calls.length - 1];

const setup = (doc: ComicDoc = makeSampleDoc(), extra: Parameters<typeof makeFakeStudio>[0] = {}, props: Partial<React.ComponentProps<typeof BookTimeline>> = {}) => {
  const studio = makeFakeStudio({ doc, tab: 'pages', ...extra });
  const utils = render(<BookTimeline studio={studio} reorderActivation="immediate" {...props} />);
  return { studio, ...utils };
};

beforeEach(() => {
  // Admin / own-key wording (dollars); governed users have their own tests.
  showDollarPrices();
  setWidth(1280);
  try {
    window.localStorage.clear();
    // The strip is closed until the person opens it; these tests are about the open one.
    window.localStorage.setItem(DOCK_OPEN_KEY, '1');
  } catch {
    /* ignore */
  }
});
afterEach(() => {
  setWidth(1024);
  resetUsageStatus();
});

describe('BookTimeline', () => {
  it('resizes real thumbnails with the keyboard, persists the size, and never edits the comic', () => {
    const { studio, unmount } = setup();
    const handle = screen.getByRole('separator', { name: 'Resize book panel' });
    expect(handle).toHaveAttribute('aria-orientation', 'horizontal');
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(handle).toHaveAttribute('aria-valuenow', '80');
    expect(document.querySelector('[data-timeline-thumb]')).toHaveStyle({ height: '80px' });
    expect(localStorage.getItem(`${BOOK_SIZE_KEY}.wide`)).toBe('80');
    expect(studio.patch).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
    unmount();
    setup();
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '80');
  });

  it('drags upward to enlarge, commits only on release, and Escape or a cancelled pointer restores the starting size', () => {
    const { studio } = setup();
    const handle = screen.getByRole('separator');
    fireEvent.pointerDown(handle, { pointerId: 4, button: 0, isPrimary: true, clientY: 400 });
    fireEvent.pointerMove(window, { pointerId: 4, clientY: 360 });
    expect(localStorage.getItem(`${BOOK_SIZE_KEY}.wide`)).toBeNull();
    fireEvent.pointerUp(window, { pointerId: 4, clientY: 360 });
    expect(handle).toHaveAttribute('aria-valuenow', '104');
    expect(localStorage.getItem(`${BOOK_SIZE_KEY}.wide`)).toBe('104');
    fireEvent.pointerDown(handle, { pointerId: 5, button: 0, isPrimary: true, clientY: 400 });
    fireEvent.pointerMove(window, { pointerId: 5, clientY: 300 });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(handle).toHaveAttribute('aria-valuenow', '104');
    fireEvent.pointerDown(handle, { pointerId: 6, button: 0, isPrimary: true, clientY: 400 });
    fireEvent.pointerCancel(window, { pointerId: 6 });
    expect(handle).toHaveAttribute('aria-valuenow', '104');
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('clamps at keyboard limits, resets with Enter, and leaves compact editor strips unchanged', () => {
    const { unmount } = setup();
    const handle = screen.getByRole('separator');
    fireEvent.keyDown(handle, { key: 'End' });
    expect(handle.getAttribute('aria-valuenow')).toBe(handle.getAttribute('aria-valuemax'));
    fireEvent.keyDown(handle, { key: 'Home' });
    fireEvent.keyDown(handle, { key: 'ArrowDown', shiftKey: true });
    expect(handle).toHaveAttribute('aria-valuenow', '48');
    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(handle).toHaveAttribute('aria-valuenow', '64');
    unmount();
    setup(makeSampleDoc(), {}, { compact: true });
    expect(screen.queryByRole('separator')).toBeNull();
    expect(document.querySelector('[data-timeline-thumb]')).toHaveStyle({ height: '52px' });
  });

  it('keeps separate phone preferences and caps a large saved size when the board is short', () => {
    localStorage.setItem(`${BOOK_SIZE_KEY}.wide`, '220');
    localStorage.setItem(`${BOOK_SIZE_KEY}.phone`, '120');
    localStorage.setItem(DOCK_OPEN_KEY, '1');
    const studio = makeFakeStudio({ doc: makeSampleDoc(), tab: 'pages' });
    const tree = (w: number, h: number) => <FormFactorProvider value={formFactorFor({ w, h, coarse: true })}><BookTimeline studio={studio} /></FormFactorProvider>;
    const { rerender } = render(tree(1440, 1000));
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '220');
    rerender(tree(320, 568));
    expect(Number(screen.getByRole('separator').getAttribute('aria-valuenow'))).toBeLessThanOrEqual(bookThumbMax(472));
    rerender(tree(844, 390));
    expect(Number(screen.getByRole('separator').getAttribute('aria-valuenow'))).toBeLessThanOrEqual(bookThumbMax(294));
    expect(localStorage.getItem(`${BOOK_SIZE_KEY}.phone`)).toBe('120');
    rerender(tree(1440, 1000));
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '220');
  });

  it('scrolls the rail with a vertical wheel and smooth controls without scrolling its parent', () => {
    setup();
    const rail = screen.getByRole('listbox').parentElement!;
    Object.defineProperties(rail, { clientWidth: { value: 300 }, scrollWidth: { value: 900 } });
    fireEvent.scroll(rail);
    expect(screen.getByRole('button', { name: 'Scroll to earlier pages' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Scroll to later pages' })).toBeEnabled();
    fireEvent.wheel(rail, { deltaY: 80, deltaMode: 0 });
    expect(rail.scrollLeft).toBe(80);
    expect(rail.parentElement!.scrollTop).toBe(0);
    const scrollTo = vi.fn();
    rail.scrollTo = scrollTo;
    fireEvent.click(screen.getByRole('button', { name: 'Scroll to later pages' }));
    expect(scrollTo).toHaveBeenCalledWith({ left: 320, behavior: 'smooth' });
    fireEvent.wheel(rail, { deltaY: 80, ctrlKey: true });
    expect(rail.scrollLeft).toBe(80);
  });

  it('uses instant step scrolling when reduced motion is requested', () => {
    render(<FormFactorProvider value={{ ...formFactorFor({ w: 1280, h: 800, coarse: false }), reducedMotion: true }}>
      <BookTimeline studio={makeFakeStudio({ doc: makeSampleDoc(), tab: 'pages' })} />
    </FormFactorProvider>);
    const rail = screen.getByRole('listbox').parentElement!;
    Object.defineProperties(rail, { clientWidth: { value: 300 }, scrollWidth: { value: 900 } });
    rail.scrollTo = vi.fn();
    fireEvent.scroll(rail);
    fireEvent.click(screen.getByRole('button', { name: 'Scroll to later pages' }));
    expect(rail.scrollTo).toHaveBeenCalledWith({ left: 240, behavior: 'auto' });
  });

  it('shows the book in order: the cover, then every page, and nothing that is not in it', () => {
    setup();
    const listbox = screen.getByRole('listbox', { name: 'Book timeline' });
    expect(listbox.getAttribute('aria-orientation')).toBe('horizontal');
    expect(listbox.getAttribute('aria-roledescription')).toBe('page timeline');
    const labels = options().map((o) => nameOf(o));
    for (const o of options()) expect(o).not.toHaveAttribute('aria-label');
    expect(labels[0]).toMatch(/^Cover, planned/);
    expect(labels[1]).toMatch(/^Page 1, ready/);
    expect(labels[2]).toMatch(/^Page 2, planned/);
    expect(labels[3]).toMatch(/^Page 3, failed/);
    expect(labels).toHaveLength(4);
    // Roving focus: exactly one tab stop.
    expect(options().filter((o) => o.tabIndex === 0)).toHaveLength(1);
  });

  it('one Add menu holds a blank page and the pages the studio makes by itself; the ones in the book leave it', () => {
    const doc = makeSampleDoc({ book: { titlePage: true, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true } });
    const { studio } = setup(doc);
    expect(nameOf(options()[1])).toBe('Title page, made by software');
    const openAdd = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add to the book' }));
      return screen.getByRole('menu', { name: 'Add to the book' });
    };
    expect(within(openAdd()).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Blank page at the end', '“The End”', 'Back cover']);
    fireEvent.click(screen.getByRole('menuitem', { name: '“The End”' }));
    expect(lastPatch(studio)[0]).toEqual([{ op: 'book', patch: { endPage: true } }]);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(within(openAdd()).getByRole('menuitem', { name: 'Blank page at the end' }));
    expect(lastPatch(studio)[0]).toEqual([expect.objectContaining({ op: 'page_insert', after: 3 })]);
  });

  it('no price, no spend and no version count anywhere on the strip', () => {
    const doc = makeSampleDoc();
    doc.spend = { ...doc.spend, totalUsd: 2.84, entries: [{ id: 'e1', at: 1, kind: 'page', target: 'page:pg_1', usd: 0.17 } as never] };
    const { container } = setup(doc);
    expect(container.textContent).not.toMatch(/\$|usage|\d+ versions?|\bv\d/);
    for (const o of options()) expect(o.title).not.toMatch(/\$|usage|v\d|Redraw|Draw /);
  });

  it('what an older strip left behind never opens this one, and opening it on another tab lasts only there', () => {
    window.localStorage.clear();
    window.localStorage.setItem('comicstudio.timeline.dock', '1');
    const studio = makeFakeStudio({ doc: makeSampleDoc(), tab: 'pages' });
    const { rerender } = render(<BookTimeline studio={studio} />);
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Book' }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    // Another tab has its whole height: open on Pages says nothing about it.
    const at = (tab: StudioTab) => rerender(<BookTimeline studio={{ ...studio, tab } as typeof studio} />);
    at('style');
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Book' }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    at('cast');
    expect(screen.queryByRole('listbox')).toBeNull();
    at('style');
    expect(screen.queryByRole('listbox')).toBeNull();
    at('pages');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('Alt+→ moves a page (pages_reorder) with an undo toast; Undo sends the inverse without a new undo entry', () => {
    const { studio } = setup();
    fireEvent.keyDown(optionNamed(/^Page 1,/), { key: 'ArrowRight', altKey: true });
    expect(lastPatch(studio)[0]).toEqual([{ op: 'pages_reorder', order: ['pg_2', 'pg_1', 'pg_3'] }]);
    expect(screen.getByText('Moved page 1 → 2')).toBeInTheDocument();
    expect(screen.getByText('Page 1 moved to position 2.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    // The exact inverse (shared undo.ts): the old order, plus the old pageCount when the op synced it.
    expect(lastPatch(studio)[0][0]).toEqual({ op: 'pages_reorder', order: ['pg_1', 'pg_2', 'pg_3'] });
    expect(lastPatch(studio)[1]).toMatchObject({ undo: false });
  });

  it('Delete removes a page with Undo; Undo restores it at its number', () => {
    const { studio } = setup();
    fireEvent.keyDown(optionNamed(/^Page 1,/), { key: 'Delete' });
    const [ops] = lastPatch(studio);
    expect(ops).toEqual([{ op: 'page_delete', id: 'pg_1', deletedAt: expect.any(Number) }]);
    expect(screen.getByText('Page 1 deleted')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(lastPatch(studio)[0][0]).toEqual({ op: 'page_restore', id: 'pg_1', n: 1 });
  });

  it('a page that is drawing cannot be deleted or duplicated — it says why and sends nothing', () => {
    const doc = makeSampleDoc();
    doc.pages[1] = { ...doc.pages[1], render: { status: 'rendering', history: [] } };
    const { studio } = setup(doc);
    const busy = optionNamed(/^Page 2,/);
    expect(busy.getAttribute('aria-busy')).toBe('true');
    fireEvent.keyDown(busy, { key: 'Delete' });
    fireEvent.keyDown(busy, { key: 'd' });
    expect(studio.patch).not.toHaveBeenCalled();
    expect(screen.getByText(/Page 2 is still drawing — duplicate it when it's done\./)).toBeInTheDocument();
  });

  it('Enter opens the page; V opens its versions; D duplicates; I inserts after', () => {
    const doc = makeSampleDoc();
    doc.pages[0].render = { ...doc.pages[0].render, history: [{ path: 'u/x/p/pg_1-old.webp', source: 'generated', at: 1 }] };
    const { studio } = setup(doc);
    const p1 = optionNamed(/^Page 1,/);
    fireEvent.keyDown(p1, { key: 'Enter' });
    expect(studio.openPage).toHaveBeenCalledWith('pg_1');
    p1.focus();
    fireEvent.keyDown(p1, { key: 'v' });
    expect(screen.getByRole('dialog', { name: 'Page 1 · versions' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(p1); // focus goes back to the clip
    fireEvent.keyDown(p1, { key: 'd' });
    expect(lastPatch(studio)[0]).toEqual([{ op: 'page_duplicate', id: 'pg_1', newId: expect.stringMatching(/^pg_/) }]);
    fireEvent.keyDown(p1, { key: 'i' });
    expect(lastPatch(studio)[0]).toEqual([{ op: 'page_insert', id: expect.stringMatching(/^pg_/), after: 1 }]);
  });

  it('the clip menu (M) offers every action with honest prices; Redraw goes through the normal gate', () => {
    const { studio } = setup();
    fireEvent.keyDown(optionNamed(/^Page 1,/), { key: 'm' });
    const menu = screen.getByRole('menu', { name: 'Page 1 actions' });
    const items = within(menu).getAllByRole('menuitem').map((b) => b.textContent);
    expect(items).toEqual([
      'Open pageEnter',
      'Versions (1)Free',
      // A drawn page shown as one picture can be made editable, free, for everyone (LAY-2).
      'Make panels editableFree',
      expect.stringMatching(/^Redraw \(new take\)≈ \$\d+\.\d\d$/),
      'DuplicateFree',
      'Insert blank page afterFree',
      'Move earlierAlt+←',
      'Move laterAlt+→',
      'Report this picture',
      'Delete pageUndo'
    ]);
    expect(within(menu).getByRole('menuitem', { name: /Move earlier/ })).toBeDisabled();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Redraw/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_1'], force: true, quotedUsd: expect.any(Number) });
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('a page that still needs a sheet: its menu row prices the page and that sheet, the clip does not, and the tap binds that quote', () => {
    const doc = makeSampleDoc();
    // Page 2 is undrawn and Arjun (support cast on it) has no sheet: the server draws and bills that sheet first.
    const server = quoteRenderPages(doc, { pageIds: ['pg_2'], byok: false, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride });
    expect(server.sheetIds).toEqual(['c_arjun']);
    const { studio } = setup(doc);
    expect(optionNamed(/^Page 2,/).getAttribute('title')).toBe('Page 2 · Planned');
    fireEvent.keyDown(optionNamed(/^Page 2,/), { key: 'm' });
    const draw = within(screen.getByRole('menu', { name: 'Page 2 actions' })).getByRole('menuitem', { name: /Draw this page/ });
    expect(draw).toHaveTextContent(`≈ ${formatUsd(server.usd)}`);
    fireEvent.click(draw);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_2'], quotedUsd: expect.any(Number) });
    expect((studio.act.mock.calls[0][0] as { quotedUsd: number }).quotedUsd).toBeCloseTo(server.usd, 6);
  });

  it('governed users: the clip menu, the dock summary and clip names speak in shares of their usage', () => {
    showUsagePrices(1);
    const doc = makeSampleDoc();
    doc.spend = { ...doc.spend, totalUsd: 0.42, savedUsd: 0.06 };
    const { container } = setup(doc);
    expect(container.textContent).not.toMatch(/\$/);
    fireEvent.keyDown(optionNamed(/^Page 1,/), { key: 'm' });
    const menu = screen.getByRole('menu', { name: 'Page 1 actions' });
    expect(within(menu).getByRole('menuitem', { name: /Redraw/ }).textContent).toMatch(/(≈[\d.]+%|<0\.1%) of your usage$/);
    expect(menu.textContent).not.toMatch(/\$/);
    for (const o of options()) expect(nameOf(o)).not.toMatch(/\$/);
  });

  it('before the usage status loads (non-admin): no dollar figure anywhere in the dock', () => {
    resetUsageStatus();
    const doc = makeSampleDoc();
    doc.spend = { ...doc.spend, totalUsd: 0.42 };
    const { container } = setup(doc);
    expect(container.textContent).not.toMatch(/\$/);
  });

  it('the toast Undo runs the studio undo while this edit is still on top of the one undo stack', () => {
    const { studio, rerender } = setup();
    fireEvent.keyDown(optionNamed(/^Page 1,/), { key: 'Delete' });
    const [, opts] = lastPatch(studio);
    // The studio recorded it (under this label) and nothing landed on top since.
    const live = { ...studio, canUndo: true, undoLabel: opts.label };
    rerender(<BookTimeline studio={live} reorderActivation="immediate" />);
    const before = studio.patch.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(studio.undo).toHaveBeenCalledTimes(1);
    expect(studio.patch.mock.calls.length).toBe(before);
  });

  it('a hidden-state clip has no focusable control inside it (nested-interactive) and failed badges keep 4.5:1', () => {
    setup();
    for (const o of options()) expect(o.querySelector('button, [tabindex]:not([tabindex="-1"]), a[href], input')).toBeNull();
    expect(document.querySelector('.bg-red-600\\/90')).toBeNull();
    // The failed badge: the danger tone surface over art (TONE_CHIP_ON_ART, >= 4.5:1 on any thumbnail) at a readable
    // 10 px, never the old 8.5 px.
    const badge = document.querySelector('[data-clip-badge="failed"]') as HTMLElement;
    expect(badge).not.toBeNull();
    for (const cls of TONE_CHIP_ON_ART.danger.split(' ')) expect(badge.classList.contains(cls)).toBe(true);
    expect(badge.className).toContain('text-[10px]');
  });

  it('the dock keeps its buttons out of the home-indicator inset on tablets and desktops; phones leave it to the tab bar (timeline-dock-safe-area)', () => {
    const { container, unmount } = setup();
    const dock = container.querySelector('section[aria-label="Book timeline"]') as HTMLElement;
    expect(dock.style.paddingBottom).toBe('var(--sa-bottom, 0px)');
    unmount();
    const phone = render(
      <FormFactorProvider value={formFactorFor({ w: 390, h: 844, coarse: true })}>
        <BookTimeline studio={makeFakeStudio({ doc: makeSampleDoc(), tab: 'pages' })} />
      </FormFactorProvider>
    );
    expect((phone.container.querySelector('section[aria-label="Book timeline"]') as HTMLElement).style.paddingBottom).toBe('');
  });

  it.each([360, 1440])('starts closed at %i px (the pages above are the work), remembers the choice, hides in Read', (width) => {
    window.localStorage.removeItem(DOCK_OPEN_KEY);
    setWidth(width);
    const { unmount } = setup();
    const toggle = screen.getByRole('button', { name: 'Book' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listbox')).toBeNull();
    // Closed it says only what the book lacks.
    expect(screen.getByText('No cover yet')).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(window.localStorage.getItem(DOCK_OPEN_KEY)).toBe('1');
    unmount();
    const read = setup(makeSampleDoc(), { tab: 'read' });
    expect(read.container).toBeEmptyDOMElement();
  });

  it('never overflows at 360 px: the dock clips, the strip scrolls inside, clips have fixed sizes', () => {
    setWidth(360);
    window.localStorage.setItem(DOCK_OPEN_KEY, '1');
    const { container } = setup();
    const section = container.querySelector('section[aria-label="Book timeline"]') as HTMLElement;
    expect(section.className).toMatch(/\boverflow-hidden\b/);
    expect(section.className).toMatch(/\bmin-w-0\b/);
    expect(section.className).toMatch(/\bmax-w-full\b/);
    const scroller = screen.getByRole('listbox').parentElement as HTMLElement;
    expect(scroller.className).toMatch(/\boverflow-x-auto\b/);
    expect(scroller.className).toMatch(/\bmin-w-0\b/);
    expect(scroller.className).toMatch(/\bmax-w-full\b/);
    // Every clip and chip keeps a ≥ 44 px target; thumbnails are bounded whatever the art's shape.
    for (const o of options()) expect(o.style.minWidth).toBe('44px');
    expect(clipThumbWidth(21 / 9, false)).toBe(116);
    expect(clipThumbWidth(1 / 8, false)).toBe(44);
    expect(clipThumbWidth(Number.NaN, true)).toBeGreaterThanOrEqual(34);
  });

  it('compact mode (page editor strip): no dock bar, no ghost chips, tap opens the page', () => {
    const { studio } = setup(makeSampleDoc(), {}, { compact: true });
    expect(screen.queryByRole('button', { name: 'Book' })).toBeNull();
    expect(options().some((o) => /made by software/.test(nameOf(o)))).toBe(false);
    fireEvent.click(optionNamed(/^Page 3,/));
    expect(studio.openPage).toHaveBeenCalledWith('pg_3');
  });

  it('drag maths: drop index from clip centres; neighbours shift by one clip', () => {
    const slots = [
      { left: 0, width: 60 },
      { left: 64, width: 60 },
      { left: 128, width: 60 }
    ];
    expect(dropIndex(slots, 0, 0)).toBe(0);
    expect(dropIndex(slots, 0, 70)).toBe(1);
    expect(dropIndex(slots, 0, 140)).toBe(2);
    expect(dropIndex(slots, 2, -140)).toBe(0);
    expect(dragShift(1, 0, 2, 60)).toBe(-64);
    expect(dragShift(1, 2, 0, 60)).toBe(64);
    expect(dragShift(2, 0, 1, 60)).toBe(0);
  });

  describe('keeps the page being edited in view by scrolling only its own strip (gate: editor-tools-sheet-header-scrolled-away)', () => {
    /** jsdom has no layout: give an element a horizontal box (viewport coordinates). */
    const box = (el: Element, left: number, right: number) => {
      (el as HTMLElement).getBoundingClientRect = () => ({ left, right, width: right - left, top: 0, bottom: 64, height: 64, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    };
    let intoView: ReturnType<typeof vi.fn>;
    let restore: () => void;
    beforeEach(() => {
      // jsdom has no scrollIntoView: install a spy so any call — the bug — is seen.
      const proto = Element.prototype as unknown as Record<string, unknown>;
      const had = Object.prototype.hasOwnProperty.call(proto, 'scrollIntoView');
      const prev = proto.scrollIntoView;
      intoView = vi.fn();
      proto.scrollIntoView = intoView;
      restore = () => {
        if (had) proto.scrollIntoView = prev;
        else delete proto.scrollIntoView;
      };
    });
    afterEach(() => restore());

    it('scrolls the strip sideways to the page; never scrollIntoView, so no ancestor (the phone tools sheet and its aside) moves', () => {
      const studio = makeFakeStudio({ doc: makeSampleDoc(), tab: 'pages' });
      // As on a phone: the compact strip inside the tools aside inside the sheet's clipped root.
      const tree = (s: typeof studio) => (
        <div data-testid="sheet-root" style={{ overflow: 'hidden', height: 208 }}>
          <aside data-testid="tools-aside" style={{ overflowY: 'auto' }}>
            <BookTimeline studio={s} compact />
          </aside>
        </div>
      );
      const { rerender } = render(tree(studio));
      const scroller = screen.getByRole('listbox').parentElement as HTMLElement;
      // A 300 px strip at the left edge; page 3 is off to the right, page 1 in view, the cover too.
      box(scroller, 0, 300);
      Object.defineProperty(scroller, 'clientWidth', { value: 300, configurable: true });
      box(optionNamed(/^Cover,/), 6, 66);
      box(optionNamed(/^Page 1,/), 70, 130);
      box(optionNamed(/^Page 2,/), 134, 194);
      box(optionNamed(/^Page 3,/), 500, 560);

      rerender(tree({ ...studio, focusedPageId: 'pg_3' }));
      expect(intoView).not.toHaveBeenCalled();
      // jsdom has no Element.scrollTo: the strip's scrollLeft is set directly — 560 − (300 − 4 px margin).
      expect(scroller.scrollLeft).toBe(264);
      expect(screen.getByTestId('sheet-root').scrollTop).toBe(0);
      expect(screen.getByTestId('tools-aside').scrollTop).toBe(0);

      // Back to page 1 (now off to the left), where scrollTo exists: one smooth sideways scroll of the strip.
      const scrollTo = vi.fn();
      (scroller as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
      box(optionNamed(/^Page 1,/), -194, -134);
      rerender(tree({ ...studio, focusedPageId: 'pg_1' }));
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({ left: 264 - 198, behavior: 'smooth' });

      // A page already fully in view: nothing scrolls.
      rerender(tree({ ...studio, focusedPageId: 'pg_2' }));
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(intoView).not.toHaveBeenCalled();
      expect(screen.getByTestId('sheet-root').scrollTop).toBe(0);
      expect(screen.getByTestId('tools-aside').scrollTop).toBe(0);
    });

    it('the dock strip too: opening a page scrolls only the strip, never the studio around it', () => {
      window.localStorage.setItem(DOCK_OPEN_KEY, '1');
      const studio = makeFakeStudio({ doc: makeSampleDoc(), tab: 'pages' });
      const { rerender } = render(<BookTimeline studio={studio} reorderActivation="immediate" />);
      const scroller = screen.getByRole('listbox').parentElement as HTMLElement;
      box(scroller, 0, 300);
      Object.defineProperty(scroller, 'clientWidth', { value: 300, configurable: true });
      box(optionNamed(/^Page 3,/), 400, 460);
      rerender(<BookTimeline studio={{ ...studio, focusedPageId: 'pg_3' }} reorderActivation="immediate" />);
      expect(intoView).not.toHaveBeenCalled();
      expect(scroller.scrollLeft).toBe(164);
    });

    it('nearest-edge maths with a 4 px margin; a clip wider than the view shows its start', () => {
      const view = { left: 0, right: 300 };
      expect(stripScrollDelta(view, { left: 10, right: 70 })).toBe(0);
      expect(stripScrollDelta(view, { left: 4, right: 296 })).toBe(0);
      expect(stripScrollDelta(view, { left: 500, right: 560 })).toBe(264);
      expect(stripScrollDelta(view, { left: -60, right: 0 })).toBe(-64);
      expect(stripScrollDelta(view, { left: 100, right: 500 })).toBe(96);
      expect(stripScrollDelta(view, { left: -100, right: 400 })).toBe(-104);
      // No layout (hidden strip, jsdom): never scroll.
      expect(stripScrollDelta({ left: 0, right: 0 }, { left: 500, right: 560 })).toBe(0);
    });
  });

  it('the dock’s Assets shortcut appears only once the comic has an image (no dead button before)', () => {
    const { unmount } = setup();
    expect(screen.getByRole('button', { name: 'Open Assets: every image in this comic' })).toBeInTheDocument();
    unmount();
    const bare = makeSampleDoc();
    bare.pages = bare.pages.map((p) => ({ ...p, render: emptyRender() }));
    bare.style = { ...bare.style, options: [], board: undefined, refs: [] };
    bare.cast = bare.cast.map((c) => ({ ...c, refs: [], sheet: emptyRender() }));
    bare.places = [];
    bare.cover = { ...bare.cover, render: emptyRender() };
    bare.conversation = [];
    setup(bare);
    expect(screen.getByRole('button', { name: 'Book' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open Assets/ })).toBeNull();
  });

  describe('touch: long-press lifts a clip so scrolling never turns into a move', () => {
    const layout = () =>
      options()
        .filter((o) => /^Page \d/.test(nameOf(o)))
        .forEach((el, i) => {
          Object.defineProperty(el, 'offsetLeft', { value: i * 64, configurable: true });
          Object.defineProperty(el, 'offsetWidth', { value: 60, configurable: true });
        });
    const touch = (type: string, x: number, y = 10) => window.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y }));
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('hold, then drag: the page moves (pages_reorder) and the tap after the drop does not open it', () => {
      const { studio } = setup(makeSampleDoc(), {}, { reorderActivation: 'longpress' });
      layout();
      const p1 = optionNamed(/^Page 1,/);
      fireEvent.pointerDown(p1, { button: 0, pointerId: 7, pointerType: 'touch', clientX: 30, clientY: 10 });
      act(() => {
        vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      });
      act(() => {
        touch('pointermove', 100);
        touch('pointermove', 175);
        touch('pointerup', 175);
      });
      expect(lastPatch(studio)[0]).toEqual([{ op: 'pages_reorder', order: ['pg_2', 'pg_3', 'pg_1'] }]);
      fireEvent.click(p1);
      expect(studio.openPage).not.toHaveBeenCalled();
    });

    it('a finger that moves before the hold completes is a scroll: nothing moves, no menu', () => {
      const { studio } = setup(makeSampleDoc(), {}, { reorderActivation: 'longpress' });
      layout();
      const p1 = optionNamed(/^Page 1,/);
      fireEvent.pointerDown(p1, { button: 0, pointerId: 7, pointerType: 'touch', clientX: 30, clientY: 10 });
      act(() => {
        touch('pointermove', 60);
        vi.advanceTimersByTime(LONG_PRESS_MS + 10);
        touch('pointermove', 175);
        touch('pointerup', 175);
      });
      expect(studio.patch).not.toHaveBeenCalled();
      expect(screen.queryByRole('menu')).toBeNull();
    });

    it('hold and release without moving opens the clip menu', () => {
      setup(makeSampleDoc(), {}, { reorderActivation: 'longpress' });
      layout();
      const p2 = optionNamed(/^Page 2,/);
      fireEvent.pointerDown(p2, { button: 0, pointerId: 7, pointerType: 'touch', clientX: 94, clientY: 10 });
      act(() => {
        vi.advanceTimersByTime(LONG_PRESS_MS + 10);
        touch('pointerup', 94);
      });
      expect(screen.getByRole('menu', { name: 'Page 2 actions' })).toBeInTheDocument();
    });
  });

  it('mouse drag reorders immediately; a click right after the drop is not an open', () => {
    const { studio } = setup();
    const p1 = optionNamed(/^Page 1,/);
    // jsdom has no layout: give the three page clips positions.
    const pageClips = options().filter((o) => /^Page \d/.test(nameOf(o)));
    pageClips.forEach((el, i) => {
      Object.defineProperty(el, 'offsetLeft', { value: i * 64, configurable: true });
      Object.defineProperty(el, 'offsetWidth', { value: 60, configurable: true });
    });
    fireEvent.pointerDown(p1, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 30, clientY: 10 });
    act(() => {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 40, clientY: 10 }));
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 175, clientY: 10 }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 175, clientY: 10 }));
    });
    expect(lastPatch(studio)[0]).toEqual([{ op: 'pages_reorder', order: ['pg_2', 'pg_3', 'pg_1'] }]);
    fireEvent.click(p1);
    expect(studio.openPage).not.toHaveBeenCalled();
  });
});

describe('fn-feel moments on the strip (docs/features/comic-studio-motion.md § Studio feel)', () => {
  let vibrate: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    __resetFeel();
    vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
  });
  afterEach(() => {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  });
  const nextFrame = () =>
    act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });

  it('Alt+arrow past the first or the last page nudges that clip (refuse) and moves nothing', () => {
    const { studio } = setup();
    const first = optionNamed(/^Page 1,/);
    fireEvent.keyDown(first, { key: 'ArrowLeft', altKey: true });
    expect(first.classList.contains(REFUSE)).toBe(true);
    expect(vibrate).toHaveBeenLastCalledWith(TICK_MS);
    const last = optionNamed(/^Page 3,/);
    fireEvent.keyDown(last, { key: 'ArrowRight', altKey: true });
    expect(last.classList.contains(REFUSE)).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('a page moved with Alt+arrow settles where it landed (commit), once the strip has drawn it there', async () => {
    const { studio } = setup();
    const first = optionNamed(/^Page 1,/);
    fireEvent.keyDown(first, { key: 'ArrowRight', altKey: true });
    expect(studio.patch).toHaveBeenCalledTimes(1);
    await nextFrame();
    expect(first.classList.contains(SETTLE)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(TICK_MS);
  });

  it('a drag lifts the clip, ticks once per slot its gap moves to (the carried clip settles in the hand), then settles on drop', async () => {
    const { studio } = setup();
    const p1 = optionNamed(/^Page 1,/);
    options()
      .filter((o) => /^Page \d/.test(nameOf(o)))
      .forEach((el, i) => {
        Object.defineProperty(el, 'offsetLeft', { value: i * 64, configurable: true });
        Object.defineProperty(el, 'offsetWidth', { value: 60, configurable: true });
      });
    // jsdom has no layout, so every pointer reads as near the strip's edge: hold the strip still (no edge scroll).
    const scroller = screen.getByRole('listbox', { name: 'Book timeline' }).parentElement!;
    Object.defineProperty(scroller, 'scrollLeft', { get: () => 0, set: () => undefined, configurable: true });
    const move = (x: number) =>
      act(() => {
        window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: x, clientY: 10 }));
      });
    fireEvent.pointerDown(p1, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 30, clientY: 10 });
    move(40);
    // Lifted: the one LIFTED state and the lift tick, no slot change yet.
    expect(p1.classList.contains(LIFTED)).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(p1.classList.contains(SETTLE)).toBe(false);
    move(42);
    expect(vibrate).toHaveBeenCalledTimes(1);
    move(100);
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(p1.classList.contains(SETTLE)).toBe(true);
    move(104);
    expect(vibrate).toHaveBeenCalledTimes(2);
    move(175);
    expect(vibrate).toHaveBeenCalledTimes(3);
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 175, clientY: 10 }));
    });
    expect(lastPatch(studio)[0]).toEqual([{ op: 'pages_reorder', order: ['pg_2', 'pg_3', 'pg_1'] }]);
    await nextFrame();
    expect(p1.classList.contains(LIFTED)).toBe(false);
    expect(p1.classList.contains(SETTLE)).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(4);
  });
});

describe('the History link in the summary row (Comic History; lead decision on H5 wave note 13)', () => {
  const ON = { ...DEFAULT_CAPS, history: true };
  const HISTORY = 'Open History: every saved moment of this comic';
  const classOf = (el: Element) => el.getAttribute('class') || '';
  /** A height class that applies on every pointer (no `coarse:` prefix) and is taller than the 28 px pill. */
  const FINE_TALLER = /(^|\s)(min-)?h-(8|9|1[0-9]|\[(3[0-9]|4[0-9])px\])(\s|$)|(^|\s)-my-/;

  it('follows its siblings exactly: 28 px on fine pointers (nothing for the 32 px row to clip), 44 px on coarse pointers', () => {
    setup(makeSampleDoc(), { caps: ON });
    const history = screen.getByRole('button', { name: HISTORY });
    const media = screen.getByRole('button', { name: 'Open Assets: every image in this comic' });
    expect(history.className).toBe(media.className);
    const row = history.parentElement!;
    expect(row.className).toMatch(/(^|\s)h-8(\s|$)/);
    expect(row.className).toMatch(/(^|\s)coarse:h-11(\s|$)/);
    expect(history.className).toMatch(/(^|\s)h-7(\s|$)/);
    for (const el of [history, ...Array.from(history.querySelectorAll('*'))]) expect(classOf(el), el.tagName).not.toMatch(FINE_TALLER);
    // Coarse pointers: the row grows to 44 px and so does the target, both ways.
    expect(history.className).toMatch(/(^|\s)coarse:h-11(\s|$)/);
    expect(history.className).toMatch(/(^|\s)coarse:min-w-11(\s|$)/);
    // The label shows from sm; the accessible name always contains it.
    expect(history.querySelector('span')?.textContent).toBe('History');
    expect(history).toHaveAttribute('data-history-entry', 'timeline');
  });

  it('opens the History panel at the list (a free look, nothing sent)', () => {
    const { studio } = setup(makeSampleDoc(), { caps: ON });
    const seen: OpenHistoryRequest[] = [];
    const onOpen = (e: Event) => {
      e.preventDefault();
      seen.push((e as CustomEvent<OpenHistoryRequest>).detail);
    };
    window.addEventListener(OPEN_HISTORY_EVENT, onOpen);
    try {
      fireEvent.click(screen.getByRole('button', { name: HISTORY }));
    } finally {
      window.removeEventListener(OPEN_HISTORY_EVENT, onOpen);
    }
    expect(seen).toEqual([{ view: 'list' }]);
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.setTab).not.toHaveBeenCalled();
  });

  it('is not there while Comic History is off (the row is exactly as before)', () => {
    setup(makeSampleDoc(), { caps: { ...DEFAULT_CAPS } });
    expect(screen.queryByRole('button', { name: /Open History/ })).toBeNull();
    expect(document.querySelector('[data-history-entry]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open Assets: every image in this comic' })).toBeInTheDocument();
  });

  it('the compact dock has no summary row, so no History link', () => {
    setup(makeSampleDoc(), { caps: ON }, { compact: true });
    expect(screen.queryByRole('button', { name: HISTORY })).toBeNull();
  });
});

// Declutter DC-1 (PROGRAM3 §3.2; declutter F7, F9, F11; clean-and-smooth.md C2, C4, C5).
describe('declutter: one home per action, one count, no "Free" on the add tiles', () => {
  const MEDIA = 'Open Assets: every image in this comic';
  const HISTORY = 'Open History: every saved moment of this comic';
  const ON = { ...DEFAULT_CAPS, history: true };
  const DESK = formFactorFor({ w: 1280, h: 800 });

  it('the Add menu and the software pages carry no "Free" (nothing beside them costs)', () => {
    setup(makeSampleDoc({ book: { titlePage: true, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true } }));
    const strip = screen.getByRole('listbox', { name: 'Book timeline' });
    // Leaf by leaf: textContent runs the captions together ("Add pageFree"), so one regex over it would miss a word.
    const leaves = Array.from(strip.querySelectorAll('*')).filter((el) => el.children.length === 0 && (el.textContent || '').trim());
    expect(leaves.length).toBeGreaterThan(0);
    for (const el of leaves) expect(el.textContent).not.toMatch(/\bfree\b/i);
    for (const o of options()) {
      expect(nameOf(o)).not.toMatch(/\bfree\b/i);
      expect(o.getAttribute('title') || '').not.toMatch(/\bfree\b/i);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Add to the book' }));
    expect(screen.getByRole('menu', { name: 'Add to the book' }).textContent).not.toMatch(/\bfree\b/i);
  });

  it('adding a software page and opening its editor say no price word either (undo toast, dialog title)', () => {
    const { studio } = setup(makeSampleDoc());
    fireEvent.click(screen.getByRole('button', { name: 'Add to the book' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Title page' }));
    expect(lastPatch(studio)[0]).toEqual([{ op: 'book', patch: { titlePage: true } }]);
    const toast = screen.getByText(/^Title page added/);
    expect(toast.textContent).toBe('Title page added');
    cleanup();
    setup(makeSampleDoc({ book: { titlePage: true, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true } }));
    fireEvent.click(optionNamed(/^Title page, /));
    const dialog = screen.getByRole('dialog', { name: 'Title page' });
    expect(dialog).toHaveAccessibleName('Title page');
    expect(dialog.textContent || '').not.toMatch(/·\s*free\b/i);
  });

  it('standalone (no board tab strip) the row keeps its Assets and History links, named for the probe', () => {
    setup(makeSampleDoc(), { caps: ON });
    expect(screen.getByRole('button', { name: MEDIA })).toHaveAttribute('data-action', 'media');
    expect(screen.getByRole('button', { name: HISTORY })).toBeInTheDocument();
  });

  it('under a tab strip that shows Assets and History, the row links to neither; a strip without them keeps them', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc(), tab: 'pages', caps: ON });
    const board = (tabs: string[], stripHidden = false) => {
      const strip = (
        <div role="tablist" data-tab-strip>
          {tabs.map((id) => (
            <button key={id} type="button" role="tab" id={`board-tab-${id}`}>
              {id}
            </button>
          ))}
        </div>
      );
      return (
        <div data-board>
          {stripHidden ? <div hidden>{strip}</div> : strip}
          <BookTimeline studio={studio} reorderActivation="immediate" />
        </div>
      );
    };
    const { rerender } = render(board(['story', 'pages', 'media', 'history', 'read']));
    expect(screen.queryByRole('button', { name: MEDIA })).toBeNull();
    expect(screen.queryByRole('button', { name: HISTORY })).toBeNull();
    expect(document.querySelector('[data-action="media"]')).toBeNull();
    // The strip loses the Assets tab (another host, another rule): the link comes back, in the same commit.
    rerender(board(['story', 'pages', 'history', 'read']));
    expect(screen.getByRole('button', { name: MEDIA })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: HISTORY })).toBeNull();
    // A strip that is in the DOM but hidden offers no tab on screen: both links come back.
    rerender(board(['story', 'pages', 'media', 'history', 'read'], true));
    expect(screen.getByRole('button', { name: MEDIA })).toHaveAttribute('data-action', 'media');
    expect(screen.getByRole('button', { name: HISTORY })).toBeInTheDocument();
  });

  it('a persistent workspace rail owns Assets; temporary drawers retain the dock fallback', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc(), tab: 'pages', caps: ON });
    const workspace = (persistent: boolean, showNavigation = true, hidden = false) => (
      <main id="studio-main">
        {showNavigation && <aside data-persistent-stage-navigation={persistent || undefined} hidden={hidden}>
          <button type="button" role="tab" id="board-tab-media">Assets</button>
        </aside>}
        <div data-board><BookTimeline studio={studio} reorderActivation="immediate" /></div>
      </main>
    );
    const { rerender } = render(workspace(true));
    expect(screen.queryByRole('button', { name: MEDIA })).toBeNull();
    // A destination the rail does not offer still has its dock shortcut.
    expect(screen.getByRole('button', { name: HISTORY })).toBeInTheDocument();
    // Reopening and closing a temporary drawer never consumes the phone's shortcut.
    rerender(workspace(false));
    expect(screen.getByRole('button', { name: MEDIA })).toBeInTheDocument();
    rerender(workspace(false, false));
    expect(screen.getByRole('button', { name: MEDIA })).toBeInTheDocument();
    rerender(workspace(false));
    expect(screen.getByRole('button', { name: MEDIA })).toBeInTheDocument();
    rerender(workspace(true, true, true));
    expect(screen.getByRole('button', { name: MEDIA })).toBeInTheDocument();
    rerender(workspace(true));
    expect(screen.queryByRole('button', { name: MEDIA })).toBeNull();
  });

  it('the real board at 1280: the Assets and History tabs show, so the timeline has no Assets or History link', () => {
    const studio = makeStudio(makeSampleDoc(), { tab: 'pages', caps: ON });
    render(
      <FormFactorProvider value={DESK}>
        <BoardPane studio={studio} />
      </FormFactorProvider>
    );
    const strip = screen.getByRole('tablist', { name: 'Board' });
    expect(within(strip).getByRole('tab', { name: /Assets/ })).toBeInTheDocument();
    expect(within(strip).getByRole('tab', { name: /History/ })).toBeInTheDocument();
    const dock = screen.getByRole('region', { name: 'Book timeline' });
    expect(within(dock).getByRole('button', { name: 'Book' })).toBeInTheDocument();
    expect(within(dock).queryByRole('button', { name: MEDIA })).toBeNull();
    expect(within(dock).queryByRole('button', { name: HISTORY })).toBeNull();
  });
});
