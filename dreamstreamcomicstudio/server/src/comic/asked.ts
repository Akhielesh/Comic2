// What the Director already asked in this comic, read from the conversation the doc already stores: every question, and
// how it ended (shared/comic/questions.ts). Two uses, both pure:
//   - askedBeforeLine: one line of the DOC SUMMARY, so the model knows what is settled;
//   - repeatAskRefusal: ask_user's own guard. The same question again, also in other words, is refused with what the
//     person said the first time, unless their message brings it up.
// The three questions only the creator can answer (MUST_ASK) never come here: each belongs to this turn's own photo,
// edit or line.

import type { Card, ComicDoc, Msg } from '../../../shared/comic/doc.js';
import { isAskingOptions, questionRule } from '../../../shared/comic/questions.js';

export interface AskedQuestion {
  question: string;
  labels: string[];
  /** What they chose or typed; [] when they said "Not now" or moved on. */
  answered: string[];
  /** They said "Not now". */
  declined: boolean;
  /** It is the last thing the Director said: their message now may be the answer, in their own words. */
  current: boolean;
}

const clean = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const clip = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

/** The Director's questions, newest first (at most `max`). */
export function askedQuestions(doc: ComicDoc, max = 24): AskedQuestion[] {
  const conv: Msg[] = Array.isArray(doc.conversation) ? doc.conversation : [];
  const over = questionRule(doc);
  const out: AskedQuestion[] = [];
  let theirs = 0;
  for (let i = conv.length - 1; i >= 0 && out.length < max; i -= 1) {
    const m = conv[i];
    if (m?.role === 'user') {
      theirs += 1;
      continue;
    }
    const cards: Card[] = Array.isArray(m?.cards) ? m.cards : [];
    for (let j = cards.length - 1; j >= 0 && out.length < max; j -= 1) {
      const card = cards[j];
      const question = isAskingOptions(card) ? clean(card.question) : '';
      if (!isAskingOptions(card) || !question) continue;
      const picks = Array.isArray(card.answered) ? card.answered.filter((a): a is string => typeof a === 'string' && !!a) : [];
      out.push({
        question,
        labels: card.choices.map((c) => clean(c?.label)).filter(Boolean),
        answered: picks.map((id) => clean(card.choices.find((c) => c?.id === id)?.label) || clean(id)),
        declined: !picks.length && over(i, j, card) === 'not_now',
        current: theirs <= 1
      });
    }
  }
  return out;
}

// ── The same question, in other words ────────────────────────────────────────

const STOP = new Set(
  'a an and are as at be been but by can could do does for from go got had has have how i if in into is it its just let like long make many may me more much my need next no not now of ok on one or our out please s shall should so some t than that the their them then there these they this to up us use want was we what when where which while who why will with would yes you your'.split(' ')
);
const stem = (w: string): string => {
  if (w.length <= 3 || /^\d+$/.test(w)) return w;
  const cut = w.replace(/(?:ing|ed|es|s)$/u, '');
  return (cut.length >= 3 ? cut : w).replace(/e$/u, '');
};
/** Words nearly every question about a comic says: they never make two questions the same, nor raise one, on their own. */
const COMMON = new Set(['page', 'panel', 'comic', 'book', 'story', 'cover'].map(stem));
/** The words that carry a question's meaning. "re-plan" and "plan" are one word. */
const wordsOf = (text: string): Set<string> =>
  new Set(
    clean(text)
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/\bre-?(?=(?:plan|draw|do|write|design|size|order)\b)/g, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w && !STOP.has(w))
      .map(stem)
  );
const weigh = (w: string): number => (COMMON.has(w) || /^\d+$/.test(w) ? 0.5 : 1);
const weightOf = (words: Iterable<string>): number => [...words].reduce((n, w) => n + weigh(w), 0);
const shared = (a: Set<string>, b: Set<string>): string[] => [...a].filter((w) => b.has(w));
/** Share of the shorter one's meaning that the other also says (0 to 1). */
const contained = (a: Set<string>, b: Set<string>): number => {
  const least = Math.min(weightOf(a), weightOf(b));
  return least ? weightOf(shared(a, b)) / least : 0;
};

