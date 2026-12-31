// What a map service says now about journeys of a trip board. Its terms do not let a board keep the answers
// (shared/trip/lent.ts), so they are asked for again when somebody has the journey on screen. The moves are planned from
// the brief the same way as in the research, so the keys are the ones on the board, and nothing here is stored.
//
// The way from an airport can be asked for the hour they land (shared/trip/landing.ts): the answer then says when the
// next ride leaves, or that nobody could look.
import { MOST_LEGS, type LentAsk, type LentLeg, type LentWay } from '../../../../shared/trip/lent.js';
import type { TripBrief, TripWhen } from '../../../../shared/trip/types.js';
import { addDays, daysBetween } from '../../../../shared/trip/when.js';
import { googleDrive, googleTransit, hasGoogleRoutes, localClock, localMoment, scheduleDay, transitCovered } from '../../lib/travel/googleRoutes.js';
import { providerRoomToday } from '../../lib/providerUsage.js';
import { SourceBook } from './book.js';
import { LEAVE_HOUR, planMoves, transitFacts, type Move } from './jobs/ground.js';

/** This much of the day is kept for new plans: a saved board has its links, a plan without times has nothing. */
const KEPT_FOR_PLANS = 0.4;
/** May a saved board still ask today? Without a key nobody is asked at all, so nothing is used up. */
export const waysOpen = (): boolean => !hasGoogleRoutes() || providerRoomToday('google-routes') > KEPT_FOR_PLANS;

/** An hour of landing counts only for the way from an airport, and only around the days of the trip. */
const landingFor = (move: Move, when: TripWhen, at: string | undefined): string | null => {
  if (!at || move.role !== 'arrive') return null;
  const days = daysBetween(when.start, at.slice(0, 10));
  return days >= -1 && days <= when.nights + 3 ? at : null;
};

const legOf = async (brief: TripBrief, when: TripWhen, move: Move, ask: LentAsk, today: string): Promise<LentLeg> => {
  const at = landingFor(move, when, ask.at);
  if (!at && ask.figures === false) return { key: move.key, ways: [] };
  // Without the day of a move, its timetable is read for the first day and called typical, as in the research.
  const read = scheduleDay(at ? at.slice(0, 10) : addDays(when.start, Math.min(move.day ?? 0, when.nights)), today);
  const on = { day: read.day, exact: read.exact && (!!at || move.day !== null), ...(at ? { at: at.slice(11) } : {}) };
  const [hour, minute] = at ? [Number(at.slice(11, 13)), Number(at.slice(14, 16))] : [LEAVE_HOUR, 0];
  const [transit, road] = await Promise.all([
    transitCovered(move.from.countryCode, move.to.countryCode) ? googleTransit(move.from, move.to, localMoment(on.day, hour, move.from.tz, move.from.lng, minute)) : null,
    ask.figures === false ? null : googleDrive(move.from, move.to)
  ]);
  const facts = transit ? transitFacts({ brief, book: new SourceBook('g') }, move, transit, on) : [];
  // A timetable read for the same weekday of another week is told on the day they land.
  const onTheirDay = (clock: string): string => (at ? `${addDays(clock.slice(0, 10), daysBetween(on.day, at.slice(0, 10)))}${clock.slice(10)}` : clock);
  return {
    key: move.key,
    ...(at ? { at, hour: !transit ? 'unchecked' as const : on.exact ? 'read' as const : 'typical' as const } : {}),
    ways: [
      ...facts.map((f): LentWay => {
        const leaves = at ? localClock(f.leaves, move.from.tz) : undefined;
        return {
          mode: f.mode,
          name: f.name,
          basis: f.basis,
          ...(f.minutes ? { minutes: f.minutes } : {}),
          ...(f.stops !== undefined ? { stops: f.stops } : {}),
          ...(f.runs ? { runs: f.runs } : {}),
          ...(leaves ? { leaves: onTheirDay(leaves) } : {}),
          ...(f.price ? { price: { low: f.price.low, currency: f.price.currency, per: f.price.per, basis: f.basis, covers: f.price.trip ?? 'one way', ...(f.price.when ? { when: on.day } : {}) } } : {})
        };
      }),
      ...(road ? [{ mode: 'car' as const, name: 'Drive', minutes: road.minutes, km: road.km, basis: 'estimate' as const }] : [])
    ]
  };
};

/** The journeys with these keys. One that is not in the plan is left out; one nobody answers for comes back empty. */
export const waysAgain = async (brief: TripBrief, when: TripWhen, asks: readonly LentAsk[], today: string): Promise<LentLeg[]> => {
  if (!hasGoogleRoutes()) return [];
  const moves = planMoves(brief).flatMap((move) => {
    const ask = asks.find((a) => a.key === move.key);
    return ask ? [{ move, ask }] : [];
  });
  return Promise.all(moves.slice(0, MOST_LEGS).map(({ move, ask }) => legOf(brief, when, move, ask, today)));
};
