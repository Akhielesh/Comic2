// Which pins of a page wait to be drawn (pins.ts holds everything else about them). On its own because the chat's steps
// and My comics read it (chipPolicy.ts), and neither draws a page: no page geometry comes with it. Pure.

import type { Page, PagePin, VersionOrigin } from '../doc.js';

/** The page's pins as stored (none: []). */
export const pinsOf = (page: Pick<Page, 'pins'> | null | undefined): PagePin[] => page?.pins ?? [];

/**
 * The pin points at the drawing on the page now: the one it was placed on, or an edit of it (a panel fix or a page edit
 * changes only part of it; its version names the drawing it was made from). A fresh drawing, another take or an earlier
 * version leaves it on an earlier drawing. A pin with no record of its drawing is taken as current.
 */
export const pinOnDrawing = (page: Partial<Pick<Page, 'render'>>, pin: Pick<PagePin, 'on'>): boolean => {
  const r = page.render;
  if (!pin.on || !r) return true;
  let cur: { path?: string; origin?: VersionOrigin; parentPath?: string } | undefined = { path: r.asset?.path, origin: r.origin, parentPath: r.parentPath };
  for (let i = 0; cur && i < 32; i += 1) {
    if (cur.path === pin.on) return true;
    if (cur.origin !== 'edit' || !cur.parentPath || cur.parentPath === cur.path) return false;
    const parent: string = cur.parentPath;
    const v = r.history.find((h) => h.path === parent);
    cur = v ? { path: v.path, origin: v.origin, parentPath: v.parentPath } : { path: parent };
  }
  return false;
};

/** Pins that can be sent: with words (a pin nobody said anything for never is) and on the drawing on the page now. */
export const sayingPins = (page: Pick<Page, 'pins' | 'render'>, pinIds?: readonly string[]): PagePin[] =>
  pinsOf(page).filter((p) => !!p.text && (!pinIds || pinIds.includes(p.id)) && pinOnDrawing(page, p));
