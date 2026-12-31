// A `map` artifact (what show_map, the itinerary, place results and the weather card send) as pins, lines and words.
// Pure. Nothing is worked out here that nobody measured: without a road route there is a distance in a straight line,
// said to be one, and never a travel time.
import type { MapArtifact, MapMarker } from '../../../apiTypes';
import { placeKind, PLACE_KIND_LABELS, type PlaceKind } from '../artifacts/placeKinds';
import { CHART_HUE_ORDER, type HueSlot } from '../studioDesign';
import { formatMinutes } from '../trip/format';
import { distanceKm, formatKm, greatCircle, inOnePiece, isPlace, nearLng, pathKm, type LatLng } from './geo';
import { safeColour, type MapLine, type MapPin } from './pins';

export interface ArtifactPlace extends LatLng {
  key: string;
  name: string;
  /** What the data says about it. */
  said?: string;
  /** The same for a list of these places: without the words every one of them repeats. */
  where?: string;
  kind: PlaceKind;
  /** Its number, when the label carries one ("2. Louvre"). */
  n?: string;
  colour?: string;
  /** The stop before it, when the places are in an order: how far this one is from it. */
  before?: { name: string; km: number };
}

export interface LegendItem {
  key: string;
  label: string;
  /** Places on it. */
  count: number;
  line?: { hue: HueSlot | null; colour?: string; dashed?: boolean };
  kind?: PlaceKind;
}

export interface ArtifactMap {
  places: ArtifactPlace[];
  lines: MapLine[];
  legend: LegendItem[];
  /** Everything drawn, for the first view. */
  points: LatLng[];
  /** "Paris, France": what the places have in common, when they say it. */
  area?: string;
  /** How far, in words. */
  far?: string;
}

const NUMBERED = /^\s*(\d{1,2})\s*[.)\-—:]\s*(?=\S)/;

/** "2. Louvre" is stop 2, the Louvre. */
export const readLabel = (label: string): { n?: string; name: string } => {
  const m = NUMBERED.exec(label);
  const name = m ? label.slice(m[0].length).trim() : label.trim();
  return m && Number(m[1]) > 0 ? { n: String(Number(m[1])), name } : { name };
};

const parts = (text: string): string[] => text.split(',').map((p) => p.trim()).filter(Boolean);
const same = (a: string, b: string): boolean => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

/** The words all of these end in ("Eiffel Tower, Paris" and "Louvre, Paris" both end in "Paris"), leaving each a name of its own. */
export const commonEnd = (texts: readonly string[]): string[] => {
  const all = texts.map(parts);
  if (all.length < 2) return [];
  const most = Math.min(...all.map((p) => p.length)) - 1;
  const out: string[] = [];
  for (let i = 1; i <= most; i += 1) {
    const word = all[0][all[0].length - i];
    if (!all.every((p) => same(p[p.length - i], word))) break;
    out.unshift(word);
  }
  return out;
};

/** From a shared address to the name of an area: the closest part and the country, without postcodes. */
const areaOf = (shared: readonly string[]): string | undefined => {
  const said = shared.filter((p) => !/\d/.test(p));
  return said.length > 2 ? `${said[0]}, ${said[said.length - 1]}` : said.join(', ') || undefined;
};

/** One place, whichever side of the world its longitude is written on. */
const at = (p: LatLng): string => `${p.lat.toFixed(5)},${nearLng(p.lng, 0).toFixed(5)}`;

