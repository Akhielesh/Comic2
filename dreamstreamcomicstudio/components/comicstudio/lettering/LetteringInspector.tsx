// The lettering inspector (lettering.md §7.1–7.2). Where it goes is the page editor's call (editorModel
// `EditorLayout.inspector`, fx-editor): docked in the Page tools aside on tablets in landscape and desktops (in the
// page flow, in place of the comic's lettering styles), a bottom sheet on phones and tablets in portrait, and a floating
// panel beside the PAGE's bounds elsewhere (never over the page; it narrows to fit and stays inside its bounds).
// The Pro workspace docks it in its Properties tab. Easy and Pro are VIEWS of the same capability: Pro is gated
// only by `caps.proEditor` (true for everyone now); Easy can do everything too, and everything is also
// reachable by talking to the director. Honest warnings with one-click free fixes: outside the safe
// area, text that doesn't fit, a crowded panel, too much text for a panel (letter fit, FX2).
//
// Also the page editor's two letter-fit chips (plan §10 A4): "Too much text" (selects the panel; the inspector
// says how much it holds and offers free fixes) and "Fix balloon placement" (free: around the art's busy areas;
// paid, quoted in the user's terms: the existing gated page re-check, recheck_page).

import React, { useLayoutEffect, useRef, useState } from 'react';
import { ScanFace, TriangleAlert, X } from 'lucide-react';
import type { StudioMode } from '../../../shared/comic/capabilities';
import type { DocOp } from '../../../shared/comic/ops';
import type { Balloon, LineKind, Page } from '../../../shared/comic/doc';
import { PRO_FREE_FOOTER } from '../../../shared/comic/pro/types';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { recheckQuoteUsd as sharedRecheckQuoteUsd } from '../../../shared/comic/priceBook';
import { EasyLetteringPanel } from './EasyLetteringPanel';
import { ProLetteringPanel } from './ProLetteringPanel';
import { balloonOp, drawnSpotPatch, fixSafeAreaOps, KIND_ROW, kindOps, linesOf, moveLineToPanelOps, findLineRef, pinKeepingSizeOps, widenOps } from './styleOps';
import { useProExtras } from './pro/proExtras';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, FOCUS_RING_FLUSH, SEGMENTED_ACTIVE } from '../../chat/studioDesign';
// drawnSpotPatch moved to styleOps (lockOps uses it too); re-exported here for its existing importers.
export { drawnSpotPatch } from './styleOps';
import type { LetteringPanelProps } from './panelTypes';
import { panelCoverage, type CrowdedReason, type LetterDensity, type LetterPlan } from '../../../shared/comic/lettering/layout';
import { RADIUS_CONTROL, RADIUS_PILL, TONE_CHIP, TONE_SURFACE, TONE_TEXT } from '../../chat/studioDesign';
import { Segmented, cx } from '../board/ui';
import { LINE_KIND_LABEL, castName } from '../board/boardModel';
import { ContextMenuSheet, type ContextMenuItem } from '../mobile/touch/ContextMenuSheet';

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a floating panel of `size` goes next to `anchor` inside `viewport` (pure; tested): right of the
 * selection, else left, else below, else above, else clamped into the viewport's bottom-right.
 */
export function placeInspector(
  anchor: Rect,
  size: { w: number; h: number },
  viewport: { w: number; h: number },
  gap = 12,
  margin = 8
): { left: number; top: number; side: 'right' | 'left' | 'below' | 'above' | 'inside' } {
  const clampN = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));
  const topBeside = clampN(anchor.top, margin, viewport.h - size.h - margin);
  if (anchor.right + gap + size.w <= viewport.w - margin) return { left: anchor.right + gap, top: topBeside, side: 'right' };
  if (anchor.left - gap - size.w >= margin) return { left: anchor.left - gap - size.w, top: topBeside, side: 'left' };
  const leftAligned = clampN(anchor.left, margin, viewport.w - size.w - margin);
  if (anchor.bottom + gap + size.h <= viewport.h - margin) return { left: leftAligned, top: anchor.bottom + gap, side: 'below' };
  if (anchor.top - gap - size.h >= margin) return { left: leftAligned, top: anchor.top - gap - size.h, side: 'above' };
  return { left: clampN(viewport.w - size.w - margin, margin, viewport.w), top: clampN(viewport.h - size.h - margin, margin, viewport.h), side: 'inside' };
}

