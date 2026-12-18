// Point and say: the pins on a drawn page (VIS-3; docs/features/direct.md § Point and say). Pure.
//
// A pin is a numbered spot the person pointed at on the page's drawing, with one line of what should change there
// (typed or spoken) and, where COMIC_DRAW_GUIDES is on, their doodle of it (a GuideRef on the same page). Pins wait on
// the page (Page.pins, at most PIN_LIMITS.perPage) until a redraw draws them; they are the person's own working notes:
// never hashed, never published, exported or shown in a reader (the publication snapshot copies page fields one by one).
//
// Every change to the pins is ONE `page` op carrying the whole list, so a pin's Undo is the studio's ordinary undo of
// that op, made against the pins as they are by then (rebasePinOps: a fix that landed since keeps its pins gone). Guides
// come and go only through the refs route (an upload adds one and points its pin at it) and the landing of the redraw
// that drew them (pinsLandedOps), never a client ref op.
//
// A pin points at the drawing it was placed on (`on`). An edit of that drawing keeps it there; a fresh drawing, another
// take or an earlier version leaves it on an earlier drawing (pinOnDrawing): it waits out of the tray, and is never sent,
// until it is moved or kept where it is.
//
// Coordinates are fractions of the page's drawing (0..1, origin top-left); a pin's radius is a fraction of the page's
// longer side, so a circle stays round on any page shape.

import { newId, normalizePagePins, PIN_LIMITS, pinText, type Box, type ComicDoc, type GuideRef, type Page, type PagePin, type VersionOrigin } from '../doc.js';
import { canServeToOwner } from '../safety.js';
import type { DocOp } from '../ops.js';
import { panelAtPoint, panelBoxesFor } from '../pageGeometry.js';

export { PIN_LIMITS, pinText };

/** The page's pins as stored (none: []). */
export const pinsOf = (page: Pick<Page, 'pins'> | null | undefined): PagePin[] => page?.pins ?? [];

/** The pin's radius (a fraction of the page's longer side). */
export const pinRadius = (pin: Pick<PagePin, 'r'>): number => pin.r ?? PIN_LIMITS.defaultR;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;

/**
 * The pin's circle as a box on the page. `aspect` is the drawing's width / height: the radius is a fraction of the
 * longer side, so on a portrait page the box is wider (as a fraction of the width) than it is tall.
 */
export const pinBox = (pin: Pick<PagePin, 'x' | 'y' | 'r'>, aspect = 1): Box => {
  const r = pinRadius(pin);
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const rx = a >= 1 ? r : r / a;
  const ry = a >= 1 ? r * a : r;
  const x0 = clamp01(pin.x - rx);
  const y0 = clamp01(pin.y - ry);
  const x1 = clamp01(pin.x + rx);
  const y1 = clamp01(pin.y + ry);
  return { x: round4(x0), y: round4(y0), w: round4(x1 - x0), h: round4(y1 - y0) };
};

/** The drawing's width / height (2:3 when it is not known). */
export const pageArtAspect = (page: Pick<Page, 'render'>): number => {
  const a = page.render.asset;
  return a?.w && a.h ? a.w / a.h : 2 / 3;
};

/** The panel under a point of the page (its id), or undefined in a gutter or margin. */
export const panelIdAt = (doc: Pick<ComicDoc, 'format'>, page: Page, x: number, y: number): string | undefined => {
  const n = panelAtPoint({ x, y }, panelBoxesFor(doc, page));
  return n ? page.panels.find((p) => p.n === n)?.id : undefined;
};

/** 1-based number of a pin on its page (the order it was dropped in), or 0. */
export const pinNumber = (page: Pick<Page, 'pins'>, pinId: string): number => pinsOf(page).findIndex((p) => p.id === pinId) + 1;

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

/** What a pin on an earlier drawing says (the composer, the editor's count, its label). */
export const PIN_EARLIER = 'Placed on an earlier drawing of this page';

/** "Pin 1, panel 2: make the hat red" (what a screen reader hears for a pin; nothing said yet reads so). */
export const pinLabel = (page: Pick<Page, 'pins' | 'panels'> & Partial<Pick<Page, 'render'>>, pin: PagePin): string => {
  const n = pinNumber(page, pin.id) || 1;
  const panel = pin.panelId ? page.panels.find((p) => p.id === pin.panelId) : undefined;
  const where = panel ? `, panel ${panel.n}` : '';
  return `Pin ${n}${where}: ${pin.text || 'nothing said yet'}${pinOnDrawing(page, pin) ? '' : ` (${PIN_EARLIER.toLowerCase()})`}`;
};

