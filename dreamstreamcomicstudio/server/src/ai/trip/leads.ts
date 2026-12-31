// The two rules with a number in them that a board can turn into a date: how long before the trip something has to be
// done, and how long the passport has to stay valid. Read only out of a source's own sentence. A sentence that leaves
// anything open ("six months validity", from when?) gives nothing, and the words are still on the board.

import type { TripLead, TripNote } from '../../../../shared/trip/types.js';

const WORDS = ['a', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const N = `(\\d{1,3}|an?|${WORDS.slice(1).join('|')})`;
const value = (w: string): number => (/^\d/.test(w) ? Number(w) : /^an?$/i.test(w) ? 1 : WORDS.indexOf(w.toLowerCase()));

const LEAD = new RegExp(
  `\\b${N}(?:\\s*(?:to|or|-|\u2013)\\s*${N})?[\\s-]+(hour|day|week|month)s?(?:['\u2019]s?)?\\s+(?:ahead\\b|in advance\\b|beforehand\\b|early\\b|earlier\\b|prior\\b|before\\s+(?!that\\b)(?:you(?:r)?|the|travel\\w*|depart\\w*|arriv\\w*|flying|leaving|visiting|entry|a |each|any)?)`,
  'gi'
);
/** "Within three days before arrival" is how early it may be done, not how late. */
const NOT_LATE = /\b(?:within|up to|no more than|not more than|no earlier than|not earlier than|less than|at most|maximum(?: of)?|issued|taken|until|only)\s+(?:the\s+)?(?:last\s+)?$/i;

/** "Two to three weeks ahead" is three weeks. Null when the words name no time. */
export const leadIn = (text: string): TripLead | null => {
  let best: { lead: TripLead; days: number } | null = null;
  for (const m of text.matchAll(LEAD)) {
    if (NOT_LATE.test(text.slice(Math.max(0, m.index - 24), m.index))) continue;
    let n = Math.max(value(m[1]), m[2] ? value(m[2]) : 0);
    let unit = m[3].toLowerCase() as TripLead['unit'] | 'hour';
    // An hour's notice belongs to the day itself; 48 and 72 hours are days.
    if (unit === 'hour') {
      if (n < 24) continue;
      [n, unit] = [Math.ceil(n / 24), 'day'];
    }
    const days = n * { day: 1, week: 7, month: 30 }[unit];
    if (n > 0 && days <= 400 && (!best || days > best.days)) best = { lead: { n, unit }, days };
  }
  return best?.lead ?? null;
};

const LENGTH = new RegExp(`\\b${N}(?:\\s*\\(\\s*\\w+\\s*\\))?[\\s-]+(month|day)s?(?:['\u2019])?\\b([^.;]*)`, 'gi');
const FROM_ARRIVAL = /\b(?:from|after|beyond|past|following|on|at|of)\b[^.;]{0,40}\b(?:arriv\w*|entry|enter\w*)\b/i;
const FROM_LEAVING = /\b(?:from|after|beyond|past|following|longer than)\b[^.;]{0,50}\b(?:depart\w*|leav\w*|stay\w*|return\w*|exit\w*|trip|visit)\b/i;
const WHOLE_STAY = /\b(?:for|throughout|during|covers?)\b(?: at least)?(?: the)?(?: (?:entire|whole|full|proposed|planned|intended))?(?: (?:duration|length|period) of)?(?: (?:your|the|their))?(?: (?:entire|whole|full|proposed|planned|intended))? (?:stay|visit|trip)\b/i;

/** "Valid for at least six months after you arrive" is 6 months from arrival. */
export const validityIn = (text: string): NonNullable<TripNote['validity']> | null => {
  for (const sentence of text.split(/(?<=[.;!?])\s+/)) {
    if (!/\bpassports?\b/i.test(text) || !/\b(?:valid\w*|expir\w*|remaining)\b/i.test(sentence)) continue;
    for (const m of sentence.matchAll(LENGTH)) {
      const n = value(m[1]);
      const months = m[2].toLowerCase() === 'month' ? n : n % 30 === 0 ? n / 30 : 0;
      if (!(months > 0 && months <= 12)) continue;
      const rest = m[3];
      const [a, d] = [FROM_ARRIVAL.exec(rest), FROM_LEAVING.exec(rest)];
      // Whichever is named first after the figure is what it is counted from.
      if (a || d) return { months, from: a && (!d || a.index + a[0].length <= d.index + d[0].length) ? 'arrival' : 'departure' };
    }
    if (!/\bmonths?\b/i.test(sentence) && WHOLE_STAY.test(sentence)) return { months: 0, from: 'departure' };
  }
  return null;
};

/** What a note says in figures, to stand beside its words. */
export const ruleIn = (topic: TripNote['topic'], text: string): Pick<TripNote, 'lead' | 'validity'> => {
  const lead = topic === 'advice' || topic === 'law' ? null : leadIn(text);
  const validity = topic === 'passport' || topic === 'visa' ? validityIn(text) : null;
  return { ...(lead ? { lead } : {}), ...(validity ? { validity } : {}) };
};