export interface LetteringInspectorProps extends Omit<LetteringPanelProps, 'lines'> {
  lineIds: string[];
  mode: StudioMode;
  onModeChange(mode: StudioMode): void;
  /** caps.proEditor — the only permission behind the Pro view. */
  canPro: boolean;
  /** Selection bounds in viewport px (the floating anchor: the panel lines up with its top). */
  anchor: Rect | null;
  /**
   * Floating only: the page's bounds (viewport px). The panel sits beside them, never over them: right of the page, else
   * left, else on the roomier side narrowed to MIN_BESIDE_W (placeBeside); only when neither side has that much room
   * does it fall back to sitting beside the selection (placeInspector).
   */
  avoid?: Rect | null;
  /** Narrow screens: a bottom sheet instead of a floating panel. */
  compact: boolean;
  /** Bottom sheet only: its height cap in px (the page editor keeps the page above it usable); it scrolls. */
  maxHeight?: number;
  /**
   * Bottom sheet only: where its foot stands (a CSS length from the screen's bottom). Tablets stand it on the collapsed
   * Page tools handle, so the handle stays in view; it then leaves the home-indicator inset to the handle.
   */
  sheetBottom?: string;
  /** The panel's root element, for the page editor's focus moves (F6, a chip that opens it, back to the balloon on close). */
  panelRef?: React.MutableRefObject<HTMLElement | null>;
  /**
   * Floating only: the area (viewport px) the panel must stay inside — on a dual-screen device the editor
   * passes the tools segment, so the panel never straddles the hinge or leaves the editor's grid.
   */
  bounds?: Rect | null;
  onClose(): void;
  /**
   * Pro Edit (COMIC_PRO_EDITOR_V2 on; PE-INSPECT): the kind row (keys 1–6), the typed transform, typed fields beside
   * every slider, Copy / Paste style (⌘⌥C / ⌘⌥V) and the Pro lettering controls behind the Pro switch. Off = today.
   * All but the kind row come from the lazily loaded Pro extras (lettering/pro/proExtras.ts): the Easy path never
   * loads them.
   */
  proEdit?: boolean;
  /**
   * In the page flow, never floating over the page. `true`: the Pro workspace's Properties tab (≥ 1024 px; its frame draws
   * the free footer and the selection owns closing). `'aside'`: the page editor's Page tools aside (fx-editor; tablets in
   * landscape and desktops), with its own close button, Easy | Pro switch (flag off, as the floating panel) and footer.
   */
  docked?: boolean | 'aside';
}

/** A placed panel clamped into `bounds` (8 px margin); unchanged without bounds. Pure; tested. */
export function clampIntoBounds(p: { left: number; top: number }, size: { w: number; h: number }, bounds: Rect | null | undefined, margin = 8): { left: number; top: number } {
  if (!bounds) return p;
  const clampN = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));
  return { left: clampN(p.left, bounds.left + margin, bounds.right - size.w - margin), top: clampN(p.top, bounds.top + margin, bounds.bottom - size.h - margin) };
}

/** The floating panel's narrowest width beside the page (px); with less room on both sides it falls back (placeInspector). */
export const MIN_BESIDE_W = 260;

/**
 * Where the floating panel goes so it never covers the page (fx-editor; pure, tested). `avoid` is the page's bounds,
 * `area` the box the panel must stay in (the editor's layout, or a foldable's tools segment), all in viewport px:
 * - a page wholly outside the area (a foldable: the page on the other screen) → the area's start ('outside');
 * - else right of the page, else left of it, at the panel's width;
 * - else the roomier side, the panel narrowed to that room when it is at least `minW`;
 * - else null (the caller falls back to placeInspector).
 * The panel lines up with `anchorTop` (the selection's top), clamped into the area.
 */
export function placeBeside(
  avoid: Rect,
  anchorTop: number,
  size: { w: number; h: number },
  area: Rect,
  gap = 12,
  margin = 8,
  minW = MIN_BESIDE_W
): { left: number; top: number; width: number; side: 'right' | 'left' | 'outside' } | null {
  const clampN = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));
  const top = clampN(Number.isFinite(anchorTop) ? anchorTop : area.top, area.top + margin, area.bottom - size.h - margin);
  const lo = area.left + margin;
  const hi = area.right - margin;
  const fullW = Math.max(0, Math.min(size.w, hi - lo));
  if (avoid.right <= area.left || avoid.left >= area.right || avoid.bottom <= area.top || avoid.top >= area.bottom) {
    return { left: lo, top, width: fullW, side: 'outside' };
  }
  const rightStart = Math.max(avoid.right + gap, lo);
  const rightRoom = hi - rightStart;
  const leftEnd = Math.min(avoid.left - gap, hi);
  const leftRoom = leftEnd - lo;
  if (rightRoom >= size.w) return { left: rightStart, top, width: size.w, side: 'right' };
  if (leftRoom >= size.w) return { left: leftEnd - size.w, top, width: size.w, side: 'left' };
  const room = Math.floor(Math.max(rightRoom, leftRoom));
  if (room < minW) return null;
  return rightRoom >= leftRoom ? { left: rightStart, top, width: room, side: 'right' } : { left: leftEnd - room, top, width: room, side: 'left' };
}

