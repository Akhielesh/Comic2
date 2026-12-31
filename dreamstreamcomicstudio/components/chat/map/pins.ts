// What a map can show, in the words of the data. No Leaflet here: legends, lists and tests read this too.
import type { LucideIcon } from 'lucide-react';
import { Building2, House, LocateFixed } from 'lucide-react';
import { PLACE_KIND_ICONS, type PlaceKind } from '../artifacts/placeKinds';
import type { HueSlot } from '../studioDesign';
import type { LatLng } from './geo';

/** The kinds of place in placeKinds.ts, and the three a trip adds. */
export type PinKind = PlaceKind | 'town' | 'home' | 'me';

export interface MapPin extends LatLng {
  key: string;
  name: string;
  kind: PinKind;
  /** Its place in an order (a stop of a day). Drawn on the pin instead of the icon. */
  n?: string;
  /** Which of the seven hues marks it. Left out, the kind decides; null is ink. */
  hue?: HueSlot | null;
  /** A colour that came with the data. Used only when it reads as one (`safeColour`). */
  colour?: string;
  /** `dot`: near what is shown, but not part of it. `outline`: not sure it suits, the popup says why. */
  look?: 'dot' | 'outline';
  picked?: boolean;
  /** A town on the route: from far away it stands for the places in it. */
  town?: boolean;
  /** Beside a town's name: "4 nights". */
  note?: string;
  /** What a screen reader hears after the name. */
  say?: string;
}

export interface MapLine {
  key: string;
  points: readonly LatLng[];
  hue?: HueSlot | null;
  colour?: string;
  /** Straight from stop to stop, because nobody measured the road. */
  dashed?: boolean;
  /** Behind the line that matters now. */
  faint?: boolean;
  /** Written on the middle of the line: "18 min". Only what was measured or a source says. */
  note?: string;
  noteIcon?: LucideIcon;
}

export const PIN_ICONS: Record<PinKind, LucideIcon> = { ...PLACE_KIND_ICONS, town: Building2, home: House, me: LocateFixed };

/** One hue per kind, the same on every map. Ways of getting there are ink: they are not something to choose between. */
export const PIN_HUE: Record<PinKind, HueSlot | null> = {
  food: 3, cafe: 3, bar: 2, hotel: 1, park: 6, sight: 5, shop: 2, activity: 7, transit: null, flight: null, other: null, town: null, home: null, me: 1
};

/** A colour from the data goes into the drawing only if it reads as one. */
export const safeColour = (value: string | undefined): string | undefined =>
  value && /^(#[0-9a-f]{3,8}|[a-z]{3,24}|(rgb|hsl)a?\([\d\s.,%/deg]{5,40}\)|var\(--[\w-]+\))$/i.test(value.trim()) ? value.trim() : undefined;

/** The colour of a mark, as CSS. */
export const markColour = (m: { hue?: HueSlot | null; colour?: string; kind?: PinKind }): string => {
  const own = safeColour(m.colour);
  if (own) return own;
  const hue = m.hue === undefined ? (m.kind ? PIN_HUE[m.kind] : null) : m.hue;
  return hue ? `var(--ds-hue-${hue}-solid)` : 'var(--ds-ink)';
};

/** What is written or drawn on that colour. */
export const onMark = (m: { hue?: HueSlot | null; colour?: string; kind?: PinKind }): string => {
  if (safeColour(m.colour)) return 'var(--ds-on-hue)';
  const hue = m.hue === undefined ? (m.kind ? PIN_HUE[m.kind] : null) : m.hue;
  return hue ? 'var(--ds-on-hue)' : 'var(--ds-canvas)';
};
