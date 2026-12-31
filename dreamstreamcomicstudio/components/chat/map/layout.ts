// How a crowded map stays readable: places closer together than a pin is wide are shown as one, and names are written
// only where there is room for them. Pure: places and a zoom in, what to draw out.
import { distanceKm, toPixels, type LatLng, type XY } from './geo';

export interface GroupInput extends LatLng {
  key: string;
  /** A town on the route. Seen from far away it stands for everything in it. */
  anchor?: boolean;
  /** Never put in a group: the place somebody is looking at. */
  solo?: boolean;
}

export interface PinGroup<P extends GroupInput> {
  key: string;
  at: LatLng;
  pins: P[];
  /** The town that stands for the pins of this group. */
  anchor?: P;
}

/** Closer than this on the screen and two pins cover each other. */
export const GROUP_PX = 30;
export const ANCHOR_PX = 46;
/** From here on a town is a place on the map, not a pin. */
export const TOWN_ZOOM = 11;
const NEAR_TOWN_KM = 30;
/** The closest zoom the map tiles are drawn for in detail. */
export const SPLIT_ZOOM = 18;

const apart = (a: XY, b: XY): number => Math.hypot(a.x - b.x, a.y - b.y);

/** What to draw at one zoom. The same places at the same zoom always give the same groups, wherever the map stands. */
export const groupPins = <P extends GroupInput>(pins: readonly P[], zoom: number, radius = GROUP_PX): PinGroup<P>[] => {
  const spots = pins.filter((p) => !p.anchor);
  const towns = pins.filter((p) => p.anchor && (zoom < TOWN_ZOOM || !spots.some((s) => distanceKm(s, p) < NEAR_TOWN_KM)));
  type Seed = { px: XY; reach: number; group: PinGroup<P> };
  const seeds: Seed[] = towns.map((p) => ({ px: toPixels(p, zoom), reach: ANCHOR_PX, group: { key: p.key, at: p, pins: [], anchor: p } }));
  const alone: PinGroup<P>[] = [];
  for (const p of spots) {
    if (p.solo) {
      alone.push({ key: p.key, at: p, pins: [p] });
      continue;
    }
    const px = toPixels(p, zoom);
    const home = seeds.filter((s) => apart(s.px, px) < s.reach).sort((a, b) => apart(a.px, px) - apart(b.px, px))[0];
    if (home) home.group.pins.push(p);
    else seeds.push({ px, reach: radius, group: { key: p.key, at: p, pins: [p] } });
  }
  return [
    ...seeds.map(({ group }) =>
      group.anchor || group.pins.length < 2
        ? group
        : {
            ...group,
            key: `group:${group.key}`,
            at: { lat: group.pins.reduce((s, p) => s + p.lat, 0) / group.pins.length, lng: group.pins.reduce((s, p) => s + p.lng, 0) / group.pins.length }
          }
    ),
    ...alone
  ];
};

/** True when zooming in can pull these apart. Two rooms in one building stay together at every zoom. */
export const canSplit = (pins: readonly LatLng[], radius = GROUP_PX): boolean =>
  pins.some((p, i) => pins.slice(i + 1).some((q) => apart(toPixels(p, SPLIT_ZOOM), toPixels(q, SPLIT_ZOOM)) >= radius));

const FAR_OUT_KM = 8;

/**
 * The places a first look should be about. One day trip 25 km away would shrink a whole city to a single mark, so when
 * at most a quarter of the places lie beyond a wide gap, they are left out of the first view (the map says so).
 */
export const splitCore = <P extends LatLng>(places: readonly P[]): { core: P[]; beyond: P[] } => {
  if (places.length < 5) return { core: [...places], beyond: [] };
  const mid = (n: number[]) => n.sort((a, b) => a - b)[Math.floor(n.length / 2)];
  const centre = { lat: mid(places.map((p) => p.lat)), lng: mid(places.map((p) => p.lng)) };
  const near = places.map((p) => ({ p, km: distanceKm(p, centre) })).sort((a, b) => a.km - b.km);
  const cut = near.findIndex((x, i) => i >= near.length * 0.75 && x.km > FAR_OUT_KM && x.km > near[i - 1].km * 2);
  return cut < 0 ? { core: [...places], beyond: [] } : { core: near.slice(0, cut).map((x) => x.p), beyond: near.slice(cut).map((x) => x.p) };
};

// ---------------------------------------------------------------- names ------

export type LabelSide = 'right' | 'left' | 'bottom' | 'top';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelInput {
  key: string;
  /** Where the pin's tip is in the map's box. */
  at: XY;
  /** The pin's own box, around `at`. */
  box: Rect;
  /** How wide the name is when written. Null when this pin has no name to write. */
  width: number | null;
  /** How tall it is, when it is more than a line of words. */
  height?: number;
  /** Which sides to try, best first. */
  sides?: readonly LabelSide[];
}

