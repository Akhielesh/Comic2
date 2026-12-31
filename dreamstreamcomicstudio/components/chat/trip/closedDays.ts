// What is shut while somebody is in its town: the reason to swap two days before going.
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { hoursOn } from './hours';
import { daysAt, visitsOf } from './listModel';

export interface ClosedDay { day: string; items: { key: string; name: string; src: string[] }[] }
/** What is shut on the days somebody is in its town, day by day. Only hours that can be read count, sights first. */
export const closedDays = (board: Pick<TripBoardData, 'brief' | 'events' | 'sights' | 'food'>, when: TripWhen, hidden: ReadonlySet<string> = new Set()): ClosedDay[] => {
  const out = new Map<string, ClosedDay['items']>();
  for (const item of [...board.sights, ...board.food]) {
    if (hidden.has(item.key)) continue;
    const shut = new Set(visitsOf(board.brief, item.placeKey).flatMap((v) => {
      const there = daysAt(board.brief, v.key, when);
      return (there && hoursOn(item.hours, there, board, item.placeKey)?.closed.map((d) => d.day)) ?? [];
    }));
    for (const day of shut) out.set(day, [...(out.get(day) ?? []), { key: item.key, name: item.name, src: item.src }]);
  }
  return [...out].map(([day, items]) => ({ day, items })).sort((a, b) => a.day.localeCompare(b.day));
};