/** A pin refused, in words, or its ops. */
export type PinEdit = { ok: true; ops: DocOp[]; label: string; reason?: undefined } | { ok: false; reason: string };

export const PIN_FULL = `A page holds ${PIN_LIMITS.perPage} pins: send or remove one first.`;

/**
 * Guide pictures are off for this account (COMIC_DRAW_GUIDES: admins first, and the kill switch): the person's
 * drawings (a pin's doodle, a pose drawing) wait while their words go. One phrase wherever it is said.
 */
export const DRAWINGS_OFF = 'drawings aren’t on for your account yet';

const pinsOp = (page: Pick<Page, 'id'>, pins: PagePin[]): DocOp => ({ op: 'page', id: page.id, patch: { pins: pins.length ? pins : (null as unknown as undefined) } });

/** A new pin (not yet on the page): its id, centre, the panel under it, the drawing it is on, and the time. */
export const newPin = (doc: Pick<ComicDoc, 'format'>, page: Page, x: number, y: number, opts: { r?: number; now?: number; id?: string } = {}): PagePin => {
  const cx = round4(clamp01(x));
  const cy = round4(clamp01(y));
  const panelId = panelIdAt(doc, page, cx, cy);
  const r = typeof opts.r === 'number' && Number.isFinite(opts.r) ? round4(Math.min(PIN_LIMITS.maxR, Math.max(PIN_LIMITS.minR, opts.r))) : undefined;
  const on = page.render.asset?.path;
  return { id: opts.id ?? newId('pin'), x: cx, y: cy, ...(r !== undefined && r !== PIN_LIMITS.defaultR ? { r } : {}), text: '', ...(panelId ? { panelId } : {}), ...(on ? { on } : {}), at: opts.now ?? Date.now() };
};

/** Add a pin to the page (refused past PIN_LIMITS.perPage). */
export function addPinOps(page: Page, pin: PagePin): PinEdit {
  const pins = pinsOf(page);
  if (pins.length >= PIN_LIMITS.perPage) return { ok: false, reason: PIN_FULL };
  const next = normalizePagePins([...pins, { ...pin, text: pinText(pin.text) }], page.panels.map((p) => p.id)) ?? [];
  if (!next.some((p) => p.id === pin.id)) return { ok: false, reason: 'That pin could not be placed.' };
  return { ok: true, ops: [pinsOp(page, next)], label: `Pin ${next.length} on page ${page.n}` };
}

/**
 * Change a pin (its words, place, size, panel or doodle). Moving or resizing it places it on the drawing on the page now.
 * Refused when the pin is gone or nothing changes.
 */
export function updatePinOps(page: Page, pinId: string, patch: Partial<Omit<PagePin, 'id' | 'at'>>, label?: string): PinEdit {
  const pins = pinsOf(page);
  const at = pins.findIndex((p) => p.id === pinId);
  if (at < 0) return { ok: false, reason: 'That pin is no longer on the page.' };
  const placed = patch.x !== undefined || patch.y !== undefined || patch.r !== undefined;
  const drawing = page.render.asset?.path;
  const merged: PagePin = { ...pins[at], ...patch, ...(patch.text !== undefined ? { text: pinText(patch.text) } : {}), ...(placed && drawing ? { on: drawing } : {}) };
  for (const k of Object.keys(merged) as (keyof PagePin)[]) if (merged[k] === undefined) delete merged[k];
  const next = normalizePagePins(pins.map((p, i) => (i === at ? merged : p)), page.panels.map((p) => p.id)) ?? [];
  if (JSON.stringify(next) === JSON.stringify(pins)) return { ok: false, reason: 'Nothing changed.' };
  return { ok: true, ops: [pinsOp(page, next)], label: label ?? `Pin ${at + 1} on page ${page.n}` };
}

/** Keep a pin from an earlier drawing where it is: it now points at the drawing on the page (free, one Undo). */
export const keepPinHereOps = (page: Page, pinId: string): PinEdit => {
  const drawing = page.render.asset?.path;
  if (!drawing) return { ok: false, reason: 'This page has no drawing yet.' };
  return updatePinOps(page, pinId, { on: drawing }, `Keep pin ${pinNumber(page, pinId) || 1} here`);
};

/** Remove pins (their doodles stay until the page's next doodle or redraw tidies them). */
export function removePinOps(page: Page, pinIds: readonly string[]): PinEdit {
  const pins = pinsOf(page);
  const next = pins.filter((p) => !pinIds.includes(p.id));
  if (next.length === pins.length) return { ok: false, reason: 'Those pins are no longer on the page.' };
  const n = pins.length - next.length;
  return { ok: true, ops: [pinsOp(page, next)], label: n === 1 ? `Remove pin on page ${page.n}` : `Remove ${n} pins on page ${page.n}` };
}

