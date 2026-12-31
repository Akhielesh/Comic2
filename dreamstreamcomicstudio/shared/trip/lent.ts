// Facts that a service only lends. Its terms let a page show them with its name beside them and do not let anybody keep
// them, so a saved trip holds what a person picked and the way back to it (the key, the name, the link), and the
// figures are asked for again when somebody opens the board.
//
// Pure: the store, the server and the screen all agree here on what is lent.
import type { TripBasis, TripBoardData, TripImage, TripMode, TripOption, TripPrice, TripSource } from './types.js';

/** The credit line of a service whose answers may not be kept. */
const LENDER = /^(?:google maps|foursquare)\b/i;
const LENT_PICTURE = /\b(?:google|foursquare)\b/i;
export const isLentSource = (s: Pick<TripSource, 'credit'>): boolean => LENDER.test(s.credit?.trim() ?? '');
export const isLentPicture = (p: Pick<TripImage, 'credit'>): boolean => LENT_PICTURE.test(p.credit);

/** One way of making a journey, as the service tells it now. */
export interface LentWay {
  mode: TripMode;
  name: string;
  minutes?: number;
  km?: number;
  stops?: number;
  runs?: string;
  basis: TripBasis;
  price?: Omit<TripPrice, 'src'>;
  /** When its first ride leaves after the hour that was asked for: "2027-05-16T00:12", on the clocks there. */
  leaves?: string;
}
/** Everything it says about one journey of the board. */
export interface LentLeg {
  key: string;
  ways: LentWay[];
  /** The way from an airport, asked for the hour they land (shared/trip/landing.ts). */
  at?: string;
  /** With `at`. `typical`: the timetable of that day is not out yet, so the same weekday was read. `unchecked`: there is none to read. */
  hour?: 'read' | 'typical' | 'unchecked';
}
/** One journey somebody has on screen. `figures: false`: the board still has its figures, and only the hour of landing is asked for. */
export interface LentAsk {
  key: string;
  at?: string;
  figures?: false;
}
/** So many journeys in one question. A board asks for the ones on screen, which are seldom more. */
export const MOST_LEGS = 3;

const barePictures = <T extends { image?: TripImage }>(list: T[]): T[] =>
  list.some((x) => x.image && isLentPicture(x.image)) ? list.map((x) => (x.image && isLentPicture(x.image) ? (({ image: _gone, ...rest }) => rest as T)(x) : x)) : list;

/** The board without what was only lent. The same object when nothing was. */
export const withoutLent = (board: TripBoardData): TripBoardData => {
  const lent = new Set(board.sources.filter(isLentSource).map((s) => s.key));
  const [stays, food, sights] = [barePictures(board.stays), barePictures(board.food), barePictures(board.sights)];
  const photos = board.photos.some(isLentPicture) ? board.photos.filter((p) => !isLentPicture(p)) : board.photos;
  const samePictures = stays === board.stays && food === board.food && sights === board.sights && photos === board.photos;
  if (!lent.size) return samePictures ? board : { ...board, stays, food, sights, photos };
  const rests = (src: readonly string[]) => src.some((k) => lent.has(k));
  const bare = (o: TripOption): TripOption => {
    if (!rests(o.src) && !(o.price && rests(o.price.src))) return o;
    // It was taken off before: this copy is one that was kept.
    if (o.lent === 'away' && o.minutes === undefined && !(o.price && rests(o.price.src))) return o;
    const { minutes: _m, minutesBasis: _b, km: _k, stops: _s, runs: _r, departs: _d, arrives: _a, flights: _f, layovers: _l, price, ...rest } = o;
    return { ...rest, ...(price && !rests(price.src) ? { price } : {}), pros: o.pros.filter((p) => !rests(p.src)), cons: o.cons.filter((p) => !rests(p.src)), lent: 'away' };
  };
  const gone = board.budget?.lines.filter((l) => rests(l.src)) ?? [];
  const legs = board.legs.map((l) => ({ ...l, options: l.options.map(bare) }));
  const said = board.sources.some((s) => lent.has(s.key) && s.snippet !== undefined);
  if (samePictures && !gone.length && !said && legs.every((l, i) => l.options.every((o, n) => o === board.legs[i].options[n]))) return board;
  return {
    ...board, stays, food, sights, photos,
    // The address stays, so the name still leads to the place that knows.
    sources: board.sources.map((s) => (lent.has(s.key) ? (({ snippet: _gone, ...rest }) => rest)(s) : s)),
    legs,
    ...(gone.length ? { budget: { ...board.budget!, lines: board.budget!.lines.filter((l) => !gone.includes(l)), missing: [...new Set([...board.budget!.missing, ...gone.map((l) => `${l.label}: the fare is not kept`)])] } } : {})
  };
};