const PANEL_W = 320;

/**
 * Is there room beside the page (`avoid`) inside `area` for the floating panel, at MIN_BESIDE_W or more (placeBeside
 * finds a place)? When not, the page editor makes room before the panel shows: a landscape phone opens its collapsed side
 * sheet for the selection, so the panel never falls back to sitting over the page. Pure; tested.
 */
export const roomBesidePage = (avoid: Rect, area: Rect, panelW = PANEL_W): boolean => placeBeside(avoid, avoid.top, { w: panelW, h: 0 }, area) !== null;
/** The warnings' one-tap free fixes: compact on a mouse, real 44 px boxes on touch (they sit side by side). */
const WARN_BTN = `inline-flex shrink-0 items-center justify-center ${RADIUS_CONTROL} px-1.5 py-0.5 font-semibold text-[var(--ds-accent)] hover:bg-[var(--ds-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] coarse:min-h-11 coarse:min-w-11 coarse:px-3`;

/** A warning row: the warning tone (a word and an icon, never colour alone). */
const WARN_ROW = `flex items-center gap-2 border ${RADIUS_CONTROL} ${TONE_SURFACE.warning} px-2 py-1.5 text-[11.5px] text-[var(--ds-ink)]`;

/**
 * What the crowded warning says, by the plan's reason — never "overlaps" for a balloon the editor moved
 * precisely so that it no longer does (honest states).
 */
export const CROWDED_COPY: Record<CrowdedReason, string> = {
  overlap: 'Crowded panel — this balloon overlaps another.',
  order: 'This panel has more words than room, so this balloon is read out of order. Shorten the text, or give the panel more room.',
  outside: 'No room in its panel — the editor moved it beside the panel so nothing overlaps.',
  moved: 'No room where it was — the editor moved it so nothing overlaps.',
  cover: 'Its panel has more words than picture — the editor moved this balloon so more of the art shows. Keep here keeps it where it is drawn.'
};

/** "a caption", "a shout", "a sound effect" — the kind row's undo label ("Make it a caption"). */
const KIND_WORD: Record<LineKind, string> = { speech: 'a speech balloon', thought: 'a thought balloon', whisper: 'a whisper', shout: 'a shout', caption: 'a caption', sfx: 'a sound effect' };
export const kindWord = (kind: LineKind): string => KIND_WORD[kind];

/** The visible explanation of a dense page's smaller lettering (the chip on the page says the same). */
export const densityNote = (scale: number): string =>
  `Dense page — lettered at ${Math.round(scale * 100)}% of its size so every line fits without overlapping. Shorten the text to letter it bigger; Keep here keeps this size.`;

// ── Letter fit: too much text for a panel (FX2) ─────────────────────────────

/** One entry per panel whose lettering is too much for its picture (the plans' `dense`), by panel number. */
export const densePanels = (plans: readonly LetterPlan[]): LetterDensity[] => {
  const by = new Map<number, LetterDensity>();
  for (const p of plans) if (p.dense && !by.has(p.dense.panelN)) by.set(p.dense.panelN, p.dense);
  return [...by.values()].sort((a, b) => a.panelN - b.panelN);
};

const unitWord = (d: Pick<LetterDensity, 'unit'>, n: number) => (d.unit === 'chars' ? (n === 1 ? 'character' : 'characters') : n === 1 ? 'word' : 'words');

/**
 * What the inspector says about a panel with too much text: how much it carries, about how much it holds, and what the
 * editor already did (honest: never "fixed" — the free fixes are the user's).
 */
export const tooMuchTextCopy = (d: LetterDensity): string => {
  const pct = Math.round(d.drawn * 100);
  const head = `Too much text for panel ${d.panelN}: ${d.words} ${unitWord(d, d.words)} cover about ${pct}% of the picture — it holds about ${d.fits}.`;
  if (d.scale !== undefined && d.scale < 1) return `${head} Lettered at ${Math.round(d.scale * 100)}% of its size so more of the art shows.`;
  if (d.drawn < d.cover - 0.005) return `${head} The editor moved its balloons (partly over the panel's border) so more of the art shows.`;
  return head;
};

/** The chip's short label (plan: "Too much text for this panel"): "Too much text for panel 6" / "Too much text in 2 panels". */
export const tooMuchTextLabel = (list: readonly LetterDensity[]): string =>
  list.length === 1 ? `Too much text for panel ${list[0].panelN}` : `Too much text in ${list.length} panels`;

