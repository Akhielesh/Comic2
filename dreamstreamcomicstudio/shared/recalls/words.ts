// What a recall check says in one sentence. The card, the board's summary and the model's own text all read these, so
// none of them can call an unanswered source "no recalls".

import type { RecallAnswer, RecallKind, RecallSourceCheck, RecallStrength } from '../../apiTypes.js';
import { countByStrength, thingName } from './match.js';
import { RECALL_SOURCES } from './sources.js';

export const listOf = (items: readonly string[], join = 'and'): string =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${join} ${items[items.length - 1]}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "14 Mar 2024", or the year when no more is known. The same words everywhere, so a day is never read as a month. */
export const dayWords = (date: string | undefined): string => {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(date ?? '');
  if (!m) return '';
  const month = m[2] ? MONTHS[Number(m[2]) - 1] : '';
  return [m[3] ? String(Number(m[3])) : '', month, m[1]].filter(Boolean).join(' ');
};

/** The first sentences of a notice's own words, whole ones, up to `max` characters. The first is kept however long it is. */
export const opening = (text: string, max: number): string => {
  let out = '';
  for (const sentence of text.trim().match(/[\s\S]+?[.!?](?=\s|$)|[\s\S]+$/g) ?? []) {
    // "The U.S." is no sentence: something that short takes the next piece with it.
    if (out.length >= 25 && out.length + sentence.length > max) break;
    out += sentence;
  }
  return out;
};

export const missedChecks = (answer: Pick<RecallAnswer, 'checks'>): RecallSourceCheck[] => answer.checks.filter((c) => c.state === 'missed');
/** Asked and answered only in part: what was found holds, and "nothing" proves nothing. */
export const partChecks = (answer: Pick<RecallAnswer, 'checks'>): RecallSourceCheck[] => answer.checks.filter((c) => c.state === 'part');
const names = (checks: readonly RecallSourceCheck[]): string => listOf(checks.map((c) => RECALL_SOURCES[c.source].covers));

/** Where a check stands. 'unsure': something that should have been asked did not answer, or not whole, and nothing close was found. */
export type AnswerState = 'match' | 'close' | 'ask' | 'unsure' | 'similar' | 'none';
export const answerState = (a: RecallAnswer, notices = a.notices): AnswerState => {
  const n = countByStrength(notices);
  if (n.exact) return 'match';
  if (n.brand) return 'close';
  if (a.checks.some((c) => c.state === 'ask')) return 'ask';
  // Without a brand, a list of the same kind of thing is the answer; what did not answer is said beside it.
  const browsing = n.similar > 0 && !a.thing.brand;
  if (!browsing && (!a.checks.length || missedChecks(a).length || partChecks(a).length)) return 'unsure';
  return n.similar ? 'similar' : 'none';
};

/** A state in two or three words, for a row in a list. */
export const STATE_WORDS: Record<AnswerState, string> = {
  match: 'Recalled',
  close: 'May be recalled',
  ask: 'Needs a detail',
  unsure: 'Not checked',
  similar: 'No match found',
  none: 'No match found'
};
export const STRENGTH_WORDS: Record<RecallStrength, string> = { exact: 'Matches yours', brand: 'Same brand and kind', similar: 'Only similar' };
/** A car's recalls are listed by model and year, and often only some of those cars are in them: never "yours is". */
export const stateName = (state: AnswerState, kind?: RecallKind): string => (kind === 'vehicle' && state === 'match' ? 'Has recalls' : STATE_WORDS[state]);
export const strengthName = (strength: RecallStrength, kind?: RecallKind): string => (kind === 'vehicle' && strength === 'exact' ? 'For this model and year' : STRENGTH_WORDS[strength]);

