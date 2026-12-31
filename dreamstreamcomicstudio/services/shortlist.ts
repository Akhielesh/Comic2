// Trip shortlist — the user's saved picks (restaurants, hotels, sights, …) collected
// from place lists and map popups into ONE place, grouped by category. localStorage-
// backed with a change event, same pattern as customDashboards.
//
// What a pick holds follows shared/places/keep.ts. A place from the open map is kept whole. Of a place that its service
// only lends, the name, its page there and our own words are kept, and the address and position are asked for again when
// somebody presses for them. A row from before the service was noted cannot say which of the two it is, so it is kept
// the short way as well, and gets the rest back once a look-up says that it is on the open map.

import type { PlaceResult, PlacesResultsArtifact } from '../apiTypes';
import { HERE, isLentPlace } from '../shared/places/keep';

export interface ShortlistItem {
  /** Stable identity (shortlistId): where it is, or its page when its position may not be kept. */
  id: string;
  name: string;
  /** Normalized PlaceKind (placeKinds.ts), e.g. 'food' | 'hotel' | 'park'. */
  kind: string;
  lat?: number;
  lng?: number;
  address?: string;
  /** Where it was saved from, e.g. "restaurants near DUMBO". */
  source?: string;
  /** Who gave the place: "OpenStreetMap", "Foursquare". Older rows have none. */
  service?: string;
  /** Its page at that service. */
  page?: string;
  savedAt: string;
}
/** A place as a card shows it. */
export type ShortlistPick = Omit<ShortlistItem, 'id' | 'savedAt'>;

const STORAGE = 'ds.shortlist.v1';
export const SHORTLIST_CHANGED = 'dreamstream:shortlist-changed';

const mayKeepAll = (p: ShortlistPick): boolean => !!p.service && !isLentPlace({ source: p.service });
const fixed = (n: number | undefined): string => (typeof n === 'number' ? n.toFixed(4) : '?');
const shortlistId = (p: ShortlistPick): string => `${p.name.toLowerCase().trim()}@${mayKeepAll(p) ? `${fixed(p.lat)},${fixed(p.lng)}` : p.page ?? p.source ?? '?'}`;

/** The row as it may be saved. The same object when all of it may. */
const kept = (row: ShortlistItem): ShortlistItem => {
  if (mayKeepAll(row)) return row;
  const id = shortlistId(row);
  if (row.id === id && row.address === undefined && row.lat === undefined && row.lng === undefined) return row;
  const { lat: _lat, lng: _lng, address: _address, ...rest } = row;
  return { ...rest, id };
};

const isRow = (x: unknown): x is ShortlistItem => {
  const row = x as ShortlistItem | null;
  return !!row && typeof row === 'object' && !!row.id && typeof row.name === 'string';
};

const store = (list: ShortlistItem[]): void => window.localStorage.setItem(STORAGE, JSON.stringify(list.slice(0, 400)));

const read = (): ShortlistItem[] => {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const rows = parsed.filter(isRow);
    const seen = new Set<string>();
    const list = rows.map(kept).filter((row) => !seen.has(row.id) && seen.add(row.id));
    // An older row is written back the way it is read, so what it held is gone from the device too.
    if (list.some((row, i) => row !== rows[i])) store(list);
    return list;
  } catch {
    return [];
  }
};

const write = (list: ShortlistItem[]) => {
  if (typeof window === 'undefined') return;
  try {
    store(list);
    window.dispatchEvent(new CustomEvent(SHORTLIST_CHANGED));
  } catch {
    /* private mode — shortlist just doesn't persist */
  }
};

export const listShortlist = (): ShortlistItem[] => read();

/** The row of this place: the same one, or an older row with its name from the same search. */
const rowOf = (list: readonly ShortlistItem[], pick: ShortlistPick): number => {
  const id = shortlistId(pick);
  const at = list.findIndex((row) => row.id === id);
  return at >= 0 ? at : list.findIndex((row) => !row.service && row.id === shortlistId({ ...pick, service: undefined, page: undefined }));
};
export const isShortlisted = (pick: ShortlistPick): boolean => rowOf(read(), pick) >= 0;

/** Toggle a place; returns true when it is now saved. */
export const toggleShortlist = (pick: ShortlistPick): boolean => {
  const list = read();
  const existing = rowOf(list, pick);
  if (existing >= 0) {
    list.splice(existing, 1);
    write(list);
    return false;
  }
  write([kept({ ...pick, id: shortlistId(pick), savedAt: new Date().toISOString() }), ...list]);
  return true;
};

/** What was searched for and where, from the words the row was saved with ("restaurants near DUMBO"). */
export const searchOf = (item: ShortlistPick): { query: string; near: string } | null => {
  const words = /^(.+) near (.+)$/.exec(item.source ?? '');
  return words && words[2] !== HERE ? { query: words[1], near: words[2] } : null;
};

/**
 * The same search again, for the address and position of one saved place: for the screen, not for the store. A place that
 * turns out to be on the open map is kept whole from then on. Null when the search no longer brings it.
 */
export const askAgain = async (item: ShortlistItem): Promise<PlaceResult | null> => {
  const search = searchOf(item);
  if (!search) return null;
  const { refreshArtifact } = await import('./chatApi');
  const card = (await refreshArtifact('find_places', search)).artifacts.find((a) => a.type === 'places_results');
  const places = (card?.data as PlacesResultsArtifact | undefined)?.results ?? [];
  const same = places.filter((p) => p.name.toLowerCase().trim() === item.name.toLowerCase().trim());
  // Two of one name are only told apart by their page.
  const place = (item.page && places.find((p) => p.sourceUrl === item.page)) || (!item.page && same.length === 1 ? same[0] : null);
  if (!place) return null;
  const list = read();
  const at = list.findIndex((row) => row.id === item.id);
  const now: ShortlistPick = { name: item.name, kind: item.kind, source: item.source, service: place.source, page: place.sourceUrl, lat: place.lat, lng: place.lng, address: place.address };
  if (at >= 0 && !item.service && mayKeepAll(now)) {
    list[at] = { ...now, id: shortlistId(now), savedAt: item.savedAt };
    write(list);
  }
  return place;
};

export const removeShortlisted = (id: string) => write(read().filter((s) => s.id !== id));

export const onShortlistChanged = (handler: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const h = () => handler();
  window.addEventListener(SHORTLIST_CHANGED, h);
  return () => window.removeEventListener(SHORTLIST_CHANGED, h);
};