/** The guide (doodle) a pin points at, while it is on the page. */
export const guideOf = (page: Pick<Page, 'guides'>, pin: Pick<PagePin, 'guide'>): GuideRef | undefined =>
  pin.guide ? page.guides?.find((g) => g.path === pin.guide) : undefined;

/** VIS-4: the pose guides a panel's direction points at (a person's pose drawing on this page). */
export const poseGuidePaths = (page: Pick<Page, 'panels'>): Set<string> =>
  new Set(page.panels.flatMap((p) => Object.values(p.direction?.cast ?? {}).flatMap((one) => (one.poseGuide?.guide ? [one.poseGuide.guide] : []))));

/** Guides nothing points at any more: a doodle no pin points at, a pose drawing no person's pose points at (the refs
 *  route tidies them before the next upload). */
export const orphanGuides = (page: Pick<Page, 'pins' | 'guides' | 'panels'>): GuideRef[] => {
  const used = new Set(pinsOf(page).flatMap((p) => (p.guide ? [p.guide] : [])));
  const posed = poseGuidePaths(page);
  return (page.guides ?? []).filter((g) => (g.guide === 'pose' ? !posed.has(g.path) : !used.has(g.path)));
};

/**
 * The commit where a redraw that drew these pins lands: the pins go (the first op, the one a client can replay: the
 * take's own Undo brings them back with their words). Their doodles stay on the page, pointed at by nothing, so that
 * Undo finds them again; any doodle no pin pointed at before this landing goes now (server-written; a client never
 * removes a guide), and the next doodle the person adds replaces these (the refs route's orphanGuides).
 */
export function pinsLandedOps(page: Page, pinIds: readonly string[]): DocOp[] {
  const pins = pinsOf(page);
  if (!pinIds.length || !pins.some((p) => pinIds.includes(p.id))) return [];
  const next = pins.filter((p) => !pinIds.includes(p.id));
  const keep = new Set(pins.flatMap((p) => (p.guide ? [p.guide] : [])));
  // A person's pose drawing is not a pin's: it stays with their pose (VIS-4).
  const drop = (page.guides ?? []).filter((g) => g.guide !== 'pose' && !keep.has(g.path));
  return [pinsOp(page, next), ...drop.map((g): DocOp => ({ op: 'ref_remove', owner: { kind: 'page', id: page.id }, path: g.path }))];
}

/** Pins that can be sent: with words (a pin nobody said anything for never is) and on the drawing on the page now. */
export const sayingPins = (page: Pick<Page, 'pins' | 'render'>, pinIds?: readonly string[]): PagePin[] =>
  pinsOf(page).filter((p) => !!p.text && (!pinIds || pinIds.includes(p.id)) && pinOnDrawing(page, p));

/** One numbered spot to outline on the page (the server's outlineSpots draws these). */
export interface Spot {
  n: number;
  x: number;
  y: number;
  r: number;
}

/** The spots for these pins, numbered by their place on the page (Pin 2 stays spot 2 when pin 1 is not sent). */
export const spotsOf = (page: Pick<Page, 'pins'>, pinIds: readonly string[]): Spot[] =>
  pinsOf(page).flatMap((p, i) => (pinIds.includes(p.id) && p.text ? [{ n: i + 1, x: p.x, y: p.y, r: pinRadius(p) }] : []));

/** One line of the instruction per pin: "Spot 1 (panel 2): make the hat red." */
export const spotLines = (page: Pick<Page, 'pins' | 'panels'>, pinIds: readonly string[]): string[] =>
  pinsOf(page).flatMap((p, i) => {
    if (!pinIds.includes(p.id) || !p.text) return [];
    const panel = p.panelId ? page.panels.find((x) => x.id === p.panelId) : undefined;
    const text = p.text.replace(/[.!?]+$/, '');
    return [`Spot ${i + 1}${panel ? ` (panel ${panel.n})` : ''}: ${text}.`];
  });

/** The instruction a fix of these pins sends: one line per spot, then the keep line. Pure; bounded. */
export const spotInstruction = (page: Pick<Page, 'pins' | 'panels'>, pinIds: readonly string[]): string => {
  const lines = spotLines(page, pinIds);
  const body = lines.length === 1 ? `Change only the numbered spot: ${lines[0]}` : `Change only the numbered spots: ${lines.join(' ')}`;
  return `${body} Keep everything else exactly as drawn.`.slice(0, 1200);
};

/**
 * The area a fix of these pins changes: their circles together with a small margin, kept inside `within` (a panel's
 * verified box) when given. Null when there is no pin with words, or nothing is left inside `within`.
 */
