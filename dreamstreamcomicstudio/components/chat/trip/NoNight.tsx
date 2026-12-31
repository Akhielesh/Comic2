// A town that has no night of its own on the chosen dates: why, and the length of trip that gives it one, in one press.
// It happens when somebody lands the day after they leave and moves on at once, and when a trip has fewer nights than towns.
import React from 'react';
import type { TripBrief, TripWhen } from '../../../shared/trip/types';
import { bedWhen, clampWhen, endOf, nightless, nightsUntil, stopWhen, tooShortFor, type TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { WRAP_TEXT } from '../studioDesign';
import { formatDay } from './format';
import { BODY, TextButton } from './listParts';
import { inWords } from './priceModel';
import { nightsWords } from './railModel';

/** Why the town has no night, in a sentence. Null when it has one, or when the plan itself only passes through it. */
export const noNightWords = (brief: Pick<TripBrief, 'stops'>, placeKey: string, when: TripWhen): string | null => {
  // Who lands before dawn sleeps there: that night has a room (bedWhen).
  const why = nightless(brief, placeKey, bedWhen(when));
  const name = brief.stops.find((s) => s.key === placeKey)?.name;
  if (why === 'short') return `The trip is too short for ${name}.`;
  if (why !== 'lands') return null;
  const day = stopWhen(brief, placeKey, when).start;
  return `You land in ${name} on ${formatDay(day, 'weekday')} and ${day === endOf(when) ? 'go home' : 'move on'} that day, so there is no night there.`;
};

/** The shortest trip on which all of these towns have a night, when it still fits the window. */
const MakeLonger: React.FC<{ brief: TripBrief; placeKeys: readonly string[]; when: TripWhen; onWhen?(when: TripWhen): void }> = ({ brief, placeKeys, when, onWhen }) => {
  const nights = onWhen ? nightsUntil(brief, placeKeys, bedWhen(when)) : null;
  if (!nights) return null;
  const next = clampWhen(brief, { start: when.start, nights });
  if (endOf(next) > brief.windowTo) return null;
  return <TextButton onClick={() => onWhen!(next)}>{`Make it ${nightsWords(nights)}${next.start === when.start ? '' : `, from ${formatDay(next.start)}`}`}</TextButton>;
};

const LINE = cn(BODY, 'flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 tabular-nums');

/** In a list, under the name of the town. */
export const NoNight: React.FC<{ brief: TripBrief; placeKey: string; view: Pick<TripView, 'when'>; onWhen?(when: TripWhen): void }> = ({ brief, placeKey, view, onWhen }) => {
  const words = noNightWords(brief, placeKey, view.when);
  if (!words) return null;
  return (
    <div data-no-night={placeKey} className={cn(LINE, 'mt-0.5')}>
      <span className={cn(WRAP_TEXT, 'min-w-0')}>{words}</span>
      <MakeLonger brief={brief} placeKeys={[placeKey]} when={view.when} onWhen={onWhen} />
    </div>
  );
};

/** Under the slider: every town without a night, in one line for the whole board. */
export const TripTooShort: React.FC<{ brief: TripBrief; view: Pick<TripView, 'when'>; onWhen(when: TripWhen): void; className?: string }> = ({ brief, view, onWhen, className }) => {
  const { when } = view;
  const short = tooShortFor(brief, when);
  const landed = brief.stops.filter((s) => nightless(brief, s.key, bedWhen(when)) === 'lands');
  // The press helps every town without a night, also the one the sentence does not name.
  const towns = [...short, ...landed];
  if (!towns.length) return null;
  const words = short.length
    ? `${nightsWords(when.nights)} ${when.nights === 1 ? 'is' : 'are'} too few for ${brief.stops.length} towns. There is no night left for ${inWords(short.map((s) => s.name))}.`
    : noNightWords(brief, landed[0].key, when);
  return (
    <div data-trip-short="" className={cn(LINE, className)}>
      <span className={cn(WRAP_TEXT, 'min-w-0')}>{words}</span>
      <MakeLonger brief={brief} placeKeys={towns.map((s) => s.key)} when={when} onWhen={onWhen} />
    </div>
  );
};