/** "Make it a caption" (free): a spoken line becomes a caption in the same panel (its speaker stays on the line). */
export const captionOps = (page: Page, lineId: string): DocOp[] => {
  const ref = findLineRef(page, lineId);
  if (!ref || ref.line.kind === 'caption' || ref.line.kind === 'sfx') return [];
  const ops: DocOp[] = [{ op: 'line', pageId: page.id, panelId: ref.panel.id, id: lineId, patch: { kind: 'caption' } }];
  // A caption is placed afresh (its own corner), unless the owner pinned the balloon.
  const stored = page.balloons.find((b) => b.lineId === lineId);
  if (stored && !stored.pinned && !stored.locked) ops.push({ op: 'balloons', pageId: page.id, balloons: page.balloons.filter((b) => b.lineId !== lineId) });
  return ops;
};

/**
 * The panel with the most room for a moved line: the least covered other panel (a silent one first), nearest in
 * reading order on a tie. Undefined when the page has one panel.
 */
export const roomiestPanel = (props: Pick<LetteringPanelProps, 'doc' | 'page' | 'plans' | 'H'>, fromPanelN: number): Page['panels'][number] | undefined => {
  const { doc, page, plans, H } = props;
  const cover = panelCoverage(doc, page, plans, H > 0 ? 1000 / H : undefined);
  const from = page.panels.findIndex((p) => p.n === fromPanelN);
  const candidates = page.panels
    .map((panel, i) => ({ panel, i, cover: cover[i] ?? 0, silent: !panel.lines.some((l) => l.text.trim()) }))
    .filter((c) => c.panel.n !== fromPanelN)
    .sort((a, b) => Number(b.silent) - Number(a.silent) || a.cover - b.cover || Math.abs(a.i - from) - Math.abs(b.i - from));
  return candidates[0]?.panel;
};

/**
 * The paid page re-check's quote: one vision pass at the book's QC figure (what page checks really cost, never under
 * the constant; shared/comic/priceBook.ts), plus what the comic's own check adds (`extraUsd`: a handmade book's check
 * reads its cover, plan.ts handmadeQcExtraUsd), × markup unless the user's own key — the figure the server gate uses.
 */
export const recheckQuoteUsd = (byok: boolean, prices?: Pick<PriceBook, 'qcUsd'>, extraUsd = 0): number => sharedRecheckQuoteUsd(byok, prices, extraUsd);

const CHIP_WARN = `tap-target inline-flex min-w-0 items-center gap-1 ${RADIUS_PILL} border ${TONE_CHIP.warning} px-2 py-0.5 text-[11.5px] font-medium hover:bg-[var(--ds-hover)]`;
const CHIP_PLAIN = `tap-target inline-flex min-w-0 items-center gap-1 ${RADIUS_PILL} border border-[var(--ds-hairline)] bg-[var(--ds-well)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]`;

/** The page editor's "Too much text" chip: selects the first such panel's balloons (the inspector explains and fixes). */
export const TooMuchTextChip: React.FC<{ plans: readonly LetterPlan[]; onSelect(lineIds: string[]): void }> = ({ plans, onSelect }) => {
  const list = densePanels(plans);
  if (!list.length) return null;
  const first = list[0];
  return (
    <button
      type="button"
      data-testid="too-much-text-chip"
      onClick={() => onSelect(plans.filter((p) => p.dense?.panelN === first.panelN).map((p) => p.lineId))}
      className={CHIP_WARN}
      title={`${tooMuchTextCopy(first)} Free fixes in the lettering panel: shorten, make it a caption, or move a line to a panel with room.`}
    >
      <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">{tooMuchTextLabel(list)}</span>
    </button>
  );
};

/**
 * The page editor's "Fix balloon placement" chip (FX3), for drawn pages whose check has no face data: a menu with the
 * free placement around the art's busy areas first, then the paid re-check that reads faces, quoted in the user's terms
 * (usage for governed users, never dollars; the price on their own key). Both leave pinned balloons where they are.
 */
