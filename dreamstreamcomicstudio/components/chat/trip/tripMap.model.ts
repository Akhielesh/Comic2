// What the trip map draws, worked out from the board: which places have a position, their numbers in the day plan, the
// line of each day, the journeys between towns, and what cannot be shown. Pure, so the map only has to draw it.
import type { TripBoardData, TripFood, TripMode, TripPlace, TripSight, TripStay, TripWhen } from '../../../shared/trip/types';
import { wayTaken } from '../../../shared/trip/way';
import { bedWhen, stopWhen, type TripView } from '../../../shared/trip/when';
import { skippedOn } from './listModel';
import { nightsWords } from './railModel';
import { openRouteUrl, ROUTE_STOPS, type RouteMode } from '../../../services/basemap';
import { CHART_HUE_ORDER, type HueSlot } from '../studioDesign';
import { distanceKm, greatCircle, isPlace, nearLng, type LatLng } from '../map/geo';
import { splitCore } from '../map/layout';
import type { MapLine, MapPin } from '../map/pins';
import { dayPlan, type DayItemView, type DayView } from './boardDays';
import type { TripEdits } from './contract';
import { formatMinutes } from './format';

export type TripLayer = 'all' | 'days' | 'stays' | 'food' | 'sights';
export type SpotKind = 'stay' | 'food' | 'sight';

/** A place of the board that has a position. `key` is the key the lists use. */
export interface TripSpot extends LatLng {
  key: string;
  kind: SpotKind;
  name: string;
  placeKey: string;
  stay?: TripStay;
  food?: TripFood;
  sight?: TripSight;
  /** Its stops in the day plan. */
  on: DayStop[];
}

export interface DayStop {
  /** The plan's own item. */
  item: DayItemView;
  day: DayView;
  /** Its number on that day, the same in the plan, on the pin and under the map. */
  n: number;
  /** Null when the board has no position for it. */
  spot: TripSpot | null;
}

/** From one stop on the map to the next one on it. */
export interface DayHop {
  from: TripSpot;
  to: TripSpot;
  /** Measured on the road network, and only when nothing stands between these two in the plan. */
  measured?: { mode: TripMode; minutes: number; km: number; road?: LatLng[] };
  /** In a straight line. */
  km: number;
}

export interface TripJourney {
  key: string;
  from: LatLng & { name: string };
  to: LatLng & { name: string };
  mode: TripMode;
  minutes?: number;
}

export interface TripMapDay {
  day: DayView;
  hue: HueSlot;
  stops: DayStop[];
  hops: DayHop[];
  journeys: TripJourney[];
}

export interface TripMapModel {
  /** The dates it was worked out for. */
  when: TripWhen;
  spots: TripSpot[];
  byKey: Map<string, TripSpot>;
  /** Days with something to show on a map. */
  days: TripMapDay[];
  journeys: TripJourney[];
  /** On the board, but without a position. */
  lost: { key: string; name: string }[];
}

const A_PLACE = new Set(['sight', 'food', 'stay']);

/** The number of every place a day goes to, in the order of the day. The day plan and the map both read it here. */
export const stopNumbers = (day: Pick<DayView, 'items'>): Map<string, number> => {
  const out = new Map<string, number>();
  for (const i of day.items) if (A_PLACE.has(i.item.kind) || i.sight || i.food || i.stay) out.set(i.item.key, out.size + 1);
  return out;
};

const words = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Where an end of a journey is: a stop, home, or an airport the board knows. */
const endOfLeg = (key: string, name: string, brief: TripBoardData['brief'], flying: boolean): (LatLng & { name: string }) | null => {
  const towns = [...(brief.origin ? [brief.origin] : []), ...brief.stops];
  const town = towns.find((p) => p.key === key) ?? towns.find((p) => words(p.name) === words(name)) ?? towns.find((p) => p.airport && (words(name).includes(words(p.airport.name)) || new RegExp(`\\b${p.airport.iata}\\b`).test(name)));
  if (!town) return null;
  if (flying && isPlace(town.airport)) return { lat: town.airport.lat, lng: town.airport.lng, name: town.name };
  return isPlace(town) ? { lat: town.lat, lng: town.lng, name: town.name } : null;
};

