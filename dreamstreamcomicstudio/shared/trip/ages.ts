// The ages of the children on a trip. An airline and a hotel price a child by its age, and some prices change a lot with
// it, above all for a baby. Ages are never asked for before a plan is made: without them it is the way it was.
import type { TripBrief } from './types.js';

export const OLDEST_CHILD = 17;
/** Under this age a baby can fly on the lap of an adult. */
const LAP_UNDER = 2;
/** From this age an airline takes them for an adult. */
const ADULT_FROM = 12;

type People = Pick<TripBrief, 'adults' | 'children' | 'childAges'>;

/** One age for every child, or null: with one missing nobody can be asked for a price by age. */
export const agesOf = ({ children = 0, childAges }: Pick<People, 'children' | 'childAges'>): number[] | null =>
  childAges?.length && childAges.length === children && childAges.every((a) => Number.isInteger(a) && a >= 0 && a <= OLDEST_CHILD) ? childAges : null;

const ageWords = (age: number): string => (age < 1 ? 'under 1' : String(age));
const joined = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
/** "4 and 9", "under 1, 4 and 9". */
export const agesInWords = (ages: readonly number[]): string => joined(ages.map(ageWords));
/** "2 children aged 4 and 9"; "2 children" while the ages are not known. */
export const childrenInWords = (people: Pick<People, 'children' | 'childAges'>): string => {
  const { children = 0 } = people;
  const ages = agesOf(people);
  return `${children} ${children === 1 ? 'child' : 'children'}${ages ? ` aged ${agesInWords(ages)}` : ''}`;
};

export interface Seats {
  /** Whoever pays as an adult: from 12 years on. */
  adults: number;
  children: number;
  /** Babies on a lap, one for each grown-up at most. */
  onLap: number;
  /** Babies nobody has a lap for. */
  inSeat: number;
}
/** Who sits where on a plane. The laps are those of the grown-ups, not of a child who pays as one. */
export const seatsFor = (adults: number, ages: readonly number[]): Seats => {
  const babies = ages.filter((a) => a < LAP_UNDER).length;
  const onLap = Math.min(babies, adults);
  return { adults: adults + ages.filter((a) => a >= ADULT_FROM).length, children: ages.filter((a) => a >= LAP_UNDER && a < ADULT_FROM).length, onLap, inSeat: babies - onLap };
};
