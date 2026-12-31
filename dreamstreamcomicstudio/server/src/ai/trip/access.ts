// Someone in a wheelchair, or who cannot take stairs: what the map says about each door, and one plain line when it says
// nothing. The answer is never guessed from the kind of place.

import type { TripBoardData, TripBrief, TripGap, TripPoint } from '../../../../shared/trip/types.js';
import type { OsmPlace } from '../../lib/travel/overpass.js';
import type { SourceBook } from './book.js';
import { mapLink, placeWords } from './links.js';
import { osmSource } from './reviews.js';

const NEED = /\bwheel ?chairs?\b|\bmobility\b|\bstep[- ]?free\b|\bno (?:stairs|steps)\b|\baccessib\w+|\bdisab(?:led|ility)\b/i;
/** A wish is kept in the person's own words, so the chair is known by its name in the languages people write here. */
const NEED_ELSEWHERE =
  /rollstuhl|barrierefrei|fauteuils? roulants?|silla de ruedas|cadeira de rodas|sedia a rotelle|rolstoel|rullstol|rullestol|kørestol|wózk\S* inwalidzk|инвалидн\S* (?:кресл|коляск)|tekerlekli sandalye|kursi roda|xe lăn|व्हीलचेयर|व्हील चेयर|كرسي متحرك|ویلچر|車椅子|車いす|轮椅|輪椅|휠체어|วีลแชร์|รถเข็น(?!เด็ก)/iu;
const YES = /\bwheel ?chairs?\b|\bstep[- ]?free\b|\baccessible\b/i;

export const needsAccess = (brief: Pick<TripBrief, 'interests' | 'mustDo' | 'avoid'>): boolean => [...brief.interests, ...brief.mustDo, ...brief.avoid].some((w) => NEED.test(w) || NEED_ELSEWHERE.test(w.normalize('NFC')) || /\bstairs\b/i.test(w));

/** The map's "no", in the words the board shows and the day plan reads. */
const SHUT = 'The map marks it as not open to wheelchairs';
const PARTLY = 'The map marks it as only partly open to wheelchairs';
/** A place the map says they cannot get into. Nobody is sent there by a plan that was asked for a wheelchair. */
export const shutToThem = (brief: Pick<TripBrief, 'interests' | 'mustDo' | 'avoid'>, item: { cons: TripPoint[] }): boolean => item.cons.some((c) => c.text === SHUT) && needsAccess(brief);
/** What to ask at a door the map does not call open, beside the stop in the day plan. */
export const doorNote = (brief: Pick<TripBrief, 'interests' | 'mustDo' | 'avoid'>, item: { cons: TripPoint[] }): string | undefined => {
  const said = item.cons.find((c) => c.text === SHUT || c.text === PARTLY)?.text;
  return said && needsAccess(brief) ? `${said}: ask before you go.` : undefined;
};

/** What the map says about a place for them: one point for or against, or nothing. */
export const accessOf = (place: OsmPlace | null | undefined, book: SourceBook): { pro?: TripPoint; con?: TripPoint } => {
  const said = place?.tags.wheelchair;
  if (!place || !said || !/^(?:yes|designated|limited|no)$/.test(said)) return {};
  const src = book.src(osmSource(place, /^wheelchair/));
  if (!src.length) return {};
  if (said === 'no') return { con: { text: SHUT, src } };
  return said === 'limited' ? { con: { text: PARTLY, src } } : { pro: { text: 'The map marks it as open to wheelchairs', src } };
};

/** One line for the whole board: how many places are known to be open to them, and where to look for more. */
export const accessGap = (board: Pick<TripBoardData, 'brief' | 'stays' | 'food' | 'sights'>): TripGap | null => {
  if (!needsAccess(board.brief)) return null;
  const places = [...board.stays, ...board.food, ...board.sights];
  if (!places.length) return null;
  const known = places.filter((p) => [...p.pros, ...('fits' in p ? (p.fits ?? []) : [])].some((x) => YES.test(x.text))).length;
  if (known === places.length) return null;
  const towns = [...new Map(board.brief.stops.map((s) => [s.name, s])).values()].slice(0, 4);
  return {
    key: 'gap-access',
    section: 'stays',
    text: known
      ? `${known} of the ${places.length} places here ${known === 1 ? 'is' : 'are'} marked as open to wheelchairs. Ask the others before you book.`
      : 'You asked for wheelchair or step-free access, and nothing read says which of these places have it. Ask each one before you book.',
    links: towns.map((s) => ({ ...mapLink(`wheelchair accessible places in ${placeWords(s)}`), label: `Wheelchair access in ${s.name}` }))
  };
};

/** The way there counts as much as the door: one line when nothing read says who takes a wheelchair on board. */
const waysGap = (board: Pick<TripBoardData, 'brief' | 'legs'>): TripGap | null => {
  if (!needsAccess(board.brief)) return null;
  const options = board.legs.flatMap((l) => l.options);
  if (!options.length || options.some((o) => [...o.pros, ...o.cons].some((x) => YES.test(x.text)))) return null;
  const flies = options.some((o) => o.mode === 'flight');
  const rides = options.some((o) => o.mode !== 'flight');
  const airport = board.brief.stops[0]?.airport?.name;
  const words = `wheelchair assistance ${flies && airport ? airport : placeWords(board.brief.stops[0])}`;
  return {
    key: 'gap-access-ways',
    section: flies ? 'flights' : 'ground',
    text: `Nothing read says ${rides ? 'which of these trains, buses and taxis take a wheelchair' : 'how this airline takes a wheelchair'}. ${rides ? `Ask each one before you book${flies ? ', and ask the airline for help at the airports' : ''}` : 'Ask the airline before you book, and ask for help at the airports'}.`,
    links: [{ label: flies ? 'Help at the airport' : 'Wheelchair help on the way', provider: 'Google', template: `https://www.google.com/search?q=${encodeURIComponent(words)}` }]
  };
};

/** What somebody who asked for step-free ways has to know is not known. */
export const accessGaps = (board: Pick<TripBoardData, 'brief' | 'stays' | 'food' | 'sights' | 'legs'>): TripGap[] => [accessGap(board), waysGap(board)].filter((g): g is TripGap => !!g);
