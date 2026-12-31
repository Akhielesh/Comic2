// What could not be found, and the best real place to look, on the chosen dates. Said as plainly as what was found.
import React from 'react';
import { TRIP_SECTIONS, type TripSectionKey } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { WRAP_TEXT } from '../studioDesign';
import type { TripSectionProps } from './contract';
import { gapHome, gapLinks, gapsInOrder } from './listModel';
import { BODY, Links, LIST, Section, SMALL_HEAD } from './listParts';

const WORDS: Record<TripSectionKey, string> = {
  climate: 'Weather', flights: 'Flights', ground: 'Getting around', stays: 'Where to stay', food: 'Food', sights: 'Sights',
  calendar: 'Dates and holidays', entry: 'Entry and safety', money: 'Money', news: 'News', photos: 'Photos', days: 'Day plan'
};

export const GapsSection: React.FC<TripSectionProps> = ({ board, view }) => {
  // A gap about one town stands with that town, in its own part of the board.
  const gaps = gapsInOrder(board.gaps.filter((g) => !gapHome(g, board)), TRIP_SECTIONS);
  if (!gaps.length) return null;
  return (
    <Section name="gaps" title="What we could not find" said="Nothing was guessed to fill these. The links open on your dates where the site allows it.">
      <ul className={LIST}>
        {gaps.map((g, i) => (
          <li key={g.key} className="grid gap-x-6 gap-y-0.5 py-2.5 first:pt-0 [@container(min-width:36rem)]:grid-cols-[8.5rem_minmax(0,1fr)]">
            {/* The subject is said once for the lines that share it. */}
            <span className={cn(SMALL_HEAD, 'leading-5')}>{gaps[i - 1]?.section === g.section ? <span className="sr-only">{WORDS[g.section]}</span> : WORDS[g.section]}</span>
            <div className="min-w-0">
              <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[68ch]')}>{g.text}</p>
              <Links links={gapLinks(board.brief, g, view.when)} className="mt-0.5" />
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
};
