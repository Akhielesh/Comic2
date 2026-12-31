// The way into town at the hour they land. The other figures of a journey are for the morning, and somebody who lands at
// midnight needs to know whether anything still runs. What a timetable gives is said with its hours; where nobody could
// look, that is said, with the words of the pages about late hours and nothing concluded from them.
import React from 'react';
import { nightWords, type LandingHour } from '../../../shared/trip/landing';
import { isLentSource } from '../../../shared/trip/lent';
import type { TripBoardData, TripLeg } from '../../../shared/trip/types';
import { daysBetween } from '../../../shared/trip/when';
import { useLentLanding } from '../../../services/board/lentFacts';
import { cn } from '../../../lib/utils';
import { WRAP_TEXT } from '../studioDesign';
import { formatDay, formatLocal, formatMinutes } from './format';
import { changesText, clockMinutes } from './listModel';
import { BODY, Fact, Links, QUIET, SMALL_HEAD } from './listParts';
import { PlaceName } from './PlaceName';

/** So long after landing, the first ride is not the one they take. */
const LONG_WAIT = 90;
const waitOf = (at: string, leaves: string): number => daysBetween(at.slice(0, 10), leaves.slice(0, 10)) * 1440 + clockMinutes(leaves) - clockMinutes(at);
const isLate = (at: string): boolean => Number(at.slice(11, 13)) >= 20 || Number(at.slice(11, 13)) < 6;

/** The service's page for this very journey. */
const pageOf = (board: TripBoardData, leg: TripLeg): string | undefined => {
  const own = board.sources.filter((s) => isLentSource(s) && s.title === `Google Maps: ${leg.fromName} to ${leg.toName}`);
  return (own.find((s) => /travelmode=transit/.test(s.url)) ?? own[0])?.url;
};

export const WhenYouLand: React.FC<{ board: TripBoardData; leg: TripLeg; landing: LandingHour }> = ({ board, leg, landing }) => {
  const said = useLentLanding(board, leg.key, landing.at);
  const { at } = landing;
  const hour = formatLocal(at);
  const answer = said?.state === 'done' ? said.leg : null;
  const rides = answer && answer.hour !== 'unchecked' ? answer.ways.filter((w) => w.mode !== 'car') : null;
  const first = rides?.flatMap((w) => (w.leaves ? [w.leaves] : [])).sort()[0];
  const far = !!first && waitOf(at, first) >= LONG_WAIT;
  const late = rides ? [] : isLate(at) ? nightWords(leg) : [];
  const page = pageOf(board, leg);
  const lands = `You land at ${hour} on ${formatDay(at.slice(0, 10), 'weekday')}${landing.others && !landing.picked ? ` with ${landing.flight}` : ''}.`;
  const words = said?.state === 'asking' ? 'Checking what runs at that hour.'
    : !rides ? `Whether trains and buses ${isLate(at) ? 'still ' : ''}run at that hour was not checked.`
    : !rides.length ? `The timetable gives ${board.brief.refuse?.length ? 'nothing you would take' : 'no train or bus'} at that hour. Plan on a taxi or a ride.`
    : far ? `The first ride in the timetable leaves at ${formatLocal(first)}. Until then, plan on a taxi or a ride.`
    : 'At that hour the timetable gives:';
  return (
    <div data-landing={at} className="mt-2.5">
      <h5 className={cn(SMALL_HEAD, 'm-0')}>When you land</h5>
      <p role="status" className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[72ch] text-pretty tabular-nums')}>{lands} {words}</p>
      {rides?.length ? (
        <ul className={cn(BODY, 'm-0 list-none space-y-0.5 p-0 tabular-nums')}>
          {rides.map((w) => (
            <li key={`${w.mode}-${w.name}`} className={WRAP_TEXT}>
              <PlaceName className="font-medium">{w.name}</PlaceName>
              {`: ${[w.leaves ? `leaves at ${formatLocal(w.leaves)}` : null, w.minutes ? formatMinutes(w.minutes) : null, w.stops === undefined ? null : changesText(w.stops), w.runs ? w.runs.charAt(0).toLowerCase() + w.runs.slice(1) : null].filter(Boolean).join(', ')}`}
            </li>
          ))}
        </ul>
      ) : null}
      {rides ? (
        <div className={cn(QUIET, 'flex flex-wrap items-baseline gap-x-2')}>
          <p className={cn(WRAP_TEXT, 'm-0')}>{`From Google Maps${answer?.hour === 'typical' ? `, for the same weekday in another week. The timetable of ${formatDay(at.slice(0, 10))} is not out yet` : ''}. Count in the time to get off and to fetch your bags.`}</p>
          {page ? <Links links={[{ href: page, words: 'Open the route', provider: 'Google Maps' }]} /> : null}
        </div>
      ) : null}
      {late.length ? (
        <ul aria-label="What was read about late hours" className={cn(BODY, 'm-0 list-none space-y-0.5 p-0')}>
          {late.map((l, i) => (
            <li key={i} className={WRAP_TEXT}><PlaceName className="font-medium">{l.name}</PlaceName>: <Fact src={l.src} sources={board.sources} fact={l.text}>{l.text}</Fact></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};
