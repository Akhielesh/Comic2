// Facts that a service only lends. Its terms let a page show them with its name beside them and do not let anybody keep
// them, so a saved trip holds what a person picked and the way back to it (the key, the name, the link), and the
// figures are asked for again when somebody opens the board.
//
// Pure: the store, the server and the screen all agree here on what is lent.
import type { TripBasis, TripBoardData, TripDay, TripImage, TripLeg, TripMode, TripOption, TripPlace, TripPrice, TripSource } from './types.js';
import { isDay, landsAfter, minutesWords, orderOf, TIME_IN_NOTE } from './basics.js';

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

/** Stands among what the budget does not count, behind the way it is about. */
export const NOT_KEPT = ': the fare is not kept';

const barePictures = <T extends { image?: TripImage }>(list: T[]): T[] =>
  list.some((x) => x.image && isLentPicture(x.image)) ? list.map((x) => (x.image && isLentPicture(x.image) ? (({ image: _gone, ...rest }) => rest as T)(x) : x)) : list;

/** The time of a way as the day plan may write it down: not when it was only lent. The plan is kept, and the row of the way says it beside the name of the service. */
export const minutesToKeep = (o: Pick<TripOption, 'minutes' | 'src'>, sources: readonly Pick<TripSource, 'key' | 'credit'>[]): number | undefined =>
  o.src.some((k) => sources.some((s) => s.key === k && isLentSource(s))) ? undefined : o.minutes;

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
  const { brief } = board;
  const place = (key: string) => [brief?.origin, ...(Array.isArray(brief?.stops) ? brief.stops : [])].find((p) => p?.key === key);
  const cut = (l: TripLeg): TripLeg => {
    const [from, to] = [place(l.from), place(l.to)];
    const options = l.options.map((o): TripOption => {
      const left = bare(o);
      const day = [o.departs?.slice(0, 10), brief?.start, brief?.windowFrom].find(isDay);
      if (left === o || !from || !to || !day) return left;
      // The nights of the trip go by the day they arrive, and nothing that is left says which one that is.
      const lands = landsAfter(o, from, to, day);
      return lands || (lands === 0 && o.mode === 'flight') ? { ...left, lands } : left;
    });
    const taken = options.some((o, i) => o !== l.options[i]);
    return { ...l, options, ...(taken && brief && !l.order ? { order: orderOf(l, brief) } : {}) };
  };
  const legs = board.legs.map(cut);
  /** A plan that was written down with a time that was only lent. */
  const unsaid = (d: TripDay): TripDay => {
    if (!Array.isArray(d?.items)) return d;
    const items = d.items.map((i) => {
      const at = i.kind === 'travel' && i.note ? board.legs.findIndex((l) => l.key === i.ref) : -1;
      const o = at < 0 ? undefined : board.legs[at].options.find((x, n) => x !== legs[at].options[n] && x.minutes && i.note!.startsWith(x.name) && TIME_IN_NOTE.exec(i.note!.slice(x.name.length))?.[1] === minutesWords(x.minutes));
      return o ? { ...i, note: `${o.name}${i.note!.slice(o.name.length).replace(TIME_IN_NOTE, '')}` } : i;
    });
    return items.every((x, i) => x === d.items[i]) ? d : { ...d, items };
  };
  const said = board.sources.some((s) => lent.has(s.key) && s.snippet !== undefined);
  if (samePictures && !gone.length && !said && legs.every((l, i) => l.options.every((o, n) => o === board.legs[i].options[n]))) return board;
  return {
    ...board, stays, food, sights, photos,
    // The address stays, so the name still leads to the place that knows.
    sources: board.sources.map((s) => (lent.has(s.key) ? (({ snippet: _gone, ...rest }) => rest)(s) : s)),
    legs,
    ...(Array.isArray(board.days) ? { days: board.days.map(unsaid) } : {}),
    ...(gone.length ? { budget: { ...board.budget!, lines: board.budget!.lines.filter((l) => !gone.includes(l)), missing: [...new Set([...board.budget!.missing, ...gone.map((l) => `${l.label}${NOT_KEPT}`)])] } } : {})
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
