// How the studio composer lays out, decided by the COMPOSER's own width (never the viewport's): a 290 px chat column on
// a tablet is as tight as a phone, and a 390 px column on a laptop is tighter than most phones. One pure decision, so
// the breakpoints are unit-tested (composerFit.test.ts); StudioComposer measures and renders it.
//
//   roomy   (≥ ROOMY_PX)  the long placeholder, the quality chip's "{Tier} · {Model}", the voice toggle beside the mic.
//   narrow  (< STACK_PX)  Research folds into the + menu, and the option chips (Quality, Format, Style) take their own
//                         row under the box, so Send / Queue / Stop always keep their room.
//   between               the chips share the toolbar row only when they fit beside the tools and the action group
//                         (measured natural widths); otherwise they take their own row too, so a mouse reaches every
//                         chip without a hidden scroller.
//   short windows         phones in landscape keep the box and every control on one row (height is what is scarce
//                         there); the chips scroll, with edge chevrons and the wheel on fine pointers.
//   short phones          a phone in portrait under SHORT_PHONE_PX tall never gives the chips a row of their own:
//                         Format and Style become rows of the + menu ("Comic options"), so the toolbar is one row and
//                         the message list keeps its 45 % of the height.

/** From this composer width: the long placeholder, "{Tier} · {Model}" and the voice toggle beside the mic. */
export const ROOMY_PX = 400;
/** Below this composer width the chips take their own row and Research moves into the + menu. */
export const STACK_PX = 420;
/**
 * A phone's window under this tall keeps Format and Style in the + menu rather than on a row of their own. Measured at
 * 360 x 740 with the chips' own row, the message list keeps exactly the 45 % floor with notes queued (52 % idle), so in
 * any shorter window that row would push it under (at 320 x 568: 37 % idle, 29 % queued).
 */
export const SHORT_PHONE_PX = 740;
/** The toolbar's gap (gap-1.5). */
export const TOOLBAR_GAP_PX = 6;
/** Send, Stop and the icon-only Queue: 36 px with a mouse, 44 on touch (h-9 / coarse:h-11). */
export const ACTION_BTN_PX = { fine: 36, coarse: 44 } as const;
/**
 * The spelled-out Queue on a roomy composer: px-3.5 on each side, the 16 px icon, a 6 px gap and "Queue" in 13 px
 * medium (about 40 px in IBM Plex Sans), rounded up so a slightly wider fallback face still fits.
 */
export const QUEUE_LABELLED_PX = 96;

export interface ComposerFitInput {
  /** The composer's measured width; 0 before the first measure. */
  width: number;
  /** The phone layout: the stand-in until the composer is measured. */
  phone: boolean;
  /** Short windows: the box and its controls share one row. */
  inlineRow?: boolean;
  /** A phone's docked composer in a window under SHORT_PHONE_PX tall: chips that would need their own row go into +. */
  shortPhone?: boolean;
  /** The toolbar row's inner width (0 = not measured). */
  row?: number;
  /** The tools (+, Research, mic, voice toggle) and the action group (Stop, Queue, Send) at their natural widths. */
  tools?: number;
  /** The option chips at their natural width, the strip's padding included. */
  chips?: number;
}

export interface ComposerFit {
  roomy: boolean;
  narrow: boolean;
  /** Research is a row of the + menu instead of its own button. */
  researchInMenu: boolean;
  /** The chips take their own row under the box. */
  stackChips: boolean;
  /** Format and Style are rows of the + menu instead (a short phone): the toolbar keeps one row. */
  optionsInMenu: boolean;
}

/**
 * The widest the action group gets in this mode, so the chips do not change rows the moment a turn starts: Send alone
 * and Stop take the same room, but with the queue on a turn shows Stop and Queue side by side. The inline layout is
 * decided against this, never the group's current width (which would move the chips to their own row on every send
 * and back at the end of every turn).
 */
export const actionGroupReserve = ({ queueMode, coarse, roomy }: { queueMode: boolean; coarse: boolean; roomy: boolean }): number => {
  const btn = coarse ? ACTION_BTN_PX.coarse : ACTION_BTN_PX.fine;
  return queueMode ? btn + TOOLBAR_GAP_PX + (roomy ? QUEUE_LABELLED_PX : btn) : btn;
};

/** Whether the chips fit on the toolbar row beside the tools and the actions (unknown sizes: they are taken to fit). */
export const chipsFitInline = (row: number, tools: number, chips: number): boolean => !(row > 0 && tools > 0 && chips > 0) || tools + 2 * TOOLBAR_GAP_PX + chips <= row;

export const composerFit = ({ width, phone, inlineRow = false, shortPhone = false, row = 0, tools = 0, chips = 0 }: ComposerFitInput): ComposerFit => {
  const measured = width > 0;
  const roomy = measured ? width >= ROOMY_PX : !phone;
  const narrow = measured ? width < STACK_PX : phone;
  const ownRow = !inlineRow && (narrow || !chipsFitInline(row, tools, chips));
  const optionsInMenu = ownRow && shortPhone;
  return { roomy, narrow, researchInMenu: narrow, stackChips: ownRow && !optionsInMenu, optionsInMenu };
};

/**
 * The natural width of a strip of non-shrinking children: from the first visible child's left edge to the last one's
 * right edge, plus the strip's own horizontal padding. Independent of the strip's width and its scroll position (the
 * children's rects scroll together), so the same chips measure the same whether they sit on their own row or beside
 * the tools. Hidden children (display:none: a quality chip that stepped aside) measure 0 and are skipped.
 */
export const contentWidthOf = (el: HTMLElement | null): number => {
  if (!el) return 0;
  let left = Infinity;
  let right = -Infinity;
  for (const child of Array.from(el.children)) {
    const r = child.getBoundingClientRect();
    if (r.width <= 0) continue;
    left = Math.min(left, r.left);
    right = Math.max(right, r.right);
  }
  if (!(right > left)) return 0;
  let pad = 0;
  try {
    const s = getComputedStyle(el);
    pad = (parseFloat(s.paddingLeft) || 0) + (parseFloat(s.paddingRight) || 0);
  } catch {
    /* no computed style (detached): the children alone */
  }
  return right - left + pad;
};

/**
 * A vertical mouse wheel over a strip that scrolls sideways: how far to move it, or 0 to leave the wheel to the page
 * (the gesture is already sideways, it is a zoom, nothing overflows, or the strip is at that end already).
 */
export const wheelToHorizontal = (
  e: { deltaX: number; deltaY: number; deltaMode?: number; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean },
  strip: { scrollLeft: number; scrollWidth: number; clientWidth: number }
): number => {
  // Ctrl/⌘ + wheel and a trackpad pinch (a wheel with ctrlKey) zoom the page: never taken over (as the timeline's wheel).
  if (e.ctrlKey || e.metaKey) return 0;
  if (e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return 0; // a trackpad's sideways swipe, or Shift+wheel: the browser's own
  const max = strip.scrollWidth - strip.clientWidth;
  if (max <= 1) return 0;
  // deltaMode 1 = lines, 2 = pages.
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? strip.clientWidth : 1);
  const next = Math.max(0, Math.min(max, strip.scrollLeft + delta));
  return Math.abs(next - strip.scrollLeft) < 0.5 ? 0 : next - strip.scrollLeft;
};