export const pinsRegion = (page: Pick<Page, 'pins' | 'render'>, pinIds: readonly string[], within?: Box): Box | null => {
  const pins = sayingPins(page, pinIds);
  if (!pins.length) return null;
  const aspect = pageArtAspect(page as Page);
  const boxes = pins.map((p) => pinBox(p, aspect));
  const pad = 0.02;
  let x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad);
  let y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad);
  let x1 = Math.min(1, Math.max(...boxes.map((b) => b.x + b.w)) + pad);
  let y1 = Math.min(1, Math.max(...boxes.map((b) => b.y + b.h)) + pad);
  if (within) {
    x0 = Math.max(x0, within.x);
    y0 = Math.max(y0, within.y);
    x1 = Math.min(x1, within.x + within.w);
    y1 = Math.min(y1, within.y + within.h);
  }
  if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return null;
  return { x: round4(x0), y: round4(y0), w: round4(x1 - x0), h: round4(y1 - y0) };
};

/** Pin ids kept from untrusted input: ids of this page's pins that can be sent (sayingPins), each once. */
export const pinIdsOn = (page: Pick<Page, 'pins' | 'render'>, raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const have = new Set(sayingPins(page).map((p) => p.id));
  return [...new Set(raw.filter((v): v is string => typeof v === 'string' && have.has(v)))];
};

/**
 * The doodles a fix of these pins may send, each with its spot's number: a pin with words whose doodle is still one of
 * the page's guides and passed the content screen. In the pins' order (the fix keeps at most GUIDES_PER_JOB of them).
 */
export const guidesForPins = (page: Pick<Page, 'pins' | 'guides'>, pinIds: readonly string[]): { path: string; spot: number }[] =>
  pinsOf(page).flatMap((p, i) => {
    if (!pinIds.includes(p.id) || !p.text || !p.guide) return [];
    const g = page.guides?.find((x) => x.path === p.guide);
    return g && canServeToOwner(g) ? [{ path: g.path, spot: i + 1 }] : [];
  });

const isPinsOp = (op: DocOp): op is Extract<DocOp, { op: 'page' }> & { patch: { pins?: PagePin[] | null } } =>
  op.op === 'page' && !!op.patch && typeof op.patch === 'object' && 'pins' in op.patch;
const listOf = (v: unknown): PagePin[] => (Array.isArray(v) ? (v as PagePin[]) : []);
/** The same pin, whatever order its keys were written in (a pin's values are all plain). */
const same = (a: PagePin, b: PagePin): boolean => {
  const keys = (p: PagePin) => (Object.keys(p) as (keyof PagePin)[]).filter((k) => p[k] !== undefined);
  const ka = keys(a);
  return ka.length === keys(b).length && ka.every((k) => a[k] === b[k]);
};

/**
 * An Undo or Redo of a pin edit, made against the pins as they are now. A pin edit is one `page` op holding the whole
 * list, so the list it recorded would also bring back pins a landed fix has drawn since (and drop pins added since).
 * Only the pins that edit touched change: one it added goes, one it removed comes back in its place, one it changed
 * takes its other value back unless it has left the page since. `apply`: the ops the step applies (an Undo's inverse);
 * `other`: the step's other side (its forward ops). Ops that carry no pins pass through unchanged.
 */
export function rebasePinOps(doc: Pick<ComicDoc, 'pages'>, apply: readonly DocOp[], other: readonly DocOp[]): DocOp[] {
  if (!apply.some(isPinsOp)) return apply as DocOp[];
  return apply.map((op) => {
    if (!isPinsOp(op)) return op;
    const page = doc.pages.find((p) => p.id === op.id);
    const side = [...other].reverse().find((o) => isPinsOp(o) && o.id === op.id) as (DocOp & { patch: { pins?: unknown } }) | undefined;
    if (!page || !side) return op;
    const from = new Map(listOf(side.patch.pins).map((p) => [p.id, p]));
    const to = listOf(op.patch.pins);
    const toById = new Map(to.map((p) => [p.id, p]));
    // Added by the step: it goes. Changed by it: its other value, while it is still on the page.
    const next = pinsOf(page)
      .filter((p) => !(from.has(p.id) && !toById.has(p.id)))
      .map((p) => {
        const want = toById.get(p.id);
        const was = from.get(p.id);
        return want && was && !same(want, was) ? want : p;
      });
    // Removed by the step: back in its place.
    to.forEach((p, i) => {
      if (!from.has(p.id) && !next.some((q) => q.id === p.id)) next.splice(Math.min(i, next.length), 0, p);
    });
    return { ...op, patch: { ...op.patch, pins: next.length ? next.slice(0, PIN_LIMITS.perPage) : (null as unknown as undefined) } };
  });
}
