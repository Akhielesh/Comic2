// Per-clip actions (timeline.md §4.2 "ClipMenu"; mobile.md §5.5 filmstrip menu). Every keyboard
// shortcut of the timeline is also an item here (no hidden-only paths). Free actions say "Free";
// paid ones show the registry price and go through the normal gate (never spent from here).
// Presented through AdaptiveSheet (popover on desktop, bottom sheet on phones once P1-SHELL lands),
// in a fixed, portal-mounted anchor so the filmstrip's scroller can never clip it.

import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Copy,
  Crop,
  EyeOff,
  Flag,
  Layers,
  LayoutGrid,
  MessageSquareWarning,
  Plus,
  RefreshCw,
  Sparkles,
  SplitSquareHorizontal,
  SquarePen,
  Trash2,
  Type,
  Users
} from 'lucide-react';
import { planUsd } from '../../../shared/comic/priceBook';
import { isExtrasSlot } from '../../../shared/comic/book';
import { failClosedMoney } from './bookModel';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import type { ClipVM, GhostPlate } from './bookModel';
import { TONE_TEXT } from '../../chat/studioDesign';
import { cx, FOCUS_RING } from './ui';

export type ClipAction =
  | 'open'
  | 'versions'
  | 'compare'
  | 'redraw'
  | 'fit'
  | 'panels'
  | 'duplicate'
  | 'insert'
  | 'write'
  | 'move_left'
  | 'move_right'
  | 'delete'
  | 'cover_redesign'
  | 'cover_text'
  | 'report'
  | 'plate_edit'
  | 'plate_hide'
  | 'extras'
  /** A page card's own row (board/PagesTab CardMenuItem): the card runs it. */
  | `card:${string}`
  /** A row of the book strip's Add menu (addMenuItems): a blank page, or a page the studio makes by itself. */
  | `add:${string}`;

export interface ClipMenuItem {
  action: ClipAction;
  label: string;
  /** "Free", "≈ $0.06", "Alt+→" … */
  meta?: string;
  icon: React.ReactNode;
  disabled?: boolean;
  /** Why it is disabled (shown as the item's title and to screen readers). */
  reason?: string;
  danger?: boolean;
  shortcut?: string;
}

const icon = (C: React.ComponentType<{ className?: string }>) => <C className="h-4 w-4" />;

/** Not the person's own: an upload, or a photo of theirs straightened or fitted (a handmade book's cover), which stays among
 *  the comic's references. */
const isStudioArt = (asset: ClipVM['asset']): boolean => !!asset && asset.source !== 'upload' && !/^u\/[^/]+\/p\/[^/]+\/ref\//.test(asset.path);

/**
 * The items for a clip (pure; tested). `price` prints a quote for the viewer (conversation/cost
 * useCostFormat(studio).approx: "≈ $0.06" for admins / own key, "≈2% of your usage" for governed
 * users); without it, quotes read in usage terms — never dollars by default. `writeUsd` is the
 * writer's quote (markup included unless BYOK; default: the plan price with markup).
 */