export const artifactMap = (data: MapArtifact): ArtifactMap => {
  const markers = (Array.isArray(data.markers) ? data.markers : []).filter((m): m is MapMarker => isPlace(m));
  const labels = markers.map((m) => readLabel(String(m.label ?? '')));
  const end = commonEnd(labels.map((l) => l.name));
  const taken = new Map<string, number>();
  const places = markers.map((m, i): ArtifactPlace => {
    const { n, name } = labels[i];
    const short = end.length ? parts(name).slice(0, -end.length).join(', ') : name;
    const base = `${at(m)}|${name}`;
    const again = taken.get(base) ?? 0;
    taken.set(base, again + 1);
    const said = m.description?.trim();
    return {
      key: again ? `${base}|${again}` : base,
      lat: m.lat, lng: m.lng, name: short || name || 'Place',
      ...(said && !same(said, name) ? { said } : {}),
      kind: m.category ? placeKind(m.category) : 'other', ...(n ? { n } : {}), ...(safeColour(m.color) ? { colour: safeColour(m.color) } : {})
    };
  });

  const known = new Set(places.map(at));
  // A line whose every point is one of the places was joined up, not measured.
  const joined = (points: readonly LatLng[]) => points.every((p) => known.has(at(p)));
  const lines: MapLine[] = [];
  const legend: LegendItem[] = [];
  const route = (data.route ?? []).filter(isPlace);
  if (route.length > 1) lines.push({ key: 'route', points: inOnePiece(route), hue: null, dashed: joined(route) });
  (data.segments ?? []).forEach((s, i) => {
    const points = (s.points ?? []).filter(isPlace);
    if (points.length < 2) return;
    const colour = safeColour(s.color);
    const hue = colour ? null : CHART_HUE_ORDER[i % CHART_HUE_ORDER.length];
    const key = `way:${i}`;
    const drawn = s.arc ? greatCircle(points[0], points[points.length - 1]) : inOnePiece(points);
    const dashed = !s.arc && (!!s.dashed || joined(points));
    lines.push({ key, points: drawn, hue, dashed, ...(colour ? { colour } : {}) });
    if (s.label) legend.push({ key, label: String(s.label), count: places.filter((p) => points.some((q) => at(p) === at(q))).length, line: { hue, dashed, ...(colour ? { colour } : {}) } });
  });
  if (legend.length < 2) {
    legend.length = 0;
    const kinds = [...new Set(places.map((p) => p.kind))];
    // Kinds are worth a legend when they tell more than one thing, and the pins show them (a numbered pin does not).
    if (kinds.length > 1 && places.length > 3 && !places.some((p) => p.n)) {
      for (const kind of kinds) legend.push({ key: `kind:${kind}`, label: PLACE_KIND_LABELS[kind], count: places.filter((p) => p.kind === kind).length, kind });
      legend.sort((a, b) => Number(a.kind === 'other') - Number(b.kind === 'other') || b.count - a.count);
    }
  }

  const ordered = route.length > 1 && !data.segments?.length;
  if (ordered) {
    places.forEach((p, i) => {
      if (i) p.before = { name: places[i - 1].name, km: distanceKm(places[i - 1], p) };
    });
  }

  // Three addresses in one city repeat the city, the region and the country: the card says those once.
  const notes = places.map((p) => parts(p.said ?? ''));
  if (places.length > 1 && notes.every((n) => n.length > 2)) {
    places.forEach((p, i) => {
      const own = notes[i].filter((word) => !same(word, p.name) && !notes.every((n) => n.some((w) => same(w, word))));
      if (own.length && own.length < notes[i].length) p.where = own.join(', ');
    });
  }

  const area = areaOf(end) ?? areaOf(commonEnd(markers.map((m) => m.description ?? ''))) ?? (places.length === 1 ? areaOf(parts(labels[0].name).slice(1)) ?? areaOf(parts(markers[0].description ?? '').slice(1)) : undefined);
  const first = places[0]?.lng ?? 0;
  const points = [...places, ...lines.flatMap((l) => l.points)].map((p) => ({ lat: p.lat, lng: nearLng(p.lng, first) }));
  return { places, lines, legend, points, ...(area ? { area } : {}), ...(farOf(data, places, route, ordered) ? { far: farOf(data, places, route, ordered) } : {}) };
};

const MODE_SAID: Record<string, string> = { walk: 'on foot', transit: 'by public transport', train: 'by train', bus: 'by bus', drive: 'by car', car: 'by car', ferry: 'by ferry', flight: 'by plane', bike: 'by bike' };

const farOf = (data: MapArtifact, places: readonly ArtifactPlace[], route: readonly LatLng[], ordered: boolean): string | undefined => {
  const info = data.routeInfo ?? {};
  const has = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
  if (has(info.durationMin) || has(info.distanceKm)) {
    const how = MODE_SAID[(info.mode ?? '').toLowerCase()];
    return [has(info.durationMin) ? `About ${formatMinutes(Math.max(1, Math.round(info.durationMin)))}${how ? ` ${how}` : ''}` : null, has(info.distanceKm) ? formatKm(info.distanceKm) : null, info.tollCost || null].filter(Boolean).join(', ');
  }
  if (ordered) {
    const km = pathKm(route);
    if (km < 0.01) return undefined;
    const drawn = places.length < route.length && !route.every((p) => places.some((q) => at(p) === at(q)));
    return drawn ? `${formatKm(km)} along the route` : `${formatKm(km)} in a straight line${route.length > 2 ? ' from stop to stop' : ''}`;
  }
  if (data.segments?.length || places.length < 2) return undefined;
  if (places.length === 2) return `${formatKm(distanceKm(places[0], places[1]))} apart in a straight line`;
  const widest = Math.max(...places.flatMap((p, i) => places.slice(i + 1).map((q) => distanceKm(p, q))));
  return widest > 0.01 ? `All within ${formatKm(widest)} of each other` : undefined;
};

/** The pins, with everything outside `only` drawn as a dot. */
export const artifactPins = (map: ArtifactMap, only: LegendItem | null): MapPin[] => {
  const line = only?.line ? map.lines.find((l) => l.key === only.key) : undefined;
  const on = line ? new Set(line.points.map(at)) : null;
  return map.places.map((p): MapPin => {
    const shown = !only || (on ? on.has(at(p)) : p.kind === only.kind);
    return {
      key: p.key, name: p.name, lat: p.lat, lng: p.lng, kind: p.kind, say: p.kind === 'other' ? undefined : PLACE_KIND_SINGLE[p.kind],
      ...(shown ? {} : { look: 'dot' as const }), ...(p.n && shown ? { n: p.n, hue: null } : {}), ...(p.colour ? { colour: p.colour } : {})
    };
  });
};

export const PLACE_KIND_SINGLE: Record<PlaceKind, string> = {
  food: 'Place to eat', cafe: 'Café', bar: 'Bar', hotel: 'Place to stay', park: 'Park', sight: 'Sight', shop: 'Shop', transit: 'Station', flight: 'Airport', activity: 'Activity', other: 'Place'
};
