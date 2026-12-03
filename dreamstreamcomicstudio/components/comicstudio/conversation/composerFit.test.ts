import { describe, expect, it } from 'vitest';
import { ACTION_BTN_PX, QUEUE_LABELLED_PX, ROOMY_PX, SHORT_PHONE_PX, STACK_PX, TOOLBAR_GAP_PX, actionGroupReserve, chipsFitInline, composerFit, contentWidthOf, wheelToHorizontal } from './composerFit';

// Widths measured on the QA harness at the base of fx-composer (the composer's own width, not the viewport's):
// 320 → 296, 360 → 336, 390 → 366, 768 split → 287 (mouse) / 280 (touch), 1024 → 352, 1180 touch → 386, 1280 → 387,
// 1440 → 451. Every one of them used to squeeze the chips into a 4–238 px strip and, at 296 px queued, cut Queue.

describe('composerFit: the composer lays out by its own width', () => {
  it('before the first measure, a phone stands in for narrow and anything else for roomy', () => {
    expect(composerFit({ width: 0, phone: true })).toEqual({ roomy: false, narrow: true, researchInMenu: true, stackChips: true, optionsInMenu: false });
    expect(composerFit({ width: 0, phone: false })).toEqual({ roomy: true, narrow: false, researchInMenu: false, stackChips: false, optionsInMenu: false });
  });

  it.each([296, 336, 366, 280, 287, 352, 386, 387])('a %i px composer is narrow: Research in +, the chips on their own row', (width) => {
    const fit = composerFit({ width, phone: width < 400 });
    expect(fit.narrow).toBe(true);
    expect(fit.researchInMenu).toBe(true);
    expect(fit.stackChips).toBe(true);
  });

  it('the cuts: roomy from 400 px, narrow below 420 px', () => {
    expect(ROOMY_PX).toBe(400);
    expect(STACK_PX).toBe(420);
    expect(composerFit({ width: 399, phone: false })).toMatchObject({ roomy: false, narrow: true });
    expect(composerFit({ width: 400, phone: false })).toMatchObject({ roomy: true, narrow: true });
    expect(composerFit({ width: 419, phone: false })).toMatchObject({ roomy: true, narrow: true, researchInMenu: true, stackChips: true });
    expect(composerFit({ width: 420, phone: false })).toMatchObject({ roomy: true, narrow: false, researchInMenu: false });
  });

  it('from 420 px the chips share the toolbar row only when their natural width fits beside the tools', () => {
    // 1440 at base: a 451 px composer (427 px row), 220 px of tools and Send, 417 px of chips — they never fit.
    expect(composerFit({ width: 451, phone: false, row: 427, tools: 220, chips: 417 }).stackChips).toBe(true);
    // A wide composer: everything on one row.
    expect(composerFit({ width: 820, phone: false, row: 796, tools: 220, chips: 417 }).stackChips).toBe(false);
    // Exactly enough room (two gaps: tools · chips · actions).
    expect(chipsFitInline(220 + 417 + 2 * TOOLBAR_GAP_PX, 220, 417)).toBe(true);
    expect(chipsFitInline(220 + 417 + 2 * TOOLBAR_GAP_PX - 1, 220, 417)).toBe(false);
    // Not measured yet: taken to fit (the row reads as before until the sizes arrive).
    expect(chipsFitInline(0, 220, 417)).toBe(true);
    expect(composerFit({ width: 820, phone: false }).stackChips).toBe(false);
  });

  it('short windows keep one row (height is what is scarce); Research still folds in when narrow', () => {
    expect(composerFit({ width: 380, phone: true, inlineRow: true })).toEqual({ roomy: false, narrow: true, researchInMenu: true, stackChips: false, optionsInMenu: false });
    expect(composerFit({ width: 600, phone: true, inlineRow: true, row: 360, tools: 220, chips: 300 }).stackChips).toBe(false);
  });

  it('a short phone (under 740 px tall) folds Format and Style into + instead of giving them a row', () => {
    expect(SHORT_PHONE_PX).toBe(740);
    // 320 x 568: the 296 px composer would stack; it keeps one toolbar row instead.
    expect(composerFit({ width: 296, phone: true, shortPhone: true })).toEqual({ roomy: false, narrow: true, researchInMenu: true, stackChips: false, optionsInMenu: true });
    // Before the first measure too (no flash of a second row).
    expect(composerFit({ width: 0, phone: true, shortPhone: true })).toMatchObject({ stackChips: false, optionsInMenu: true });
    // Wider, chips that fit beside the tools stay there; chips that do not go into + rather than a row.
    expect(composerFit({ width: 460, phone: true, shortPhone: true, row: 436, tools: 140, chips: 120 })).toMatchObject({ stackChips: false, optionsInMenu: false });
    expect(composerFit({ width: 460, phone: true, shortPhone: true, row: 436, tools: 220, chips: 300 })).toMatchObject({ stackChips: false, optionsInMenu: true });
    // Landscape keeps its one row with the chips in it; a taller phone keeps the chips' own row.
    expect(composerFit({ width: 380, phone: true, inlineRow: true, shortPhone: true })).toMatchObject({ stackChips: false, optionsInMenu: false });
    expect(composerFit({ width: 336, phone: true })).toMatchObject({ stackChips: true, optionsInMenu: false });
  });
});