/** The most useful sentence about one thing. `notices`: what is left after the person's own marks and filters. */
export const answerSentence = (a: RecallAnswer, notices = a.notices, since?: string): string => {
  const name = thingName(a.thing);
  const total = notices === a.notices ? a.found : countByStrength(notices);
  const from = since ? ` since ${dayWords(since)}` : '';
  const one = (n: number) => `${n} recall${n === 1 ? '' : 's'}`;
  switch (answerState(a, notices)) {
    case 'match':
      if (a.kind === 'vehicle') return `${one(total.exact)} listed for the ${name}${from}.`;
      return `${one(total.exact)} ${total.exact === 1 ? 'names' : 'name'} your ${name}${from}.`;
    case 'close':
      return `${one(total.brand)} for the same brand and kind as your ${name}${from}. Check if yours is included.`;
    case 'ask':
      return a.kind === 'vehicle' && !a.thing.year ? `Which year is the ${name}? Recalls are listed by model year.` : `No vehicle is listed as ${name}. Pick yours from the official names.`;
    case 'unsure': {
      const missed = missedChecks(a);
      if (!a.checks.length) return `No official list here covers ${name}.`;
      if (!missed.length) return `${name} could not be checked fully: ${names(partChecks(a))} answered only in part. Nothing was found in what came.`;
      if (missed.length === a.checks.length) return `Could not check ${name} just now: ${names(missed)} did not answer.`;
      return `Only part of the check worked for ${name}: ${names(missed)} did not answer.`;
    }
    case 'similar':
      return a.thing.brand
        ? `No recall names ${name}${from}. ${total.similar === 1 ? 'One is' : `${total.similar} are`} for something similar.`
        : `${total.similar} ${name} recall${total.similar === 1 ? '' : 's'}${from}. Add the brand to see if yours is one.`;
    default:
      return `No recall found for ${name}${from}.`;
  }
};

/** The most useful sentence about several things. */
export const answersSentence = (states: readonly { name: string; state: AnswerState }[]): string => {
  const of = (...want: AnswerState[]) => states.filter((s) => want.includes(s.state)).map((s) => s.name);
  const few = (all: string[]) => (all.length > 2 ? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more` : listOf(all));
  const [match, close, open] = [of('match'), of('close'), of('unsure', 'ask')];
  const checked = states.length - open.length;
  const lead = `${checked} thing${checked === 1 ? '' : 's'} checked.`;
  const parts = [
    checked ? lead : '',
    match.length ? `Recalls found for ${few(match)}.` : '',
    close.length ? `${close.length} to look at: ${few(close)}.` : '',
    checked && !match.length && !close.length ? 'No match found.' : '',
    open.length ? `${open.length} could not be checked: ${few(open)}.` : ''
  ];
  return parts.filter(Boolean).join(' ');
};

/** The same without the names, for above a list that has them. */
export const tallySentence = (states: readonly AnswerState[]): string => {
  const of = (...want: AnswerState[]) => states.filter((s) => want.includes(s)).length;
  const [match, close, open] = [of('match'), of('close'), of('unsure', 'ask')];
  const checked = states.length - open;
  const lead = match
    ? `${match} of ${states.length} things ${match === 1 ? 'has' : 'have'} a recall${close ? `, and ${close} may have one` : ''}.`
    : close
      ? `${close} of ${states.length} things may have a recall.`
      : checked ? `No match found for ${open ? `the ${checked === 1 ? 'one thing' : `${checked} things`} checked` : `any of the ${checked} things`}.` : '';
  return [lead, open ? `${open} could not be checked.` : ''].filter(Boolean).join(' ');
};

/** What a check covered, and what it does not prove. Under every result. */
export const coverageSentence = (a: Pick<RecallAnswer, 'checks'>): string => {
  const asked = a.checks.filter((c) => c.state === 'ok' || c.state === 'part');
  if (!asked.length) return 'Nothing was checked, so this says nothing about whether it is safe.';
  return `Covers ${listOf(asked.map((c) => `${RECALL_SOURCES[c.source].covers}${c.from ? ` since ${dayWords(c.from)}` : ''}`))}. No match does not prove a thing is safe.`;
};
