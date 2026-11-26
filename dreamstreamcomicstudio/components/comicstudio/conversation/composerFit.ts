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

/** From this composer width: the long placeholder, "{Tier} · {Model}" and the voice toggle beside the mic. */
export const ROOMY_PX = 400;
/** Below this composer width the chips take their own row and Research moves into the + menu. */
export const STACK_PX = 420;
/** The toolbar's gap (gap-1.5). */
export const TOOLBAR_GAP_PX = 6;

export interface ComposerFitInput {
  /** The composer's measured width; 0 before the first measure. */
  width: number;
  /** The phone layout: the stand-in until the composer is measured. */
  phone: boolean;
  /** Short windows: the box and its controls share one row. */
  inlineRow?: boolean;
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
}

/** Whether the chips fit on the toolbar row beside the tools and the actions (unknown sizes: they are taken to fit). */
export const chipsFitInline = (row: number, tools: number, chips: number): boolean => !(row > 0 && tools > 0 && chips > 0) || tools + 2 * TOOLBAR_GAP_PX + chips <= row;

export const composerFit = ({ width, phone, inlineRow = false, row = 0, tools = 0, chips = 0 }: ComposerFitInput): ComposerFit => {
  const measured = width > 0;
  const roomy = measured ? width >= ROOMY_PX : !phone;
  const narrow = measured ? width < STACK_PX : phone;
  const stackChips = !inlineRow && (narrow || !chipsFitInline(row, tools, chips));
  return { roomy, narrow, researchInMenu: narrow, stackChips };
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
 * (the gesture is already sideways, nothing overflows, or the strip is at that end already).
 */
export const wheelToHorizontal = (
  e: { deltaX: number; deltaY: number; deltaMode?: number; shiftKey?: boolean },
  strip: { scrollLeft: number; scrollWidth: number; clientWidth: number }
): number => {
  if (e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return 0; // a trackpad's sideways swipe, or Shift+wheel: the browser's own
  const max = strip.scrollWidth - strip.clientWidth;
  if (max <= 1) return 0;
  // deltaMode 1 = lines, 2 = pages.
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? strip.clientWidth : 1);
  const next = Math.max(0, Math.min(max, strip.scrollLeft + delta));
  return Math.abs(next - strip.scrollLeft) < 0.5 ? 0 : next - strip.scrollLeft;
};