export const PlacementFixChip: React.FC<{
  /** The re-check's quote as the user reads it (useEditorCost). */
  price: string;
  onFree(): void;
  onPaid(): void;
  /** Why the free one is unavailable (e.g. a translated edition), shown instead of "Free". */
  freeDisabled?: string;
  busy?: boolean;
}> = ({ price, onFree, onPaid, freeDisabled, busy }) => {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const items: ContextMenuItem[] = [
    {
      id: 'free',
      label: 'Place around the art',
      // Hints sit beside the label on one line (never truncated): kept short so a 320 px sheet still shows both.
      hint: freeDisabled ?? 'Free · no AI cost',
      disabled: !!freeDisabled,
      onSelect: () => {
        setAt(null);
        onFree();
      }
    },
    {
      id: 'paid',
      // The quote is on the label itself (plan: "Fix balloon placement (≈$0.004)"), in the user's terms.
      label: `Fix balloon placement · ${price}`,
      onSelect: () => {
        setAt(null);
        onPaid();
      }
    }
  ];
  return (
    <>
      <button
        type="button"
        data-testid="placement-fix-chip"
        aria-haspopup="menu"
        disabled={busy}
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom });
        }}
        className={CHIP_PLAIN}
        title={`Balloons over faces? Place them around the art (free), or fix balloon placement by reading the page again (${price}). Balloons you moved stay put.`}
      >
        <ScanFace className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">Fix balloon placement</span>
      </button>
      {at && <ContextMenuSheet open onClose={() => setAt(null)} label="Fix balloon placement" items={items} at={at} />}
    </>
  );
};

// ── The kind row (agent-editor plan §3 C3) ───────────────────────────────────

const KIND_TILE = cn(
  'flex min-h-8 min-w-0 flex-1 items-center justify-center whitespace-nowrap px-1 text-[11.5px] font-medium coarse:min-h-11 coarse:min-w-11',
  'rounded-[calc(var(--ds-radius-control)-2px)]',
  FOCUS_RING
);

/** Speech · Thought · Whisper · Shout · Caption · SFX, keys 1–6: `line {kind}` for the selection (the look follows). */
export const KindRow: React.FC<{ kinds: readonly LineKind[]; onKind(kind: LineKind): void; disabled?: boolean; title?: string }> = ({ kinds, onKind, disabled, title }) => {
  const current = kinds.length && kinds.every((k) => k === kinds[0]) ? kinds[0] : undefined;
  return (
    <div role="radiogroup" aria-label="Balloon kind" data-testid="kind-row" title={title} className="flex min-w-0 gap-0.5 overflow-x-auto rounded-[var(--ds-radius-control)] bg-[var(--ds-segment-track)] p-0.5 [scrollbar-width:none]">
      {KIND_ROW.map((k, i) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={current === k}
          aria-keyshortcuts={String(i + 1)}
          title={`${LINE_KIND_LABEL[k]} (${i + 1})`}
          disabled={disabled}
          onClick={() => onKind(k)}
          className={cn(KIND_TILE, current === k ? SEGMENTED_ACTIVE : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]', disabled && 'opacity-40')}
        >
          {k === 'sfx' ? 'SFX' : LINE_KIND_LABEL[k]}
        </button>
      ))}
    </div>
  );
};