export function clipMenuItems(
  clip: ClipVM,
  opts: {
    redrawUsd: number;
    coverUsd: number;
    canMoveLeft: boolean;
    canMoveRight: boolean;
    canAddPage: boolean;
    pageCount: number;
    price?: (usd: number) => string;
    writeUsd?: number;
    /** "Make panels editable" (free; board/cellsModel.ts makeEditableView): shown when given, waiting when disabled. */
    editable?: { disabled: boolean; reason?: string } | null;
  }
): ClipMenuItem[] {
  const price = opts.price ?? failClosedMoney;
  const writeUsd = opts.writeUsd ?? planUsd(1, false);
  // A picture the studio made and shows here; a withheld one has its own way to ask for a second look.
  const report: ClipMenuItem[] = clip.target && clip.drawn && !clip.blocked && isStudioArt(clip.asset) ? [{ action: 'report', label: 'Report this picture', icon: icon(MessageSquareWarning) }] : [];
  const busyReason = clip.busy ? `${clip.label} is still drawing — wait for it to finish.` : undefined;
  // PUB-4: the Extras' plates are chosen in the Publish sheet's Extras row: their one item opens it there.
  if (clip.plate && isExtrasSlot(clip.kind)) return [{ action: 'extras', label: 'Change the Extras', meta: 'Free', icon: icon(BookOpen) }];
  if (clip.plate) {
    return [
      {
        action: 'plate_edit',
        label:
          clip.kind === 'title'
            ? 'Edit title text'
            : clip.kind === 'previously'
              ? 'Edit Previously…'
              : clip.kind === 'cast'
                ? 'Preview'
                : clip.kind === 'end'
                  ? 'Edit credits'
                  : 'Edit blurb',
        meta: 'Free',
        icon: icon(Type)
      },
      { action: 'plate_hide', label: `Hide ${clip.label.toLowerCase()}`, meta: 'Free', icon: icon(EyeOff) }
    ];
  }
  if (clip.kind === 'cover') {
    const items: ClipMenuItem[] = [];
    if (clip.versions > 0) items.push({ action: 'versions', label: `Versions (${clip.versions})`, meta: 'Free', icon: icon(Layers), shortcut: 'V' });
    if (clip.versions > 1) items.push({ action: 'compare', label: 'Compare versions…', meta: 'Free', icon: icon(SplitSquareHorizontal) });
    if (clip.mismatch) items.push({ action: 'fit', label: `Fit to ${clip.mismatch.want}`, meta: 'Free', icon: icon(Crop), disabled: clip.busy, reason: busyReason });
    items.push({
      action: 'cover_redesign',
      label: clip.drawn ? 'Make another cover' : 'Make the cover',
      meta: price(opts.coverUsd),
      icon: icon(RefreshCw),
      disabled: clip.busy,
      reason: busyReason
    });
    items.push({ action: 'cover_text', label: 'Cover title & tagline', meta: 'Free', icon: icon(Type) });
    items.push({ action: 'insert', label: 'Add a blank page at the start', meta: 'Free', icon: icon(Plus), shortcut: 'I', disabled: !opts.canAddPage, reason: opts.canAddPage ? undefined : 'This comic is at its page limit.' });
    items.push(...report);
    return items;
  }
  // Pages.
  const page = clip.page;
  const items: ClipMenuItem[] = [{ action: 'open', label: 'Open page', meta: 'Enter', icon: icon(SquarePen) }];
  if (clip.versions > 0) items.push({ action: 'versions', label: `Versions (${clip.versions})`, meta: 'Free', icon: icon(Layers), shortcut: 'V' });
  if (clip.versions > 1) items.push({ action: 'compare', label: 'Compare versions…', meta: 'Free', icon: icon(SplitSquareHorizontal) });
  if (clip.mismatch) items.push({ action: 'fit', label: `Fit to ${clip.mismatch.want}`, meta: 'Free', icon: icon(Crop), disabled: clip.busy, reason: busyReason });
  if (page && opts.editable) items.push({ action: 'panels', label: 'Make panels editable', meta: 'Free', icon: icon(LayoutGrid), disabled: opts.editable.disabled, reason: opts.editable.reason });
  if (page?.panels.length) {
    items.push({
      action: 'redraw',
      label: clip.drawn ? 'Redraw (new take)' : 'Draw this page',
      meta: price(opts.redrawUsd),
      icon: icon(RefreshCw),
      disabled: clip.busy,
      reason: busyReason
    });
  } else {
    items.push({ action: 'write', label: 'Write this page with AI', meta: price(writeUsd), icon: icon(Sparkles) });
  }
  const full = opts.canAddPage ? undefined : 'This comic is at its page limit.';
  items.push({ action: 'duplicate', label: 'Duplicate', meta: 'Free', icon: icon(Copy), shortcut: 'D', disabled: clip.busy || !opts.canAddPage, reason: busyReason ?? full });
  items.push({ action: 'insert', label: 'Insert blank page after', meta: 'Free', icon: icon(Plus), shortcut: 'I', disabled: !opts.canAddPage, reason: full });
  items.push({ action: 'move_left', label: 'Move earlier', meta: 'Alt+←', icon: icon(ArrowLeft), disabled: !opts.canMoveLeft });
  items.push({ action: 'move_right', label: 'Move later', meta: 'Alt+→', icon: icon(ArrowRight), disabled: !opts.canMoveRight });
  items.push(...report);
  items.push({
    action: 'delete',
    label: 'Delete page',
    meta: 'Undo',
    icon: icon(Trash2),
    danger: true,
    disabled: clip.busy || opts.pageCount <= 1,
    reason: busyReason ?? (opts.pageCount <= 1 ? 'A comic needs at least one page.' : undefined),
    shortcut: 'Del'
  });
  return items;
}