const LISTS = ['sources', 'stays', 'food', 'sights', 'photos', 'legs'] as const;
/**
 * A trip as a chat may keep it: in this browser, in the account and in a copy somebody else is given. The card asks for
 * the figures again when it is opened. What is no trip board, or a damaged one, is handed back as it is.
 */
export const keptTrip = <T>(data: T): T => {
  const b = data as Partial<TripBoardData> | null;
  return b && typeof b === 'object' && LISTS.every((k) => Array.isArray(b[k])) && b.legs!.every((l) => Array.isArray(l?.options)) ? (withoutLent(b as TripBoardData) as T) : data;
};

/** The journeys of a saved board that have to be asked for again. */
export const lentLegs = (board: Pick<TripBoardData, 'legs'>): string[] => board.legs.filter((l) => l.options.some((o) => o.lent)).map((l) => l.key);

const plain = (s: string): string => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A taxi, a ride and a hire car take the same road. */
const ROAD: readonly TripMode[] = ['car', 'taxi', 'rideshare'];
/** The way with this name, or the only one of its kind on both sides: never a guess between two. */
const wayFor = (o: TripOption, alike: number, ways: readonly LentWay[]): LentWay | undefined => {
  if (ROAD.includes(o.mode)) return ways.find((w) => w.mode === 'car');
  const kind = ways.filter((w) => w.mode === o.mode);
  const name = plain(o.name);
  return kind.find((w) => plain(w.name) === name) ?? (alike === 1 && kind.length === 1 ? kind[0] : undefined);
};

/**
 * The board while the service is asked (`legs` null, or the journeys in `asking`), and with what it said. A journey nobody
 * asked for yet is not kept. Only for the screen: this is never saved.
 */
export const withLent = (board: TripBoardData, legs: readonly LentLeg[] | null, asking?: ReadonlySet<string>): TripBoardData => {
  const lent = new Set(board.sources.filter(isLentSource).map((s) => s.key));
  return {
    ...board,
    legs: board.legs.map((l) => {
      if (!l.options.some((o) => o.lent)) return l;
      const said = legs?.find((x) => x.key === l.key);
      return {
        ...l,
        options: l.options.map((o): TripOption => {
          if (!o.lent) return o;
          if (!legs || asking?.has(l.key)) return { ...o, lent: 'asking' };
          const way = wayFor(o, l.options.filter((x) => x.lent && x.mode === o.mode).length, said?.ways ?? []);
          if (!way) return { ...o, lent: 'away' };
          const { lent: _back, ...rest } = o;
          const src = o.src.filter((k) => lent.has(k));
          return {
            ...rest,
            ...(way.minutes ? { minutes: way.minutes, minutesBasis: way.basis } : {}),
            ...(way.km ? { km: way.km } : {}),
            ...(way.stops !== undefined ? { stops: way.stops } : {}),
            ...(way.runs ? { runs: way.runs } : {}),
            ...(!o.price && way.price ? { price: { ...way.price, src: src.length ? src : o.src } } : {})
          };
        })
      };
    })
  };
};
