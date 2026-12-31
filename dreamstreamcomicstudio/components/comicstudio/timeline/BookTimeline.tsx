// The book timeline (contract §13.3; timeline.md §4.2): a video-editor style filmstrip of the whole
// book — cover first, the software pages, every page as a clip — that you reorder by dragging
// (long-press on touch so scrolling never turns into a move), open with a tap, and edit through a
// clip menu or the keyboard. Every edit here is FREE and optimistic, answered by an undo toast.
//
// Dock: a 32 px bar ("Book") that opens to the strip; closed until the person opens it, at every width (the pages above
// are the work). It stays open on the Pages tab, per device; on another tab it opens for as long as that tab shows, so
// it never takes the room of a page that has nothing to do with it. Hidden in the Read tab. `compact` is the 64 px
// strip for the page editor.
//
// The strip shows the book and nothing else: no price and no version count (Cost and each page say those), and one Add
// menu for a blank page and the pages the studio makes by itself, not a row of empty boxes. Its Assets and History
// links show only where this board offers no such tab (one home per action, C2).

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronUp, GripHorizontal, Images, Plus } from 'lucide-react';
import { newId, renderTargetKey, type ComicDoc, type RenderTarget } from '../../../shared/comic/doc';
import { planUsd } from '../../../shared/comic/priceBook';
import { useCostFormat } from '../conversation/cost';
import { useStudioPrices } from '../usage/useStudioPrices';
import { keepRefusedInComposer } from '../conversation/composerBus';
import { isPhoneLayout } from '../mobile/formFactor';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import type { StudioController, StudioTab } from '../types';
import { useFormFactor } from '../mobile/useFormFactor';
import { feel } from '../mobile/feedback';
import { pageDrawUsd, studioByok } from '../board/boardModel';
import {
  bookClips,
  canAddPage,
  deleteOps,
  dockSummary,
  duplicateOps,
  ghostPlates,
  hasMedia,
  insertOps,
  moveOps,
  plateOffPatch,
  redrawPrice,
  sortedPages,
  type ClipVM
} from './bookModel';
import { addMenuItems, ClipMenu, clipMenuItems, type ClipAction } from './ClipMenu';
import { makeEditableView } from '../board/cellsModel';
import { PlateEditor } from './PlateView';
import { PLATE_LABEL, type PlateKind } from './plates';
import type { PlateKind as BookPlateKind } from './bookModel';
import { isExtrasSlot } from '../../../shared/comic/book';
import { youngCreatorOf } from '../../../shared/comic/capabilities';
import { youngPersonIn } from '../../../shared/comic/voiceDoc';
import { ReportPicture } from '../safety/ReportPicture';
import { openShareSheet } from '../share/openShare';
import { AddClip, TimelineClip } from './TimelineClip';
import { UndoToast, useTimelineEdit } from './UndoToast';
import { VersionStack } from './VersionStack';
import { cx, FOCUS_RING, TimelineDialog, useReducedMotion, useStoredFlag } from './ui';
import { TimelineHistoryLink } from '../history/EntryLinks';
import { BOOK_THUMB_MIN, useBookPanelSize } from './useBookPanelSize';
import { useTimelineScroll } from './useTimelineScroll';

/**
 * The summary row's small actions: 28 px on fine pointers, so nothing is clipped by the 32 px row, and a 44 px
 * target on coarse pointers, where the row itself grows to 44 px (coarse:h-11). History's TimelineHistoryLink
 * (history/EntryLinks.tsx) draws the same class; BookTimeline.test.tsx pins the two equal.
 */
const SUMMARY_ACTION = cx(
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:min-w-11 coarse:justify-center coarse:px-3',
  FOCUS_RING
);

export interface BookTimelineProps {
  studio: StudioController;
  compact?: boolean;
  /** 'longpress' on touch (reorder must not fight scrolling). Default: longpress on coarse pointers. */
  reorderActivation?: 'longpress' | 'immediate';
  /** Where the tab above can put a small tool of its own in the Book bar (it portals it in). */
  toolsRef?: React.Ref<HTMLDivElement>;
}

/**
 * localStorage: is the dock expanded on this device ('1' / '0'). A new name on purpose: the strip used to open by itself,
 * and what that left behind is not a choice anyone made.
 */
export const DOCK_OPEN_KEY = 'comicstudio.book.open';
export const LONG_PRESS_MS = 350;
const CLIP_GAP = 4;
const ADD_MENU = { label: 'Add to the book' } as const;

type Item =
  | { kind: 'clip'; key: string; clip: ClipVM }
  | { kind: 'add'; key: 'add' };

type Dialog = { kind: 'versions'; target: RenderTarget; title: string; compare?: boolean } | { kind: 'plate'; plate: PlateKind } | { kind: 'report'; target: RenderTarget };