export const LetteringInspector: React.FC<LetteringInspectorProps> = (props) => {
  const { doc, page, lineIds, plans, placements, H, apply, onEditText, mode, onModeChange, canPro, anchor, avoid, compact, maxHeight, sheetBottom, bounds, onClose, proEdit, docked, panelRef } = props;
  const rectKey = (r: Rect | null | undefined) => (r ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}` : '');
  const boundsKey = rectKey(bounds);
  const ref = useRef<HTMLDivElement | null>(null);
  const setRef = (el: HTMLDivElement | null) => {
    ref.current = el;
    if (panelRef) panelRef.current = el;
  };
  const [pos, setPos] = useState<{ left: number; top: number; width?: number } | null>(null);
  const lines = linesOf(page, lineIds);
  const view: StudioMode = canPro ? mode : 'easy';
  const anchorKey = rectKey(anchor);
  const avoidKey = rectKey(avoid);
  const floating = !compact && !docked;

  // Re-place whenever the anchor, the page, the view or the panel's own size changes (a taller Pro tab must not
  // push the panel past the bottom of the viewport). setPos bails out when nothing moved.
  const [sizeTick, setSizeTick] = useState(0);
  useLayoutEffect(() => {
    if (!floating || !anchor || typeof window === 'undefined') {
      setPos((cur) => (cur === null ? cur : null));
      return;
    }
    const el = ref.current;
    const viewport = { w: window.innerWidth, h: window.innerHeight };
    const size = { w: Math.min(PANEL_W, Math.max(0, viewport.w - 16)), h: el?.offsetHeight || 420 };
    const area: Rect = bounds ?? { left: 0, top: 0, right: viewport.w, bottom: viewport.h };
    const beside = avoid ? placeBeside(avoid, anchor.top, size, area) : null;
    const p: { left: number; top: number; width?: number } = beside
      ? { left: beside.left, top: beside.top, ...(beside.width < size.w ? { width: beside.width } : {}) }
      : clampIntoBounds(placeInspector(anchor, size, viewport), size, bounds);
    setPos((cur) => (cur && cur.left === p.left && cur.top === p.top && cur.width === p.width ? cur : p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorKey, avoidKey, boundsKey, floating, view, lineIds.join('|'), sizeTick]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!floating || !el || typeof ResizeObserver === 'undefined') return;
    let last = el.offsetHeight;
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      if (Math.abs(h - last) < 1) return;
      last = h;
      setSizeTick((t) => t + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [floating, lines.length > 0]);

  // Pro Edit: the keys (1–6, ⌘⌥C / ⌘⌥V), the typed transform and the typed fields arrive with the Pro extras.
  const pro = useProExtras(!!proEdit);

  if (!lines.length) return null;
  // The selection the Pro parts edit: they are keyed by it, so each balloon gets fresh fields and a fresh refusal note.
  const target = lineIds.join(',');
  const selPlans = plans.filter((p) => lineIds.includes(p.lineId));
  const outside = selPlans.filter((p) => p.outOfSafeArea && !p.locked);
  const overflow = selPlans.filter((p) => p.overflow);
  // The drawn plan is the truth (the editor's own placement may flag a line the drawn page fits fine).
  const crowded = lineIds.filter((id) => {
    const plan = selPlans.find((p) => p.lineId === id);
    return plan ? !!plan.crowded : placements.crowded.has(id);
  });
  const crowdedWhy: CrowdedReason = ((): CrowdedReason => {
    const id = crowded[0];
    const plan = id ? selPlans.find((p) => p.lineId === id) : undefined;
    return plan?.crowdedReason ?? (id ? placements.reasons?.get(id) : undefined) ?? 'moved';
  })();
  const dense = selPlans.find((p) => typeof p.densityScale === 'number' && p.densityScale < 1);
  const one = lines.length === 1 ? lines[0] : undefined;
  // Too much text for the selection's panel (letter fit): the panel's own numbers and free fixes.
  const tooMuch = selPlans.find((p) => p.dense)?.dense;
  const roomy = tooMuch && one && !props.editionLang ? roomiestPanel(props, tooMuch.panelN) : undefined;
  const caption = tooMuch && one && !props.editionLang ? captionOps(page, one.id) : [];
  const showCrowded = crowded.length > 0 && !!one;
  const title = one ? `${LINE_KIND_LABEL[one.kind]}${one.speakerId ? ` · ${castName(doc, one.speakerId)}` : ''}` : `${lines.length} balloons`;
  const nextPanelFor = (id: string) => {
    const ref2 = findLineRef(page, id);
    if (!ref2) return undefined;
    const i = page.panels.findIndex((p) => p.id === ref2.panel.id);
    return page.panels[i + 1] ?? page.panels[i - 1];
  };

  const body = (
    <>
      <header className={docked ? 'flex items-center gap-2 border-b border-[var(--ds-hairline)] pb-2' : 'flex items-center gap-2 border-b border-[var(--ds-hairline)] px-3 py-2'}>
        <h3 className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[var(--ds-ink)]">{title}</h3>
        {/* Flag on (proEdit), the editor header's Easy | Pro switch is the one switch (PE-SHELL (e), M6): the floating,
            sheet and aside inspectors do not repeat it, as the Pro dock and the lettering toolbar do not. */}
        {canPro && docked !== true && !proEdit && (
          <Segmented<StudioMode>
            label="Editor view"
            size="xs"
            value={view}
            onChange={onModeChange}
            options={[
              { value: 'easy', label: 'Easy', title: 'Big friendly controls' },
              { value: 'pro', label: 'Pro', title: 'Every typography and bubble control' }
            ]}
          />
        )}
        {docked !== true && <button
          type="button"
          aria-label="Close the lettering panel"
          onClick={onClose}
          className={`grid h-7 w-7 place-items-center ${RADIUS_CONTROL} text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] coarse:h-11 coarse:w-11`}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>}
      </header>
      {proEdit && (
        <div className={docked ? 'pt-2' : 'px-3 pt-2'}>
          <KindRow kinds={lines.map((l) => l.kind)} onKind={(k) => apply(kindOps(page, lineIds, k), { label: `Make it ${kindWord(k)}` })} />
        </div>
      )}
      {pro && <pro.ProInspectorKeys doc={doc} page={page} lineIds={lineIds} apply={apply} />}
      <div className={docked ? 'min-w-0 space-y-3 py-3' : cx('min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3', !compact && 'max-h-[min(70vh,560px)]')}>
        {(outside.length > 0 || overflow.length > 0 || showCrowded || !!tooMuch) && (
          <ul className="space-y-1.5" aria-label="Lettering warnings">
            {outside.length > 0 && (
              <li className={WARN_ROW}>
                <TriangleAlert className={`h-3.5 w-3.5 shrink-0 ${TONE_TEXT.warning}`} aria-hidden />
                <span className="min-w-0 flex-1">Too close to the page edge (outside the safe area).</span>
                <button
                  type="button"
                  className={WARN_BTN}
                  onClick={() => apply(fixSafeAreaOps(doc, page, plans, H, placements.balloons, outside.map((p) => p.lineId)), { label: 'Move inside the safe area' })}
                >
                  Fix
                </button>
              </li>
            )}
            {overflow.length > 0 && (
              <li className={WARN_ROW}>
                <TriangleAlert className={`h-3.5 w-3.5 shrink-0 ${TONE_TEXT.warning}`} aria-hidden />
                <span className="min-w-0 flex-1">The text doesn’t fit — shorten it or widen the balloon.</span>
                <button
                  type="button"
                  className={WARN_BTN}
                  onClick={() => apply(widenOps(doc, page, plans, overflow.map((p) => p.lineId), placements.balloons), { label: 'Widen balloon' })}
                >
                  Widen
                </button>
              </li>
            )}
            {tooMuch && (
              <li className={`${WARN_ROW} flex-wrap`} data-testid="too-much-text">
                <TriangleAlert className={`h-3.5 w-3.5 shrink-0 ${TONE_TEXT.warning}`} aria-hidden />
                <span className="min-w-0 flex-1" data-testid="too-much-text-copy">
                  {tooMuchTextCopy(tooMuch)}
                </span>
                {/* The crowded row (when shown) already offers Shorten and the next panel: no button twice. */}
                {one && !showCrowded && (
                  <button type="button" className={WARN_BTN} onClick={() => onEditText(one.id)}>
                    Shorten
                  </button>
                )}
                {one && caption.length > 0 && (
                  <button type="button" className={WARN_BTN} title="A caption sits in the panel's corner, with no tail (free)" onClick={() => apply(caption, { label: 'Make it a caption' })}>
                    Make it a caption
                  </button>
                )}
                {one && roomy && !(showCrowded && nextPanelFor(one.id)?.id === roomy.id) && (
                  <button
                    type="button"
                    className={WARN_BTN}
                    title={`Panel ${roomy.n} has room for it (free)`}
                    onClick={() => apply(moveLineToPanelOps(page, one.id, roomy.id), { label: 'Move line to another panel' })}
                  >
                    Move to panel {roomy.n}
                  </button>
                )}
                {props.onAskAI && (
                  <button
                    type="button"
                    className={WARN_BTN}
                    title="The director suggests shorter lines (a chat message)"
                    onClick={() =>
                      props.onAskAI!(
                        `Panel ${tooMuch.panelN} on page ${page.n} has too much text for its picture (${tooMuch.words} ${unitWord(tooMuch, tooMuch.words)}; it holds about ${tooMuch.fits}). Shorten its lines to fit, keeping what they say.`
                      )
                    }
                  >
                    Ask to trim
                  </button>
                )}
              </li>
            )}
            {showCrowded && one && (
              <li className={`${WARN_ROW} flex-wrap`}>
                <TriangleAlert className={`h-3.5 w-3.5 shrink-0 ${TONE_TEXT.warning}`} aria-hidden />
                <span className="min-w-0 flex-1" data-testid="crowded-reason" data-reason={crowdedWhy}>
                  {CROWDED_COPY[crowdedWhy]}
                </span>
                <button type="button" className={WARN_BTN} onClick={() => onEditText(one.id)}>
                  Shorten
                </button>
                <button
                  type="button"
                  title={crowdedWhy === 'overlap' ? 'Keep this balloon where it is (it may overlap); the editor stops moving it' : 'Keep this balloon where it is drawn, at this size; the editor stops moving it'}
                  className={WARN_BTN}
                  onClick={() =>
                    apply(pinKeepingSizeOps([balloonOp(page, one.id, { ...drawnSpotPatch(page, one.id, placements.balloons), pinned: true }, placements.balloons)], page, plans, [one.id], props.editionLang), {
                      label: 'Keep balloon here'
                    })
                  }
                >
                  Keep here
                </button>
                {nextPanelFor(one.id) && (
                  <button
                    type="button"
                    className={WARN_BTN}
                    onClick={() => apply(moveLineToPanelOps(page, one.id, nextPanelFor(one.id)!.id), { label: 'Move line to another panel' })}
                  >
                    Move to panel {nextPanelFor(one.id)!.n}
                  </button>
                )}
              </li>
            )}
          </ul>
        )}
        {dense && (
          <p data-testid="density-note" role="note" className={`${RADIUS_CONTROL} bg-[var(--ds-well)] px-2 py-1.5 text-[11.5px] leading-snug text-[var(--ds-ink)]`}>
            {densityNote(dense.densityScale!)}
          </p>
        )}
        {one && !one.text.trim() && (
          <p data-testid="empty-line-note" role="status" className={`${RADIUS_CONTROL} bg-[var(--ds-well)] px-2 py-1.5 text-[11.5px] leading-snug text-[var(--ds-ink)]`}>
            This line is empty, so no balloon is drawn. Type it in the script (Page tools), or Delete it below.
          </p>
        )}
        {pro && view === 'pro' && <pro.TransformSection key={target} doc={doc} page={page} plans={plans} H={H} lineIds={lineIds} balloons={placements.balloons} apply={apply} editionLang={props.editionLang} />}
        {view === 'pro' ? <ProLetteringPanel {...props} lines={lines} /> : <EasyLetteringPanel {...props} lines={lines} />}
      </div>
      {/* In the Pro dock, the workspace's panel frame draws the free footer under the whole column. */}
      {docked !== true && (
        <p className={cx('border-t border-[var(--ds-hairline)] text-[10.5px] text-[var(--ds-muted)]', docked ? 'pt-1.5' : 'px-3 py-1.5')} data-testid={proEdit ? 'pro-free-footer' : undefined}>
          {proEdit ? PRO_FREE_FOOTER : 'Free — done by the editor, no AI cost.'}
        </p>
      )}
    </>
  );

  // Esc closes the panel (the page editor keeps the selection and puts focus back on the balloon). F6 is the page
  // editor's key between the selected balloon and this panel; tabIndex -1 lets it (and a chip that opens it) land here.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
  };
  // (Only the page editor's own panel takes F6: the Pro dock's part passes no panelRef and claims no key.)
  const focusable = { tabIndex: -1, ...(panelRef ? { 'aria-keyshortcuts': 'F6' } : {}), onKeyDown };

  if (docked) {
    return (
      <section
        ref={setRef}
        aria-label="Lettering"
        data-testid="lettering-inspector"
        data-presentation={docked === 'aside' ? 'aside' : 'docked'}
        className={cn('flex min-w-0 flex-col', FOCUS_RING_FLUSH)}
        {...focusable}
      >
        {body}
      </section>
    );
  }

  if (compact) {
    return (
      <div
        ref={setRef}
        role="dialog"
        aria-label="Lettering"
        data-testid="lettering-inspector"
        data-presentation="sheet"
        className={cn(
          // Hairlines on three sides, as the Page tools sheet it stands on: centred at 720 px on a tablet its sides show
          // against the canvas (in dark mode the shadow alone does not).
          'fixed inset-x-0 bottom-0 z-[85] mx-auto flex max-h-[62vh] w-full max-w-[720px] flex-col rounded-t-2xl border border-b-0 border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] shadow-[0_-12px_40px_rgba(0,0,0,0.25)]',
          FOCUS_RING_FLUSH
        )}
        style={{
          // On a tablet it stands on the Page tools handle, which keeps the home-indicator inset; on a phone it pads it.
          ...(sheetBottom ? { bottom: sheetBottom } : { paddingBottom: 'var(--sa-bottom-eff, env(safe-area-inset-bottom, 0px))' }),
          ...(typeof maxHeight === 'number' && Number.isFinite(maxHeight) && maxHeight > 0 ? { maxHeight: `min(62vh, ${Math.round(maxHeight)}px)` } : {})
        }}
        onPointerDown={(e) => e.stopPropagation()}
        {...focusable}
      >
        <span aria-hidden className="mx-auto mt-1.5 h-1 w-9 rounded-full bg-[var(--ds-well-strong)]" />
        {body}
      </div>
    );
  }
  return (
    <div
      ref={setRef}
      role="dialog"
      aria-label="Lettering"
      data-testid="lettering-inspector"
      data-presentation="floating"
      className={cn(
        'fixed z-[85] flex w-[320px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] shadow-[0_18px_60px_rgba(0,0,0,0.28)] backdrop-blur-xl',
        FOCUS_RING_FLUSH
      )}
      style={{
        // Beside the page, narrowed to the room there is (placeBeside); never over the page.
        ...(pos ? { left: pos.left, top: pos.top, ...(pos.width ? { width: pos.width } : {}) } : { right: 16, top: 72 }),
        // Inside its bounds (a dual-screen segment) the whole panel fits: its body scrolls instead.
        ...(bounds ? { maxHeight: Math.max(160, Math.round(bounds.bottom - bounds.top - 16)) } : {})
      }}
      onPointerDown={(e) => e.stopPropagation()}
      {...focusable}
    >
      {body}
    </div>
  );
};

export default LetteringInspector;