describe('actionGroupReserve: the chips keep their row through a turn', () => {
  it('Send and Stop take the same room; with the queue on, Stop and Queue side by side', () => {
    expect(actionGroupReserve({ queueMode: false, coarse: false, roomy: true })).toBe(ACTION_BTN_PX.fine);
    expect(actionGroupReserve({ queueMode: false, coarse: true, roomy: true })).toBe(ACTION_BTN_PX.coarse);
    expect(actionGroupReserve({ queueMode: true, coarse: false, roomy: true })).toBe(36 + TOOLBAR_GAP_PX + QUEUE_LABELLED_PX);
    // Not roomy: Queue is icon-only, as wide as Stop.
    expect(actionGroupReserve({ queueMode: true, coarse: true, roomy: false })).toBe(44 + TOOLBAR_GAP_PX + 44);
  });

  it('the inline decision against the reserve does not flip when a turn starts (the chat-only desktop pane)', () => {
    // A 768 px composer (744 px row): 166 px of tools, 440 px of chips. Idle the group is Send (36), busy Stop + Queue (~132).
    const reserve = actionGroupReserve({ queueMode: true, coarse: false, roomy: true });
    const idle = composerFit({ width: 768, phone: false, row: 744, tools: 166 + Math.max(36, reserve), chips: 440 });
    const busy = composerFit({ width: 768, phone: false, row: 744, tools: 166 + Math.max(132, reserve), chips: 440 });
    expect(idle.stackChips).toBe(busy.stackChips);
  });
});

describe('contentWidthOf: the chips’ natural width', () => {
  const strip = (rects: Array<[number, number]>, padding = '2px') => {
    const el = document.createElement('div');
    el.style.paddingLeft = padding;
    el.style.paddingRight = padding;
    for (const [left, width] of rects) {
      const c = document.createElement('button');
      c.getBoundingClientRect = () => ({ left, right: left + width, width, top: 0, bottom: 32, height: 32, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
      el.appendChild(c);
    }
    return el;
  };

  it('spans the first to the last visible chip plus the padding, whatever the scroll position', () => {
    expect(contentWidthOf(strip([[10, 114], [130, 67], [203, 89]]))).toBe(282 + 4);
    // Scrolled 60 px: every rect moves together.
    expect(contentWidthOf(strip([[-50, 114], [70, 67], [143, 89]]))).toBe(282 + 4);
  });

  it('skips a hidden chip (the quality chip stepping aside) and reads 0 for nothing', () => {
    expect(contentWidthOf(strip([[0, 0], [10, 67], [83, 89]]))).toBe(162 + 4);
    expect(contentWidthOf(strip([]))).toBe(0);
    expect(contentWidthOf(null)).toBe(0);
  });
});

describe('wheelToHorizontal: a mouse wheel reaches every chip', () => {
  const s = { scrollLeft: 0, scrollWidth: 417, clientWidth: 238 };

  it('a vertical wheel scrolls an overflowing strip sideways, clamped to its ends', () => {
    expect(wheelToHorizontal({ deltaX: 0, deltaY: 100 }, s)).toBe(100);
    expect(wheelToHorizontal({ deltaX: 0, deltaY: 500 }, s)).toBe(179);
    expect(wheelToHorizontal({ deltaX: 0, deltaY: -100 }, { ...s, scrollLeft: 50 })).toBe(-50);
    // Line mode (Firefox): 3 lines ≈ 48 px.
    expect(wheelToHorizontal({ deltaX: 0, deltaY: 3, deltaMode: 1 }, s)).toBe(48);
  });

  it('leaves the wheel to the page at an end, when nothing overflows, for a sideways swipe and for Shift+wheel', () => {
    expect(wheelToHorizontal({ deltaX: 0, deltaY: 100 }, { ...s, scrollLeft: 179 })).toBe(0);
    expect(wheelToHorizontal({ deltaX: 0, deltaY: -100 }, s)).toBe(0);
    expect(wheelToHorizontal({ deltaX: 0, deltaY: 100 }, { scrollLeft: 0, scrollWidth: 200, clientWidth: 200 })).toBe(0);
    expect(wheelToHorizontal({ deltaX: 80, deltaY: 10 }, s)).toBe(0);
    expect(wheelToHorizontal({ deltaX: 0, deltaY: 100, shiftKey: true }, s)).toBe(0);
  });

  it('never takes Ctrl/⌘ + wheel or a trackpad pinch (a ctrlKey wheel): those zoom the page', () => {
    expect(wheelToHorizontal({ deltaX: 0, deltaY: 100, ctrlKey: true }, s)).toBe(0);
    expect(wheelToHorizontal({ deltaX: 0, deltaY: -3.2, ctrlKey: true }, { ...s, scrollLeft: 50 })).toBe(0);
    expect(wheelToHorizontal({ deltaX: 0, deltaY: 100, metaKey: true }, s)).toBe(0);
  });
});
