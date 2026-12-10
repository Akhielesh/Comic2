// Layout mode's light half (LAY-3; docs/features/pro-edit.md § Layout mode): what the page editor reads before the
// Layout mode chunk loads (whether to show the rail or dock, the mode's hint) and the chunk shares (handle sizes, key
// steps, words). Pure: no shared geometry here, so the editor's own chunk stays as it was. It lives outside the lazy
// components/comicstudio/layout/ folder (tests/config/layoutLazyGuard.test.ts), like board/cellsModel.ts.

/** A handle's target (px): 44 everywhere, 56 and round for kids. */
export const handlePx = (kids: boolean): number => (kids ? 56 : 44);
/** Arrow keys move 1 % of the page; with Shift 5 %. */
export const keyStep = (shift: boolean): number => (shift ? 0.05 : 0.01);
/** The landscape phone's rail (px); the page keeps at least 60 % of the width beside it. */
export const RAIL_PX = 300;
export const PAGE_MIN_SHARE = 0.6;
/** The phone dock's most: 40 % of the stage above the foot, so the page keeps ≥ 60 % (the dock's tools scroll inside). */
export const DOCK_MAX_SHARE = 1 - PAGE_MIN_SHARE;
/** The dock host's max-height (CSS) over a stage whose foot (toolbar, sheet or handle) is `foot`: px or a CSS length. */
export const dockMaxHeight = (foot: number | string): string =>
  `calc((100% - ${typeof foot === 'number' ? `${Math.max(0, foot)}px` : foot}) * ${DOCK_MAX_SHARE.toFixed(2)})`;

export type LayoutPresentation = 'dock' | 'rail' | 'popover';
/** Phones: the bar docks above the safe area (a right rail in landscape); tablets and desktops: a popover beside the panel
 * (else above or below it; docked at the stage's foot when neither has room: layoutModeModel popoverSpot). */
export const presentationFor = (o: { phone: boolean; landscape: boolean; width?: number }): LayoutPresentation => {
  if (!o.phone) return 'popover';
  if (!o.landscape) return 'dock';
  // A rail only where the page keeps ≥ 60 % of the width beside it; otherwise the docked bar.
  return o.width === undefined || o.width - RAIL_PX >= o.width * PAGE_MIN_SHARE ? 'rail' : 'dock';
};

// ── Words ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Layout mode's words, plain or for kids (never "child", an age or a name). */
export const layoutWords = (kids: boolean) => ({
  mode: 'Layout',
  bar: kids ? 'Picture tools' : 'Panel tools',
  hint: kids ? 'Drag a white line or a corner to change the pictures.' : 'Drag a line between pictures or a corner. Draw on empty paper for a new panel.',
  pick: kids ? 'Tap a picture first.' : 'Pick a panel first.',
  edges: kids ? 'Edges' : 'Edge',
  // One word for the toggle: its aria-pressed says whether it is on.
  shadow: 'Shadow',
  // Adult tools only (kids' More holds Edges and Shadow: layoutModeModel moreItemsFor).
  breathe: 'Breathing room',
  mirror: 'Mirror',
  more: 'More',
  done: 'Done',
  reach: kids ? 'Past this, the picture needs drawing again' : 'Beyond this needs a redraw',
  soft: 'May look soft',
  renumber: kids ? 'Fix the order' : 'Renumber the panels',
  numbers: 'Position and size'
});
