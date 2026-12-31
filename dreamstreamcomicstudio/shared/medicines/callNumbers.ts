// Which numbers a travel card or a trip page may show for an emergency, and in which order they are trusted: the checked
// list first (emergency.ts), then what a public source gives for the country. A number that came from neither is never
// shown; the words for the local number stand there instead. The server, the cards and the trip pages all ask here. Pure.
import { emergencyFor } from './emergency.js';

export interface CallLine {
  number: string;
  /** Whom it reaches, in words; left out for everybody. */
  for?: string;
}
export interface CallNumbers {
  /** Each number once, with everybody it reaches. */
  list: CallLine[];
  /** The checked list, or the public source that was read. */
  from: 'checked' | 'source';
  /** Something that holds in a part of the country only. */
  note?: string;
}

/** The words where no number is known: whoever reads them can still act on them. */
export const LOCAL_NUMBER = 'your local emergency number';

const once = (lines: readonly CallLine[]): CallLine[] => {
  const list: CallLine[] = [];
  for (const line of lines) {
    const number = line.number.trim();
    if (!number) continue;
    const seen = list.find((l) => l.number === number);
    if (!seen) list.push({ number, ...(line.for ? { for: line.for } : {}) });
    // One that reaches everybody needs no longer list.
    else if (seen.for && line.for) seen.for = `${seen.for}, ${line.for}`;
    else delete seen.for;
  }
  return list;
};

/** Null when neither the list nor the source has a number for the country. */
export const callNumbers = (country: string | undefined, source: readonly CallLine[] = []): CallNumbers | null => {
  const at = emergencyFor(country);
  if (at.number) {
    const lines: CallLine[] = at.reach === 'all'
      ? [{ number: at.number }]
      : [{ number: at.number, for: 'ambulance' }, ...(at.fire ? [{ number: at.fire, for: 'fire' }] : []), ...(at.police ? [{ number: at.police, for: 'police' }] : [])];
    return { list: once(lines), from: 'checked', ...(at.note ? { note: at.note } : {}) };
  }
  const list = once(source);
  return list.length ? { list, from: 'source' } : null;
};

/** "119 (ambulance, fire), 110 (police)" */
export const callWords = (list: readonly CallLine[]): string => list.map((l) => `${l.number}${l.for ? ` (${l.for})` : ''}`).join(', ');