interface DragState {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  startScroll: number;
  longPress: boolean;
  active: boolean;
  moved: boolean;
  fromIdx: number;
  overIdx: number;
  slots: { key: string; left: number; width: number }[];
  timer?: ReturnType<typeof setTimeout>;
  el: HTMLElement;
}

interface DragView {
  key: string;
  dx: number;
  fromIdx: number;
  overIdx: number;
  width: number;
}

/** Page-clip translateX while another clip is being dragged over it. */
export const dragShift = (j: number, from: number, over: number, width: number): number => {
  if (j === from) return 0;
  if (from < over && j > from && j <= over) return -(width + CLIP_GAP);
  if (over < from && j >= over && j < from) return width + CLIP_GAP;
  return 0;
};

/**
 * How far to scroll the strip sideways so a clip is fully in view: the `inline: 'nearest'` rule, with a
 * small margin so the focus ring stays visible; 0 when it already is. A clip wider than the view shows
 * its start. Both boxes are left/right edges in the same (viewport) coordinates.
 */
export const stripScrollDelta = (view: { left: number; right: number }, clip: { left: number; right: number }, margin = CLIP_GAP): number => {
  if (!(view.right - view.left > 2 * margin)) return 0;
  const lo = view.left + margin;
  const hi = view.right - margin;
  if (clip.left < lo) return clip.left - lo;
  if (clip.right > hi) return Math.min(clip.right - hi, clip.left - lo);
  return 0;
};

/** The summary row's destinations, by their board tab id. */
type DockLink = 'media' | 'history';

/**
 * Keep a dock shortcut only when neither the board's inline tabs nor its workspace's persistent
 * stage rail provides that destination. Phone drawers are temporary and never consume the shortcut.
 * Check after each commit so feature visibility and form-factor changes update in the same frame.
 */
const useBoardOffers = (ref: React.RefObject<HTMLElement | null>): Record<DockLink, boolean> => {
  const [offers, setOffers] = useState<Record<DockLink, boolean>>({ media: true, history: true });
  useLayoutEffect(() => {
    const board = ref.current?.closest('[data-board]');
    const rail = board?.closest('#studio-main')?.querySelector('[data-persistent-stage-navigation]');
    const offered = (id: DockLink) => {
      const tabs = [board?.querySelector(`[data-tab-strip] #board-tab-${id}`), rail?.querySelector(`#board-tab-${id}`)];
      return tabs.some((tab) => !!tab && !tab.closest('[hidden]'));
    };
    const media = offered('media');
    const history = offered('history');
    setOffers((cur) => (cur.media === media && cur.history === history ? cur : { media, history }));
  });
  return offers;
};

/** Index the dragged clip lands on: how many other page clips' centres lie left of its centre. */
export const dropIndex = (slots: { left: number; width: number }[], from: number, dx: number): number => {
  const f = slots[from];
  if (!f) return from;
  const centre = f.left + f.width / 2 + dx;
  let over = 0;
  slots.forEach((s, j) => {
    if (j !== from && s.left + s.width / 2 < centre) over += 1;
  });
  return over;
};