export const tripMapModel = (board: TripBoardData, view: TripView, edits: Pick<TripEdits, 'picked' | 'hidden'>): TripMapModel => {
  const { brief } = board;
  const spots: TripSpot[] = [];
  const lost: { key: string; name: string }[] = [];
  const add = (kind: SpotKind, item: TripStay | TripFood | TripSight) => {
    if (edits.hidden.has(item.key)) return;
    if (isPlace(item)) spots.push({ key: item.key, kind, name: item.name, placeKey: item.placeKey, lat: item.lat, lng: item.lng, [kind]: item, on: [] });
    else lost.push({ key: item.key, name: item.name });
  };
  board.stays.forEach((s) => add('stay', s));
  board.food.forEach((f) => add('food', f));
  board.sights.forEach((s) => add('sight', s));
  const byKey = new Map(spots.map((s) => [s.key, s]));

  const journeys: TripJourney[] = [];
  for (const leg of board.legs) {
    // A town the trip is too short for keeps its pin, but nobody travels there.
    if (leg.kind === 'local' || skippedOn(leg, view.when, brief)) continue;
    const taken = wayTaken(board, leg, edits.picked, edits.hidden);
    const open = leg.options.find((o) => !edits.hidden.has(o.key));
    // Nothing they can buy yet is left for it: they still make the journey, and nobody knows how long it takes.
    const way = taken ?? (open && { mode: open.mode, minutes: undefined });
    if (!way) continue;
    const from = endOfLeg(leg.from, leg.fromName, brief, way.mode === 'flight');
    const to = endOfLeg(leg.to, leg.toName, brief, way.mode === 'flight');
    if (from && to && distanceKm(from, to) > 1) journeys.push({ key: leg.key, from, to, mode: way.mode, ...(way.minutes ? { minutes: way.minutes } : {}) });
  }

  const days: TripMapDay[] = [];
  for (const row of dayPlan(board, view, edits).rows) {
    if (row.kind !== 'day') continue;
    const { day } = row;
    const numbers = stopNumbers(day);
    const stops: DayStop[] = day.items.flatMap((item) => {
      const n = numbers.get(item.item.key);
      return n ? [{ item, day, n, spot: (item.item.ref && byKey.get(item.item.ref)) || null }] : [];
    });
    const shown = stops.filter((s): s is DayStop & { spot: TripSpot } => !!s.spot);
    shown.forEach((s) => s.spot.on.push(s));
    const hops = shown.slice(1).map((s, i): DayHop => {
      const before = shown[i];
      const hop = s.item.item.hop;
      // The plan measures from the item just before. When that one was put away or has no position, the time is not for this line.
      const at = day.day.items.findIndex((x) => x.key === s.item.item.key);
      const next = !!hop && day.day.items[at - 1]?.key === before.item.item.key;
      const path = hop?.path?.map(([lat, lng]) => ({ lat, lng })).filter(isPlace);
      return {
        from: before.spot, to: s.spot, km: distanceKm(before.spot, s.spot),
        ...(next ? { measured: { mode: hop.mode, minutes: hop.minutes, km: hop.km, ...(path && path.length > 1 ? { road: path } : {}) } } : {})
      };
    });
    const own = journeys.filter((j) => day.items.some((i) => i.leg?.key === j.key));
    if (shown.length || own.length) days.push({ day, hue: CHART_HUE_ORDER[days.length % CHART_HUE_ORDER.length], stops, hops, journeys: own });
  }
  return { when: view.when, spots, byKey, days, journeys, lost };
};

// --------------------------------------------------------- what is drawn ------

const KIND_OF_SPOT = { stay: 'hotel', food: 'food', sight: 'sight' } as const;
const SAY = { stay: 'place to stay', food: 'place to eat', sight: 'sight' } as const;
export const LAYER_KIND: Partial<Record<TripLayer, SpotKind>> = { stays: 'stay', food: 'food', sights: 'sight' };

const kindPin = (s: TripSpot, picked: boolean): MapPin => ({
  key: s.key, name: s.name, lat: s.lat, lng: s.lng, kind: KIND_OF_SPOT[s.kind], picked,
  ...(s.food?.match === 'ask' ? { look: 'outline' as const } : {}),
  say: [SAY[s.kind], s.on[0] ? `day ${s.on[0].day.n}, stop ${s.on[0].n}` : null, s.food?.match === 'ask' ? 'ask about your diet first' : null].filter(Boolean).join(', ')
});