/** The one Add menu of the book strip: a blank page at the end, then the pages the studio makes by itself. All free. */
export const addMenuItems = (ghosts: readonly GhostPlate[], full?: string): ClipMenuItem[] => [
  { action: 'add:page', label: 'Blank page at the end', icon: icon(Plus), disabled: !!full, reason: full },
  ...ghosts.map((g): ClipMenuItem => ({ action: `add:${g.kind}`, label: g.label, icon: icon(PLATE_ICON[g.kind] ?? BookOpen) }))
];
const PLATE_ICON: Partial<Record<GhostPlate['kind'], React.ComponentType<{ className?: string }>>> = { title: Type, cast: Users, end: Flag, back_cover: BookOpen };

const MENU_W = 272;

export interface ClipMenuProps {
  open: boolean;
  onClose(): void;
  /** What the menu is about: its label names the menu. */
  clip: Pick<ClipVM, 'label'> | null;
  /** The menu's spoken name, when "<label> actions" is not it. */
  name?: string;
  anchor: DOMRect | null;
  items: ClipMenuItem[];
  onAction(action: ClipAction): void;
}

export const ClipMenu: React.FC<ClipMenuProps> = ({ open, onClose, clip, name, anchor, items, onAction }) => {
  const listRef = useRef<HTMLDivElement>(null);
  // What the menu is placed against: the opener's box as it shows on screen, fixed in the viewport and taking no taps
  // (a tap on the card behind it closes the menu, as any tap outside does). Given an anchor, the popover is placed by
  // PopSheet's placeSheet: on the side asked for, flipped when the other side has clearly more room, and never taller
  // than the room it has (it scrolls inside), so a tall page card near the foot of the screen never sends its menu
  // past the bottom edge. Phones present the same menu as a bottom sheet, which this does not change.
  const anchorRef = useRef<HTMLDivElement>(null);
  if (!open || !clip || typeof document === 'undefined') return null;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const rect = anchor ?? ({ left: 8, top: vh - 8, bottom: vh - 8 } as DOMRect);
  const width = Math.min(MENU_W, vw - 16);
  const left = Math.max(8, Math.min(rect.left, vw - width - 8));
  // The part of the opener on screen: a card scrolled partly out of view offers only the room beside what shows.
  const top = Math.max(0, Math.min(rect.top, vh));
  const bottom = Math.max(top, Math.min(rect.bottom, vh));
  const above = top > Math.min(360, vh * 0.5);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const els = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? []);
    if (!els.length) return;
    e.preventDefault();
    const i = els.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? els.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length;
    els[next]?.focus();
  };
  return createPortal(
    <>
      {/* A sibling before the sheet, never its parent: React sets a parent's ref only after its children's layout
          effects have run, and the sheet places itself in one. Empty, so nothing in it is read or tapped. */}
      <div ref={anchorRef} data-clip-menu-anchor="" aria-hidden className="pointer-events-none fixed" style={{ left, width, top, height: bottom - top }} />
      <AdaptiveSheet
        open
        onClose={onClose}
        label={name ?? `${clip.label} actions`}
        title={clip.label}
        anchorRef={anchorRef}
        placement={above ? 'above' : 'below'}
        align="stretch"
        presentation="auto"
        detents={['content']}
      >
        <div ref={listRef} role="menu" aria-label={name ?? `${clip.label} actions`} className="p-1.5" onKeyDown={onKey}>
          {items.map((it, i) => (
            <button
              key={it.action}
              type="button"
              role="menuitem"
              data-autofocus={i === 0 ? '' : undefined}
              disabled={it.disabled}
              title={it.reason}
              aria-description={it.reason}
              onClick={() => {
                onClose();
                onAction(it.action);
              }}
              className={cx(
                'flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-45 coarse:min-h-[44px]',
                FOCUS_RING,
                it.danger ? TONE_TEXT.danger : 'text-[var(--ds-ink)]'
              )}
            >
              <span className="shrink-0 text-[var(--ds-muted)]" aria-hidden>
                {it.icon}
              </span>
              <span className="min-w-0 flex-1 truncate">{it.label}</span>
              {it.meta && <span className="shrink-0 text-[11px] tabular-nums text-[var(--ds-muted)]">{it.meta}</span>}
            </button>
          ))}
        </div>
      </AdaptiveSheet>
    </>,
    document.body
  );
};

export default ClipMenu;
