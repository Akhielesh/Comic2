// What a paste or a file is, and the reader for it. Everything runs on the device: no request is made from here.
import type { DatasetKind } from '../data/types.js';
import { looksLikeBank, readBank } from './bank.js';
import { datesIn, dueWords, eventSpread, readIcs, readItinerary, readSyllabus, studyFromIcs, tripFromIcs } from './calendar.js';
import { looksLikeRecipe, readRecipe } from './recipe.js';
import { looksLikeDeck, looksLikeHoldings, looksLikeList, readDeck, readHoldings, readList } from './tables.js';
import type { ImportFormat, ImportResult, ReadContext } from './types.js';

export interface Guess { kind: DatasetKind; format: ImportFormat; confidence: number }

const TRAVEL = /\b(flight|hotel|check[- ]?in|check[- ]?out|boarding|airport|airlines?|airways|itinerary|terminal|departs?|arrives?|airbnb|hostel|reservation|train|day \d+)\b/gi;

/** Best guess first. An empty list means nothing here is recognisable. */
export const detect = (text: string, today: string): Guess[] => {
  const t = text.trim();
  if (!t) return [];
  const out: Guess[] = [];
  const add = (kind: DatasetKind, format: ImportFormat, confidence: number) => { if (confidence > 0) out.push({ kind, format, confidence }); };
  if (/BEGIN:VCALENDAR|BEGIN:VEVENT/i.test(t)) {
    const events = readIcs(t);
    if (!events.length) return [];
    const words = events.map((e) => e.title).join('\n');
    const travel = (events.map((e) => e.text).join('\n').match(TRAVEL) ?? []).length;
    const due = dueWords(words);
    const trip = travel > due || (!due && eventSpread(events) <= 30 && events.some((e) => e.endDate));
    add('trip', 'calendar', trip ? 0.95 : 0.4);
    add('study', 'calendar', trip ? 0.4 : 0.95);
    return out.sort((a, b) => b.confidence - a.confidence);
  }
  add('holdings', 'broker', looksLikeHoldings(t));
  if (!out.length) add('ledger', 'bank', looksLikeBank(t));
  add('kitchen', 'recipe', looksLikeRecipe(t));
  add('study', 'deck', out.some((g) => g.confidence > 0.6) ? 0 : looksLikeDeck(t));
  const { count, spread } = datesIn(t, today);
  if (count && !out.some((g) => g.confidence >= 0.95)) {
    const travel = (t.match(TRAVEL) ?? []).length;
    const due = dueWords(t);
    const trip = travel >= due && (travel > 0 || spread <= 21);
    const sure = Math.min(0.9, 0.5 + 0.08 * Math.max(travel, due) + 0.03 * count);
    // One date in a sentence is not a plan.
    const top = travel + due > 0 || count > 1 ? sure : 0.3;
    add('trip', 'dated', trip ? top : 0.3);
    add('study', 'dated', trip ? 0.3 : top);
  }
  const list = looksLikeList(t);
  add('pad', 'list', list);
  return out.sort((a, b) => b.confidence - a.confidence);
};

/** Read the text as one kind of data. Null when nothing in it fits, so the sheet can say so. */
export const readAs = (kind: DatasetKind, text: string, ctx: ReadContext, o: { fileName?: string; format?: ImportFormat; sourceUrl?: string } = {}): ImportResult | null => {
  const wrap = (r: unknown) => (r ?? null) as ImportResult | null;
  if (/BEGIN:VEVENT/i.test(text)) {
    const events = readIcs(text);
    if (!events.length) return null;
    if (kind === 'trip') return wrap(tripFromIcs(events, ctx));
    if (kind === 'study') return wrap(studyFromIcs(events, ctx));
    return null;
  }
  switch (kind) {
    case 'ledger': return wrap(readBank(text, ctx));
    case 'holdings': return wrap(readHoldings(text, ctx));
    case 'kitchen': return wrap(o.format === 'list' ? readList('kitchen', text, ctx) : readRecipe(text, ctx, o.sourceUrl) ?? (looksLikeList(text) > 0.3 ? readList('kitchen', text, ctx) : null));
    case 'trip': return wrap(o.format === 'list' ? readList('trip', text, ctx) : readItinerary(text, ctx) ?? (looksLikeList(text) > 0.3 ? readList('trip', text, ctx) : null));
    case 'study': {
      if (o.format === 'deck' || (!o.format && looksLikeDeck(text) >= 0.8)) return wrap(readDeck(text, ctx, o.fileName) ?? readSyllabus(text, ctx));
      return wrap(readSyllabus(text, ctx) ?? readDeck(text, ctx, o.fileName));
    }
    case 'pad': return wrap(readList('pad', text, ctx));
    default: return null;
  }
};