const townPins = (brief: TripBoardData['brief'], when: TripWhen): MapPin[] => {
  // The nights slept there on these dates, which a night in the air makes one less.
  const nights = (p: TripPlace) => (p.nights ? stopWhen(brief, p.key, bedWhen(when)).nights : 0);
  const pins: MapPin[] = brief.stops.filter((p) => isPlace(p)).map((p) => ({
    key: `town:${p.key}`, name: p.name, lat: p.lat, lng: p.lng, kind: 'town', town: true, ...(nights(p) ? { note: nightsWords(nights(p)) } : {})
  }));
  if (brief.origin && isPlace(brief.origin)) pins.push({ key: `town:${brief.origin.key}`, name: brief.origin.name, lat: brief.origin.lat, lng: brief.origin.lng, kind: 'home', town: true });
  const seen = new Set<string>();
  for (const p of [...brief.stops, ...(brief.origin ? [brief.origin] : [])]) {
    const air = p.airport;
    if (!air || !isPlace(air) || seen.has(air.iata)) continue;
    seen.add(air.iata);
    pins.push({ key: `air:${air.iata}`, name: air.name.includes(air.iata) ? air.name : `${air.name} (${air.iata})`, lat: air.lat, lng: air.lng, kind: 'flight', look: 'dot', say: 'airport' });
  }
  return pins;
};

const journeyLine = (j: TripJourney, faint: boolean): MapLine => ({
  key: `leg:${j.key}`,
  // An aeroplane takes the shortest way over the globe. A train does not run straight, so its line is dashed.
  points: j.mode === 'flight' ? greatCircle(j.from, j.to) : [j.from, { lat: j.to.lat, lng: nearLng(j.to.lng, j.from.lng) }],
  dashed: j.mode !== 'flight',
  faint,
  ...(j.minutes && !faint ? { note: formatMinutes(j.minutes) } : {})
});

const dayLines = (d: TripMapDay, faint: boolean): MapLine[] =>
  d.hops.map((h, i) => ({
    key: `day:${d.day.day.key}:${i}`,
    points: h.measured?.road ?? [h.from, h.to],
    hue: d.hue,
    dashed: !h.measured?.road,
    faint,
    ...(h.measured && !faint ? { note: formatMinutes(h.measured.minutes) } : {})
  }));

export interface TripScene {
  /** A new key moves the map. */
  key: string;
  pins: MapPin[];
  lines: MapLine[];
  points: LatLng[];
  /** Places left out of the first view because they are far from the rest. */
  beyond: string[];
  /** Which way each measured line goes, for the icon beside its time. */
  modes: Map<string, TripMode>;
}

/** The hotel they chose, or the only one there is: what "how far is it" is measured from. */
export const homeBase = (model: Pick<TripMapModel, 'spots'>, placeKey: string, picked: ReadonlySet<string>): TripSpot | null => {
  const here = model.spots.filter((s) => s.kind === 'stay' && s.placeKey === placeKey);
  const chosen = here.filter((s) => picked.has(s.key));
  return chosen.length === 1 ? chosen[0] : here.length === 1 ? here[0] : null;
};

/** The pins, lines and view for one layer. `day` is a day number, or 0 for all of them; `town` is the key of the
 *  stop the view goes to, or '' for the whole trip; `extra` is always drawn. */
