// What a chat that has never seen this trip is told when something on the board asks it for more: see AboutPage.
import React, { useCallback, useRef } from 'react';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { AboutPage } from './askChat';
import { tripInWords } from './boardFacts';
import type { TripEdits } from './contract';

interface Trip { board: TripBoardData; when: TripWhen; edits: Pick<TripEdits, 'picked'> }

/** Everything on the board that can be picked, by the name it goes by. */
const pickedNames = ({ board: b, edits: { picked } }: Trip): string[] =>
  [...b.legs.flatMap((l) => l.options), ...b.stays, ...b.food, ...b.sights].filter((i) => picked.has(i.key)).map((i) => i.name);

export const AboutTrip: React.FC<Trip & { children: React.ReactNode }> = ({ children, ...trip }) => {
  // Read when something is asked, so moving the dates draws nothing again for it.
  const now = useRef<Trip>(trip);
  now.current = trip;
  const words = useCallback(() => tripInWords(now.current.board, now.current.when, pickedNames(now.current)), []);
  return <AboutPage.Provider value={words}>{children}</AboutPage.Provider>;
};