/** Two questions ask the same thing: the same words, most of the same words, or the same choices about the same thing. */
export function sameQuestion(a: { question: string; labels: readonly string[] }, b: { question: string; labels: readonly string[] }): boolean {
  const qa = wordsOf(a.question);
  const qb = wordsOf(b.question);
  if (qa.size && qa.size === qb.size && shared(qa, qb).length === qa.size) return true;
  if (!shared(qa, qb).length) return false;
  // "Which style for the cover?" and "Which style for the pages?" are two questions.
  const thing = (q: Set<string>) => new Set([...q].filter((w) => COMMON.has(w)));
  const elsewhere = thing(qa).size > 0 && thing(qb).size > 0 && !shared(thing(qa), thing(qb)).length;
  const meaning = !elsewhere && shared(qa, qb).some((w) => weigh(w) === 1);
  if (meaning && (2 * weightOf(shared(qa, qb))) / (weightOf(qa) + weightOf(qb)) >= 0.65) return true;
  const low = (l: readonly string[]) => new Set(l.map((x) => clean(x).toLowerCase()).filter((x) => x && !/^(?:yes|no|not now|keep (?:it|going))\b/.test(x)));
  const la = low(a.labels);
  const lb = low(b.labels);
  const same = [...la].filter((x) => lb.has(x)).length;
  if (same >= 2 && same >= Math.min(la.size, lb.size)) return true;
  // A long question asked shorter: half of what it says, and half of what the two cards say with their choices.
  const wa = new Set([...qa, ...wordsOf(a.labels.join(' '))]);
  const wb = new Set([...qb, ...wordsOf(b.labels.join(' '))]);
  return meaning && Math.min(weightOf(qa), weightOf(qb)) >= 2.5 && contained(qa, qb) >= 0.5 && contained(wa, wb) >= 0.5;
}

/** Their message brings the topic up: it says a word that carries the question's meaning, or a number in it. */
const raises = (userText: string, asked: AskedQuestion): boolean => {
  const said = wordsOf(userText);
  const about = new Set([...wordsOf(asked.question), ...wordsOf(asked.labels.join(' '))]);
  return shared(said, about).some((w) => !COMMON.has(w));
};
/** They answered the question with one of their own ("what's the difference?"): it may be put again, more clearly. */
const asksBack = (userText: string): boolean => /\?\s*$/.test(userText.trim()) && userText.trim().length <= 160;

const howItEnded = (a: AskedQuestion): string => (a.answered.length ? `they chose ${a.answered.map((x) => `"${clip(x, 60)}"`).join(', ')}` : a.declined ? 'they said not now' : 'they moved on without answering');

/** ask_user's refusal for a question this comic was already asked, or undefined when it may be asked. */
export function repeatAskRefusal(doc: ComicDoc, question: string, labels: readonly string[], userText: string): string | undefined {
  const before = askedQuestions(doc).find((a) => sameQuestion(a, { question, labels }));
  if (!before || raises(userText, before) || (before.current && asksBack(userText))) return undefined;
  const then = before.answered.length ? 'Go by that answer' : 'Take the choice that costs nothing and can be undone, or leave it as it is';
  return `You already asked "${clip(before.question, 140)}" and ${howItEnded(before)}. Never ask it again in this comic, in any words. ${then}, and carry on.`;
}

/** Questions the summary line names, and how much of each. */
const LINE_MAX = 4;
const LINE_QUESTION_CHARS = 90;

/** The DOC SUMMARY's line of settled questions ('' when none). The last one is in the history as asked, so it waits. */
export function askedBeforeLine(doc: ComicDoc): string {
  const settled = askedQuestions(doc, LINE_MAX + 2).filter((a) => a.answered.length || !a.current);
  if (!settled.length) return '';
  return `ASKED BEFORE (settled; never ask again, in any words, unless they bring it up): ${settled
    .slice(0, LINE_MAX)
    .map((a) => `"${clip(a.question, LINE_QUESTION_CHARS)}" ${howItEnded(a)}`)
    .join('; ')}`;
}