export const BookTimeline: React.FC<BookTimelineProps> = ({ studio, compact = false, reorderActivation, toolsRef }) => {
  const ff = useFormFactor();
  const reduceMotion = useReducedMotion() || ff.reducedMotion;
  const activation = reorderActivation ?? (ff.coarse ? 'longpress' : 'immediate');
  const [openOnPages, setOpenOnPages] = useStoredFlag(DOCK_OPEN_KEY, false);
  const [openHere, setOpenHere] = useState<StudioTab | null>(null);
  const open = studio.tab === 'pages' ? openOnPages : openHere === studio.tab;
  const setOpen = (next: boolean) => (studio.tab === 'pages' ? setOpenOnPages(next) : setOpenHere(next ? studio.tab : null));
  useEffect(() => setOpenHere((at) => (at && at !== studio.tab ? null : at)), [studio.tab]);
  const doc = studio.doc;
  const edit = useTimelineEdit(studio);
  // Prices in the viewer's terms: governed users read a share of their usage, never dollars. The figures are the
  // person's own (their PriceBook), so a redraw here names the price its approval will.
  const cost = useCostFormat(studio);
  const prices = useStudioPrices(studio);
  const phoneLayout = isPhoneLayout(ff.layout);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ key: string; rect: DOMRect | null } | null>(null);
  const [addAt, setAddAt] = useState<DOMRect | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState('');
  const [drag, setDrag] = useState<DragView | null>(null);
  const itemEls = useRef(new Map<string, HTMLDivElement>());
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const listeners = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: () => void } | null>(null);
  /** A drag or long-press just ended: swallow the click the browser sends after it. */
  const suppressUntil = useRef(0);
  const stripId = useId();
  const hintId = useId();
  const resizeHintId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const boardOffers = useBoardOffers(sectionRef);

  const clips = useMemo(() => (doc ? bookClips(doc) : []), [doc]);
  const pageKeys = useMemo(() => clips.filter((c) => c.kind === 'page').map((c) => c.key), [clips]);
  const items = useMemo<Item[]>(() => {
    if (!doc) return [];
    const out: Item[] = [];
    let lastPage = -1;
    clips.forEach((c, i) => {
      if (c.kind === 'page' || c.kind === 'cover' || c.kind === 'title') lastPage = i;
    });
    clips.forEach((c, i) => {
      out.push({ kind: 'clip', key: c.key, clip: c });
      // The book strip's Add menu stands in its bar; the page editor's strip has no bar, so it keeps one tile.
      if (compact && i === lastPage) out.push({ kind: 'add', key: 'add' });
    });
    if (compact && lastPage < 0) out.push({ kind: 'add', key: 'add' });
    return out;
  }, [clips, doc, compact]);

  const byok = doc ? studioByok(studio, doc) : false;
  // Each page's Draw/Redraw price: the page and the sheets it still needs (the page card's price), shown on its clip and
  // its menu row and bound as the quote, so a tap never opens a "price changed" Approve the screen didn't cause.
  const pageUsd = useMemo(
    () => new Map(doc ? doc.pages.map((p) => [p.id, pageDrawUsd(doc, p.id, byok, prices)] as const) : []),
    [doc, byok, prices]
  );
  const drawUsd = (pageId: string) => pageUsd.get(pageId) ?? (doc ? redrawPrice(doc, 'page', byok, prices) : 0);
  const maxPages = Math.min(DOC_LIMITS.pages, studio.caps?.maxPages ?? DOC_LIMITS.pages);
  /** The strip is in the DOM (re-binds the touch listener when it mounts after loading / leaving Read). */
  const stripShown = !!doc && (compact || (open && studio.tab !== 'read'));
  const panelSize = useBookPanelSize(sectionRef, { enabled: !compact && stripShown, phone: phoneLayout, viewportHeight: ff.height });
  const rail = useTimelineScroll(scrollerRef, stripShown, reduceMotion);
  const activeKey = (focusKey && items.some((it) => it.key === focusKey) ? focusKey : null) ?? (studio.focusedPageId && items.some((it) => it.key === studio.focusedPageId) ? studio.focusedPageId : items[0]?.key);

  // Transient, visible + announced notices (refusals and confirmations).
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  // Keep the page being edited in view by scrolling the strip itself, sideways, and nothing else.
  // Never scrollIntoView(): it scrolls every scrollable ancestor too. On a phone this strip sits in the
  // page-tools sheet, where it scrolled the tools away from "Edit with AI" and pushed the sheet's header
  // (grabber, title, Close) out of the sheet (gate: editor-tools-sheet-header-scrolled-away).
  useEffect(() => {
    const el = studio.focusedPageId ? itemEls.current.get(studio.focusedPageId) : undefined;
    const scroller = scrollerRef.current;
    if (!el || !scroller || !scroller.contains(el)) return;
    const left = scroller.getBoundingClientRect().left + scroller.clientLeft;
    const r = el.getBoundingClientRect();
    const delta = stripScrollDelta({ left, right: left + scroller.clientWidth }, { left: r.left, right: r.right });
    if (!delta) return;
    const target = scroller.scrollLeft + delta;
    if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ left: target, behavior: reduceMotion ? 'auto' : 'smooth' });
    else scroller.scrollLeft = target;
  }, [studio.focusedPageId, reduceMotion, open, stripShown]);

  // While a clip is lifted, a finger drag must move the clip, not scroll the strip (non-passive).
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onTouchMove = (e: TouchEvent) => {
      if (dragRef.current?.active) e.preventDefault();
    };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', onTouchMove);
  }, [open, compact, stripShown]);

  // Unmounted mid-drag (tab switch, project switch): drop the window listeners and the long-press timer.
  useEffect(
    () => () => {
      const l = listeners.current;
      if (l) {
        window.removeEventListener('pointermove', l.move);
        window.removeEventListener('pointerup', l.up);
        window.removeEventListener('pointercancel', l.cancel);
      }
      if (dragRef.current?.timer) clearTimeout(dragRef.current.timer);
    },
    []
  );

  const focusItem = useCallback((key: string | undefined) => {
    if (!key) return;
    setFocusKey(key);
    const focus = () => {
      const el = itemEls.current.get(key);
      const scroller = scrollerRef.current;
      el?.focus({ preventScroll: true });
      if (!el || !scroller) return;
      const left = scroller.getBoundingClientRect().left + scroller.clientLeft;
      const rect = el.getBoundingClientRect();
      const delta = stripScrollDelta({ left, right: left + scroller.clientWidth }, rect);
      if (!delta) return;
      if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ left: scroller.scrollLeft + delta, behavior: reduceMotion ? 'auto' : 'smooth' });
      else scroller.scrollLeft += delta;
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focus);
    else setTimeout(focus, 0);
  }, [reduceMotion]);

  if (!doc) return null;
  if (!compact && studio.tab === 'read') return null;

  const pages = sortedPages(doc);
  const pageIndex = (key: string) => pages.findIndex((p) => p.id === key);
  const say = (text: string) => setNotice(text);

  // ── Actions ────────────────────────────────────────────────────────────────

  const movePage = (clip: ClipVM, to: number) => {
    if (!clip.page) return;
    const from = pageIndex(clip.key);
    const target = Math.max(0, Math.min(pages.length - 1, to));
    if (from < 0) return;
    if (target === from) {
      // Already the first (or last) page: the clip nudges where it is (fn-feel's refuse), nothing changes.
      feel('refuse', itemEls.current.get(clip.key));
      return;
    }
    const ops = moveOps(doc, clip.key, target);
    if (!ops.length) return;
    edit.commit(ops, `Moved page ${clip.page.n} → ${target + 1}`, { label: 'Move page' });
    say(`Page ${clip.page.n} moved to position ${target + 1}.`);
    focusItem(clip.key);
    // A free edit saved (fn-feel's commit): the clip settles where it landed, once the strip has re-rendered there.
    const key = clip.key;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => feel('commit', itemEls.current.get(key)));
  };
  const insertAfter = (n: number) => {
    if (!canAddPage(doc, maxPages)) return say(`This comic is at its ${maxPages}-page limit.`);
    const id = newId('pg');
    edit.commit(insertOps(n, id), `Added a blank page ${n + 1}`, { label: 'Add a page' });
    focusItem(id);
  };
  const duplicate = (clip: ClipVM) => {
    if (!clip.page) return;
    if (clip.busy) return say(`Page ${clip.page.n} is still drawing — duplicate it when it's done.`);
    if (!canAddPage(doc, maxPages)) return say(`This comic is at its ${maxPages}-page limit.`);
    const id = newId('pg');
    edit.commit(duplicateOps(clip.key, id), `Copied page ${clip.page.n}`, { label: 'Duplicate page' });
    focusItem(id);
  };
  const remove = (clip: ClipVM) => {
    if (!clip.page) return;
    if (clip.busy) return say(`Page ${clip.page.n} is still drawing — delete it when it's done (its image is paid for).`);
    if (pages.length <= 1) return say('A comic needs at least one page.');
    const idx = items.findIndex((it) => it.key === clip.key);
    const neighbour = items[idx + 1]?.kind === 'clip' ? items[idx + 1].key : items[idx - 1]?.key;
    if (studio.focusedPageId === clip.key) studio.openPage(null);
    edit.commit(deleteOps(clip.key), `Page ${clip.page.n} deleted`, { label: 'Delete page' });
    focusItem(neighbour);
  };
  const openVersions = (clip: ClipVM, compare = false) => {
    if (!clip.target || clip.versions === 0) return say(`${clip.label} isn't drawn yet — nothing to pick from.`);
    setDialog({ kind: 'versions', target: clip.target, title: `${clip.label} · versions`, compare });
  };
  const openClip = (clip: ClipVM) => {
    if (clip.kind === 'page') studio.openPage(clip.key);
    else if (clip.kind === 'cover') {
      if (clip.versions > 0) openVersions(clip);
      else studio.setTab('pages');
    } else if (clip.plate && isExtrasSlot(clip.kind)) openShareSheet('extras'); // PUB-4: changed in the Share sheet's Extras row
    else if (clip.plate) setDialog({ kind: 'plate', plate: clip.kind as PlateKind });
  };
  const runAction = (clip: ClipVM, action: ClipAction) => {
    switch (action) {
      case 'open':
        return openClip(clip);
      case 'versions':
        return openVersions(clip);
      case 'compare':
        return openVersions(clip, true);
      case 'redraw':
        if (!clip.page) return;
        return void studio.act({ type: 'render_pages', pageIds: [clip.key], ...(clip.drawn ? { force: true } : {}), quotedUsd: drawUsd(clip.key) });
      case 'fit':
        if (!clip.target) return;
        return void studio.act({ type: 'fit_render', target: clip.target });
      case 'panels':
        // "Make panels editable" (free): the server says how it went in the chat.
        if (!clip.page) return;
        return void studio.act({ type: 'panelize_page', pageId: clip.key });
      case 'duplicate':
        return duplicate(clip);
      case 'insert':
        return insertAfter(clip.kind === 'page' ? clip.page?.n ?? pages.length : 0);
      case 'write': {
        if (!clip.page) return;
        const message = `Write page ${clip.page.n} for me${clip.page.summary ? `: ${clip.page.summary}` : ''}`;
        return void keepRefusedInComposer(studio.send(message), message);
      }
      case 'move_left':
        return movePage(clip, pageIndex(clip.key) - 1);
      case 'move_right':
        return movePage(clip, pageIndex(clip.key) + 1);
      case 'delete':
        return remove(clip);
      case 'cover_redesign':
        return void studio.act({ type: 'render_cover', quotedUsd: redrawPrice(doc, 'cover', byok, prices) });
      case 'cover_text':
        return studio.setTab('pages');
      case 'report':
        return setDialog(clip.target ? { kind: 'report', target: clip.target } : null);
      case 'plate_edit':
        return setDialog({ kind: 'plate', plate: clip.kind as PlateKind });
      case 'extras':
        return openShareSheet('extras');
      case 'plate_hide':
        if (isExtrasSlot(clip.kind)) return;
        edit.commit([{ op: 'book', patch: plateOffPatch(clip.kind as BookPlateKind, doc.book) }], `${clip.label} hidden`, { label: 'Change book pages' });
        return;
      default:
        return;
    }
  };
  const openMenu = (clip: ClipVM, anchor?: Element | null) => {
    const el = anchor ?? itemEls.current.get(clip.key) ?? null;
    setMenu({ key: clip.key, rect: el ? el.getBoundingClientRect() : null });
  };
  const activateItem = (item: Item) => {
    if (item.kind === 'clip') return openClip(item.clip);
    return insertAfter(pages.length);
  };
  const ghosts = compact ? [] : ghostPlates(doc);
  const addFull = canAddPage(doc, maxPages) ? undefined : `This comic is at its ${maxPages}-page limit.`;
  const add = (action: ClipAction) => {
    if (action === 'add:page') return insertAfter(pages.length);
    const ghost = ghosts.find((g) => action === `add:${g.kind}`);
    if (!ghost) return;
    // A page that needs words first (an issue's Previously… with no recap yet) opens its editor; saving switches it on.
    if (ghost.write) return setDialog({ kind: 'plate', plate: ghost.kind });
    edit.commit([{ op: 'book', patch: ghost.patch }], `${ghost.label} added`, { label: 'Change book pages' });
    focusItem(ghost.kind);
  };
  /** `at`: the clip the key was pressed on, which settles as the edit comes back (fn-feel's undo moment). */
  const undo = (at?: Element | null) => {
    if (studio.canUndo) studio.undo(at);
    else if (!edit.undoLast()) say('Nothing to undo here.');
  };

  // ── Keyboard (roving focus; every key also exists in the clip menu) ────────

  const onItemKey = (e: React.KeyboardEvent<HTMLDivElement>, item: Item, index: number) => {
    const k = e.key;
    if (k === 'Escape' && dragRef.current) {
      e.preventDefault();
      return cancelDrag();
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault();
      const dir = k === 'ArrowRight' ? 1 : -1;
      if (e.altKey && item.kind === 'clip' && item.clip.kind === 'page') return movePage(item.clip, pageIndex(item.key) + dir);
      return focusItem(items[Math.max(0, Math.min(items.length - 1, index + dir))]?.key);
    }
    if (k === 'Home' || k === 'End') {
      e.preventDefault();
      return focusItem(k === 'Home' ? items[0]?.key : items[items.length - 1]?.key);
    }
    if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      return activateItem(item);
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && k.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      return undo(e.currentTarget);
    }
    if (item.kind !== 'clip') return;
    const clip = item.clip;
    if (k === 'ContextMenu' || (e.shiftKey && k === 'F10')) {
      e.preventDefault();
      return openMenu(clip);
    }
    if (k === 'Delete' || k === 'Backspace') {
      if (clip.kind !== 'page') return;
      e.preventDefault();
      return remove(clip);
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    switch (k.toLowerCase()) {
      case 'm':
        e.preventDefault();
        return openMenu(clip);
      case 'v':
        e.preventDefault();
        return openVersions(clip);
      case 'd':
        if (clip.kind !== 'page') return;
        e.preventDefault();
        return duplicate(clip);
      case 'i':
        if (clip.kind !== 'page' && clip.kind !== 'cover') return;
        e.preventDefault();
        return insertAfter(clip.kind === 'page' ? clip.page?.n ?? pages.length : 0);
      default:
        return;
    }
  };

  // ── Drag to reorder (pointer events; long-press on touch) ──────────────────

  const endListeners = () => {
    const l = listeners.current;
    if (!l) return;
    window.removeEventListener('pointermove', l.move);
    window.removeEventListener('pointerup', l.up);
    window.removeEventListener('pointercancel', l.cancel);
    listeners.current = null;
  };
  function cancelDrag() {
    const s = dragRef.current;
    if (s?.timer) clearTimeout(s.timer);
    dragRef.current = null;
    endListeners();
    setDrag(null);
  }
  const lift = () => {
    const s = dragRef.current;
    if (!s) return;
    s.slots = pageKeys.map((key) => {
      const el = itemEls.current.get(key);
      return { key, left: el?.offsetLeft ?? 0, width: el?.offsetWidth ?? 0 };
    });
    s.active = true;
    // The lift (fn-feel): the shared tick; the clip shows it as LIFTED while it is carried.
    feel('lift');
    setDrag({ key: s.key, dx: 0, fromIdx: s.fromIdx, overIdx: s.fromIdx, width: s.slots[s.fromIdx]?.width ?? 0 });
  };
  function onMove(ev: PointerEvent) {
    const s = dragRef.current;
    if (!s || ev.pointerId !== s.pointerId) return;
    const dx = ev.clientX - s.startX;
    const dy = ev.clientY - s.startY;
    if (!s.active) {
      if (s.longPress) {
        if (Math.hypot(dx, dy) > 10) cancelDrag(); // a scroll, not a lift
        return;
      }
      if (Math.abs(dx) < 6) return;
      lift();
    }
    const scroller = scrollerRef.current;
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      if (ev.clientX < r.left + 40) scroller.scrollLeft -= 14;
      else if (ev.clientX > r.right - 40) scroller.scrollLeft += 14;
    }
    const content = dx + ((scroller?.scrollLeft ?? 0) - s.startScroll);
    s.moved = s.moved || Math.abs(dx) > 4;
    const over = dropIndex(s.slots, s.fromIdx, content);
    // The gap moved to another slot (fn-feel's snap): the carried clip settles in the hand with one tick, once per slot,
    // not per pointer move.
    if (over !== s.overIdx) feel('snap', itemEls.current.get(s.key));
    s.overIdx = over;
    setDrag({ key: s.key, dx: content, fromIdx: s.fromIdx, overIdx: s.overIdx, width: s.slots[s.fromIdx]?.width ?? 0 });
  }
  function onUp(ev: PointerEvent) {
    const s = dragRef.current;
    if (!s || ev.pointerId !== s.pointerId) return;
    if (s.timer) clearTimeout(s.timer);
    endListeners();
    dragRef.current = null;
    setDrag(null);
    if (!s.active) return;
    suppressUntil.current = Date.now() + 400;
    const clip = clips.find((c) => c.key === s.key);
    if (!clip) return;
    if (s.overIdx !== s.fromIdx) movePage(clip, s.overIdx);
    else if (s.longPress && !s.moved) openMenu(clip, s.el); // long-press and release: the clip menu
  }
  const onClipPointerDown = (e: React.PointerEvent<HTMLDivElement>, clip: ClipVM) => {
    if (e.button !== 0 || dragRef.current) return;
    const touch = e.pointerType !== 'mouse';
    const longPress = touch && (activation === 'longpress' || clip.kind !== 'page');
    if (clip.kind !== 'page' && !touch) return;
    const fromIdx = pageKeys.indexOf(clip.key);
    const s: DragState = {
      key: clip.key,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScroll: scrollerRef.current?.scrollLeft ?? 0,
      longPress,
      active: false,
      moved: false,
      fromIdx,
      overIdx: fromIdx,
      slots: [],
      el: e.currentTarget
    };
    dragRef.current = s;
    if (longPress) {
      s.timer = setTimeout(() => {
        if (dragRef.current !== s) return;
        if (clip.kind === 'page') lift();
        else {
          // Cover and software pages don't move: a long-press opens their menu.
          cancelDrag();
          suppressUntil.current = Date.now() + 400;
          openMenu(clip, s.el);
        }
      }, LONG_PRESS_MS);
    }
    endListeners();
    listeners.current = { move: onMove, up: onUp, cancel: cancelDrag };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', cancelDrag);
  };

  // ── Render ────────────────────────────────────────────────────────────────

  const summary = dockSummary(doc);
  const menuClip = menu ? clips.find((c) => c.key === menu.key) ?? null : null;
  const pageIdx = menuClip ? pageIndex(menuClip.key) : -1;
  const menuItems = menuClip
    ? clipMenuItems(menuClip, {
        redrawUsd: menuClip.page ? drawUsd(menuClip.key) : redrawPrice(doc, 'page', byok, prices),
        coverUsd: redrawPrice(doc, 'cover', byok, prices),
        canMoveLeft: pageIdx > 0,
        canMoveRight: pageIdx >= 0 && pageIdx < pages.length - 1,
        canAddPage: canAddPage(doc, maxPages),
        pageCount: pages.length,
        price: cost.approx,
        writeUsd: planUsd(1, byok, prices),
        editable: menuClip.page ? makeEditableView(doc, menuClip.page) : null
      })
    : [];

  const strip = (
    <div
      ref={scrollerRef}
      id={stripId}
      className={cx('min-w-0 max-w-full overflow-x-auto overscroll-x-contain [scrollbar-width:thin]', compact ? 'px-1.5 py-1' : 'px-2 pb-2 pt-0.5')}
      style={{ touchAction: drag ? 'none' : 'pan-x' }}
    >
      <div role="listbox" aria-orientation="horizontal" aria-roledescription="page timeline" aria-label="Book timeline" className="relative flex w-max items-start gap-1">
        {items.map((item, index) => {
          const tabIndex = item.key === activeKey ? 0 : -1;
          const ref = (el: HTMLDivElement | null) => {
            if (el) itemEls.current.set(item.key, el);
            else itemEls.current.delete(item.key);
          };
          if (item.kind === 'add') {
            return (
              <AddClip
                key={item.key}
                label="Add page"
                hint={addFull ?? 'a blank page at the end'}
                disabled={!!addFull}
                tabIndex={tabIndex}
                itemRef={ref}
                onActivate={() => activateItem(item)}
                onKeyDown={(e) => onItemKey(e, item, index)}
                onFocus={() => setFocusKey(item.key)}
              />
            );
          }
          const clip = item.clip;
          const j = pageKeys.indexOf(clip.key);
          const lifted = drag?.key === clip.key;
          const shift = drag ? (lifted ? drag.dx : j >= 0 ? dragShift(j, drag.fromIdx, drag.overIdx, drag.width) : 0) : 0;
          return (
            <TimelineClip
              key={clip.key}
              clip={clip}
              doc={doc}
              urlFor={studio.urlFor}
              compact={compact}
              thumbHeight={compact ? undefined : panelSize.height}
              selected={studio.focusedPageId === clip.key}
              tabIndex={tabIndex}
              shift={shift}
              lifted={lifted}
              animate={!reduceMotion}
              describedBy={hintId}
              itemRef={ref}
              onActivate={() => {
                if (Date.now() < suppressUntil.current) return;
                setFocusKey(clip.key);
                openClip(clip);
              }}
              onMenu={(anchor) => openMenu(clip, anchor)}
              onKeyDown={(e) => onItemKey(e, item, index)}
              onFocus={() => setFocusKey(clip.key)}
              onPointerDown={(e) => onClipPointerDown(e, clip)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!dragRef.current?.active) openMenu(clip, e.currentTarget);
              }}
            />
          );
        })}
      </div>
    </div>
  );

  return (
    <section
      ref={sectionRef}
      data-book-panel={compact ? 'compact' : 'dock'}
      // A clip's right-click is the clip menu (or the browser's), never QuickFinder's on top of it.
      data-no-quickfinder=""
      data-resizing={panelSize.resizing || undefined}
      aria-label="Book timeline"
      className={cx('relative w-full min-w-0 max-w-full shrink-0 overflow-hidden', !compact && 'border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)]')}
      // The dock sits on the screen's bottom edge on tablets and desktops: keep its controls out of the
      // home-indicator inset (P1-QA timeline-dock-safe-area). Phones put the tab bar there, which pads itself.
      style={!compact && !phoneLayout ? { paddingBottom: 'var(--sa-bottom, 0px)' } : undefined}
    >
      <p id={hintId} className="sr-only">
        Enter opens. M opens actions. V shows versions. Alt plus arrow keys move a page. Delete removes it; undo brings it back.
      </p>
      {!compact && (
        <div className="flex h-8 min-w-0 items-center gap-1 px-2 coarse:h-11 sm:gap-1.5 sm:px-3">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={stripId}
            onClick={() => setOpen(!open)}
            className={cx('inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[12px] font-semibold text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:px-3', FOCUS_RING)}
          >
            <ChevronUp className={cx('h-3.5 w-3.5 transition-transform motion-reduce:transition-none', !open && 'rotate-180')} aria-hidden />
            Book
          </button>
          <p className="min-w-0 flex-1 truncate text-[11.5px] tabular-nums text-[var(--ds-muted)]" title={notice || summary} role={notice ? 'status' : undefined}>
            {notice || summary}
          </p>
          {open && (
            <>
              <button
                type="button"
                aria-haspopup={ghosts.length ? 'menu' : undefined}
                aria-expanded={ghosts.length ? !!addAt : undefined}
                aria-label={ghosts.length ? 'Add to the book' : 'Add a page'}
                title={ghosts.length ? undefined : addFull}
                disabled={!ghosts.length && !!addFull}
                onClick={(e) => (ghosts.length ? setAddAt(e.currentTarget.getBoundingClientRect()) : insertAfter(pages.length))}
                className={cx(SUMMARY_ACTION, 'disabled:cursor-default disabled:opacity-35')}
                data-book-add=""
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                {ghosts.length ? 'Add' : 'Add page'}
              </button>
              <div
                role="separator"
                aria-label="Resize book panel"
                aria-orientation="horizontal"
                aria-controls={stripId}
                aria-valuemin={BOOK_THUMB_MIN}
                aria-valuemax={panelSize.max}
                aria-valuenow={panelSize.height}
                aria-valuetext={`${panelSize.height} pixel thumbnails`}
                aria-describedby={resizeHintId}
                tabIndex={0}
                title="Drag up to enlarge the book panel"
                onPointerDown={panelSize.onPointerDown}
                onKeyDown={panelSize.onKeyDown}
                className={cx('grid h-7 w-9 shrink-0 cursor-row-resize touch-none select-none place-items-center rounded-lg text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11', FOCUS_RING)}
              >
                <GripHorizontal className="h-4 w-4" aria-hidden />
              </div>
              <p id={resizeHintId} className="sr-only">Drag up to enlarge. Up and Down arrows resize; Shift changes faster. Home and End choose the limits. Enter resets. Escape cancels a drag.</p>
              <button type="button" aria-label="Scroll to earlier pages" aria-controls={stripId} disabled={!rail.earlier} onClick={() => rail.scroll(-1)} className={cx(SUMMARY_ACTION, 'disabled:cursor-default disabled:opacity-35')}>
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" aria-label="Scroll to later pages" aria-controls={stripId} disabled={!rail.later} onClick={() => rail.scroll(1)} className={cx(SUMMARY_ACTION, 'disabled:cursor-default disabled:opacity-35')}>
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </>
          )}
          {!compact && toolsRef && <div ref={toolsRef} className="flex shrink-0 items-center empty:hidden" data-book-tools />}
          {/* Comic History (versions plan §8): opens the History panel at the list; nothing while History is off,
              nor while this board already shows its History tab (one home per action). */}
          {!boardOffers.history && <TimelineHistoryLink studio={studio} />}
          {/* The Assets tab exists once the comic has an image (feature tab `visible`); no dead button before that,
              and none while the board's own Assets tab is on screen. */}
          {hasMedia(doc) && !boardOffers.media && (
            <button
              type="button"
              onClick={() => studio.setTab('media')}
              className={SUMMARY_ACTION}
              aria-label="Open Assets: every image in this comic"
              data-action="media"
            >
              <Images className="h-3.5 w-3.5" aria-hidden />
              <span className="hidden sm:inline">Assets</span>
            </button>
          )}
        </div>
      )}
      {compact && notice && (
        <p role="status" className="truncate px-2 text-[11.5px] text-[var(--ds-muted)]">
          {notice}
        </p>
      )}
      {(compact || open) && strip}
      <ClipMenu
        open={!!menuClip}
        onClose={() => setMenu(null)}
        clip={menuClip}
        anchor={menu?.rect ?? null}
        items={menuItems}
        onAction={(a) => menuClip && runAction(menuClip, a)}
      />
      <ClipMenu open={!!addAt} onClose={() => setAddAt(null)} clip={ADD_MENU} name="Add to the book" anchor={addAt} items={addMenuItems(ghosts, addFull)} onAction={add} />
      <TimelineDialog
        open={dialog?.kind === 'versions'}
        onClose={() => setDialog(null)}
        title={dialog?.kind === 'versions' ? dialog.title : ''}
        wide
      >
        {dialog?.kind === 'versions' && <VersionStack key={renderTargetKey(dialog.target)} studio={studio} target={dialog.target} initialCompare={dialog.compare} />}
      </TimelineDialog>
      <TimelineDialog open={dialog?.kind === 'plate'} onClose={() => setDialog(null)} title={dialog?.kind === 'plate' ? PLATE_LABEL[dialog.plate] : ''}>
        {dialog?.kind === 'plate' && (
          <PlateEditor
            doc={doc}
            kind={dialog.plate}
            young={youngPersonIn(youngCreatorOf(studio.caps), doc)}
            urlFor={(p) => studio.urlFor(p, { width: 360 })}
            onSave={(patch) => edit.commit([{ op: 'book', patch }], `${PLATE_LABEL[dialog.plate]} updated`, { label: 'Change book pages' })}
            onEditCover={() => {
              setDialog(null);
              studio.setTab('pages');
            }}
            onClose={() => setDialog(null)}
          />
        )}
      </TimelineDialog>
      {dialog?.kind === 'report' && <ReportPicture projectId={doc.id} target={dialog.target} onClose={() => setDialog(null)} />}
      <UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />
    </section>
  );
};

export default BookTimeline;