const LABEL_H = 18;
const GAP = 4;
export const hits = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Where a name stands on one side of its pin. */
export const labelBox = (l: LabelInput, side: LabelSide): Rect => {
  const w = l.width ?? 0;
  const h = l.height ?? LABEL_H;
  const box = { x: l.at.x + l.box.x, y: l.at.y + l.box.y, w: l.box.w, h: l.box.h };
  const mid = box.y + Math.min(box.h, box.w) / 2 - h / 2;
  if (side === 'right') return { x: box.x + box.w + GAP, y: mid, w, h };
  if (side === 'left') return { x: box.x - GAP - w, y: mid, w, h };
  if (side === 'top') return { x: l.at.x - w / 2, y: box.y - GAP / 2 - h, w, h };
  return { x: l.at.x - w / 2, y: box.y + box.h + GAP / 2, w, h };
};

const SIDES: readonly LabelSide[] = ['right', 'left', 'bottom', 'top'];

/** How many px of a line run through a box. */
const lengthIn = (line: readonly XY[], r: Rect): number => {
  let sum = 0;
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1], line[i]];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    let [from, to] = [0, 1];
    for (const [step, low, high] of [[dx, r.x - a.x, r.x + r.w - a.x], [dy, r.y - a.y, r.y + r.h - a.y]]) {
      if (!step) {
        if (low > 0 || high < 0) to = -1;
        continue;
      }
      from = Math.max(from, Math.min(low / step, high / step));
      to = Math.min(to, Math.max(low / step, high / step));
    }
    if (to > from) sum += (to - from) * Math.hypot(dx, dy);
  }
  return sum;
};

/**
 * Where each name goes, in order of importance. A name that would cover a pin, another name or the edge is left out. One
 * that a route would run through goes to a side the route leaves free, and where there is none, to the least crossed.
 */
export const placeLabels = (items: readonly LabelInput[], room: { width: number; height: number }, avoid: readonly Rect[] = [], routes: readonly (readonly XY[])[] = []): Map<string, LabelSide> => {
  const taken: Rect[] = [...avoid, ...items.map((l) => ({ x: l.at.x + l.box.x, y: l.at.y + l.box.y, w: l.box.w, h: l.box.h }))];
  const out = new Map<string, LabelSide>();
  for (const l of items) {
    if (!l.width) continue;
    let best: { side: LabelSide; r: Rect; crossed: number } | null = null;
    for (const side of l.sides ?? SIDES) {
      const r = labelBox(l, side);
      if (r.x < 2 || r.y < 2 || r.x + r.w > room.width - 2 || r.y + r.h > room.height - 2) continue;
      if (taken.some((t) => hits(t, r))) continue;
      const crossed = routes.reduce((sum, line) => sum + lengthIn(line, r), 0);
      if (!best || crossed < best.crossed) best = { side, r, crossed };
      if (!crossed) break;
    }
    if (!best) continue;
    taken.push(best.r);
    out.set(l.key, best.side);
  }
  return out;
};

/** A name with details beside it: how wide it is with all of them, with fewer, and alone. Widest first. */
export interface ShrinkingName extends Omit<LabelInput, 'width'> {
  forms: readonly number[];
}
export interface FittedName {
  side: LabelSide;
  /** Which of its forms it got. */
  form: number;
  rect: Rect;
}

/**
 * Names that would rather lose their details than each other. All of them are placed in their shortest form first, and
 * one that found no room chooses before the others in the next try. Then each takes the widest form with which no other
 * name goes missing, the most important first. `between` hears where the short names stand and says what else is written
 * before the details are: they go around it.
 */
export const fitNames = (names: readonly ShrinkingName[], room: { width: number; height: number }, avoid: readonly Rect[] = [], between?: (names: readonly Rect[]) => readonly Rect[]): Map<string, FittedName> => {
  type Try = { name: ShrinkingName; form: number }[];
  const input = ({ name, form }: Try[number]): LabelInput => ({ ...name, width: name.forms[form] });
  let full = avoid;
  const place = (list: Try) => placeLabels(list.map(input), room, full);
  let list: Try = names.map((name) => ({ name, form: name.forms.length - 1 }));
  let sides = place(list);
  for (let turn = 1, next = list, got = sides; turn < names.length && sides.size < names.length; turn += 1) {
    next = [...next.filter((x) => !got.has(x.name.key)), ...next.filter((x) => got.has(x.name.key))];
    got = place(next);
    if (got.size > sides.size) [list, sides] = [next, got];
  }
  const boxes = (): [string, FittedName][] => list.flatMap((x) => {
    const side = sides.get(x.name.key);
    return side ? [[x.name.key, { side, form: x.form, rect: labelBox(input(x), side) }]] : [];
  });
  if (between) full = [...avoid, ...between(boxes().map(([, { rect }]) => rect))];
  for (const { key, forms } of names) {
    if (!sides.has(key)) continue;
    for (let form = 0; form < forms.length - 1; form += 1) {
      const wider = list.map((x) => (x.name.key === key ? { ...x, form } : x));
      const got = place(wider);
      if ([...sides.keys()].some((k) => !got.has(k))) continue;
      [list, sides] = [wider, got];
      break;
    }
  }
  return new Map(boxes());
};
