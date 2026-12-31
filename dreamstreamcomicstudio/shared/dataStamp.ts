// One "where from, how fresh" line for figures that are shown together. The server writes it into a card's data and the
// card works it out again for whatever it lists, so both say the same thing.

import type { DataStamp, StampTiming } from '../apiTypes.js';

const WORST_FIRST: StampTiming[] = ['kept', 'delayed', 'close', 'daily', 'live'];

/**
 * One stamp for figures read together: every source by name, the oldest time, and the least fresh state among them, so
 * a card with one old price never says "live".
 */
export const stampTogether = (stamps: (DataStamp | undefined)[]): DataStamp | undefined => {
  const all = stamps.filter((s): s is DataStamp => s !== undefined);
  if (all.length < 2) return all[0];
  const sources = [...new Set(all.map((s) => s.source))];
  const timing = WORST_FIRST.find((t) => all.some((s) => s.timing === t));
  const same = all.filter((s) => s.timing === timing);
  const oldest = [...same].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))[0];
  const late = Math.max(...same.map((s) => s.delayMin ?? 0));
  const notes = [...new Set(all.flatMap((s) => (s.note ? [s.note] : [])))];
  return {
    source: sources.length > 2 ? `${sources.slice(0, -1).join(', ')} and ${sources.at(-1)}` : sources.join(' and '),
    ...(sources.length === 1 && all[0].url && new Set(all.map((s) => s.url)).size === 1 ? { url: all[0].url } : {}),
    ...(oldest?.at ? { at: oldest.at } : {}),
    ...(timing ? { timing } : {}),
    ...(late ? { delayMin: late } : {}),
    ...(notes.length === 1 && all.every((s) => s.note === notes[0]) ? { note: notes[0] } : {})
  };
};