export const tripScene = (model: TripMapModel, brief: TripBoardData['brief'], layer: TripLayer, day: number, town: string, picked: ReadonlySet<string>, extra: readonly (string | null | undefined)[] = []): TripScene => {
  const towns = townPins(brief, model.when);
  const pin = (s: TripSpot) => kindPin(s, picked.has(s.key));
  const dot = (s: TripSpot): MapPin => ({ ...pin(s), look: 'dot' });
  const modes = new Map<string, TripMode>(model.journeys.map((j) => [`leg:${j.key}`, j.mode]));
  const stops = brief.stops.filter((p): p is TripPlace => isPlace(p));
  let pins: MapPin[];
  let lines: MapLine[];
  let points: LatLng[];
  let beyond: TripSpot[] = [];

  if (layer === 'days') {
    const one = model.days.find((d) => d.day.n === day);
    const shown = one ? [one] : model.days;
    const at = new Map<string, MapPin>();
    for (const d of shown) {
      for (const s of d.stops) {
        if (!s.spot || at.has(s.spot.key)) continue;
        at.set(s.spot.key, { ...pin(s.spot), look: undefined, n: String(s.n), hue: d.hue, say: `${SAY[s.spot.kind]}, day ${d.day.n}` });
      }
    }
    const bases = one ? [one.day.day.placeKey].flatMap((k) => (k ? homeBase(model, k, picked) ?? [] : [])) : [];
    const near = new Set(one ? [one.day.day.placeKey, ...one.stops.map((s) => s.spot?.placeKey)] : []);
    pins = [
      ...at.values(),
      ...bases.filter((b) => !at.has(b.key)).map(pin),
      ...model.spots.filter((s) => !at.has(s.key) && !bases.includes(s) && near.has(s.placeKey)).map(dot)
    ];
    lines = [...(one ? one.journeys : model.journeys).map((j) => journeyLine(j, false)), ...shown.flatMap((d) => dayLines(d, false))];
    for (const d of shown) d.hops.forEach((h, i) => h.measured && modes.set(`day:${d.day.day.key}:${i}`, h.measured.mode));
    const route = shown.flatMap((d) => d.stops.flatMap((s) => (s.spot ? [s.spot] : [])));
    points = one ? [...route, ...one.journeys.flatMap((j) => (j.mode === 'flight' ? greatCircle(j.from, j.to, 12) : [j.from, j.to]))] : route.length ? route : stops;
  } else {
    const kind = LAYER_KIND[layer];
    const main = kind ? model.spots.filter((s) => s.kind === kind) : model.spots;
    // Beside the places of one kind: what the person already chose or planned, so "near what" can be seen.
    const beside = kind ? model.spots.filter((s) => s.kind !== kind && (picked.has(s.key) || s.on.length > 0)) : [];
    pins = [...main.map(pin), ...beside.map(dot)];
    lines = model.journeys.map((j) => journeyLine(j, !!kind));
    const inTown = town ? main.filter((s) => s.placeKey === town) : [];
    // One town, looked at closely: a day trip far outside it is named on the map instead of shrinking the town.
    const close = splitCore(inTown.length ? inTown : stops.length < 2 ? main : []);
    beyond = close.beyond;
    points = close.core.length ? close.core : main.length ? [...main, ...(kind ? [] : stops)] : stops.length ? stops : brief.origin && isPlace(brief.origin) ? [brief.origin] : [];
  }
  for (const key of extra) {
    const spot = key ? model.byKey.get(key) : undefined;
    const known = spot && pins.findIndex((p) => p.key === spot.key);
    if (!spot || known === undefined) continue;
    if (known < 0) pins.push(pin(spot));
  }
  const first = points[0]?.lng ?? 0;
  const here = layer !== 'days' && town && model.spots.some((s) => s.placeKey === town && (!LAYER_KIND[layer] || s.kind === LAYER_KIND[layer])) ? `:${town}` : '';
  return { key: layer === 'days' ? `day:${model.days.some((d) => d.day.n === day) ? day : 0}` : `${layer}${here}`, pins: [...pins, ...towns], lines, points: points.map((p) => ({ lat: p.lat, lng: nearLng(p.lng, first) })), beyond: beyond.map((s) => s.key), modes };
};

// ---------------------------------------------------------- said in words ------

export interface DayTotals {
  /** Only what was measured. */
  minutes: number;
  km: number;
  measured: number;
  /** Lines nobody measured, and their straight length. */
  straight: number;
  straightKm: number;
}

export const dayTotals = (hops: readonly DayHop[]): DayTotals =>
  hops.reduce<DayTotals>(
    (t, h) => (h.measured ? { ...t, minutes: t.minutes + h.measured.minutes, km: t.km + h.measured.km, measured: t.measured + 1 } : { ...t, straight: t.straight + 1, straightKm: t.straightKm + h.km }),
    { minutes: 0, km: 0, measured: 0, straight: 0, straightKm: 0 }
  );

const ROUTE_MODE: Partial<Record<TripMode, RouteMode>> = { car: 'driving', taxi: 'driving', rideshare: 'driving', walk: 'walking', bike: 'bicycling', metro: 'transit', bus: 'transit', train: 'transit' };

/** The day in Google Maps: with the way of travelling when the whole day has one. */
export const dayRoute = (d: TripMapDay): string | null => {
  const spots = d.stops.flatMap((s) => (s.spot ? [s.spot] : []));
  const modes = new Set(d.hops.map((h) => (h.measured ? ROUTE_MODE[h.measured.mode] : undefined)));
  const only = modes.size === 1 ? [...modes][0] : undefined;
  return openRouteUrl(spots.slice(0, ROUTE_STOPS), only);
};
