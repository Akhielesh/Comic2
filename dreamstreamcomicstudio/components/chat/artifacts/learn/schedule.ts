import type { Flashcard } from '../../../../apiTypes';
import type { CardMemory, DeckProgress } from '../../../../services/studyProgress';

// When a card comes back. The well-known SM-2 family of spaced repetition: a right answer puts a card away for a day,
// then for a growing number of days; a wrong one brings it back in ten minutes and it starts again. A day ends at four in
// the morning where the person is: "tomorrow" is after a night's sleep, not this time tomorrow and not at midnight.

export type Grade = 'again' | 'hard' | 'good' | 'easy';
export const GRADES: readonly Grade[] = ['again', 'hard', 'good', 'easy'];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DAY_ENDS = 4;
const SOON = 10 * MINUTE;
const LONGEST = 365;
/** New cards brought in on one day: more than this and the reviews pile up a week later. */
export const NEW_A_DAY = 20;
/** Put away for this long, a card counts as well known. */
export const WELL_KNOWN = 21;

/** The start of the day a moment belongs to, `add` days on, in the person's own time. */
export const dayStart = (at: number, add = 0): number => {
  const d = new Date(at - DAY_ENDS * HOUR);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, DAY_ENDS).getTime();
};
export const dayKey = (at: number): string => {
  const d = new Date(at - DAY_ENDS * HOUR);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Whole days from today: 0 today, 1 tomorrow. */
export const daysUntil = (at: number, now: number): number => Math.round((dayStart(at) - dayStart(now)) / DAY);

/** What is remembered of a card after an answer. */
export const answered = (m: CardMemory | undefined, grade: Grade, now: number): CardMemory => {
  const was = m ?? { due: now, every: 0, ease: 2.5, seen: 0, missed: 0, first: now, last: now };
  const base = { ...was, seen: was.seen + 1, last: now };
  if (grade === 'again') return { ...base, every: 0, ease: Math.max(1.3, was.ease - 0.2), missed: was.missed + 1, due: now + SOON };
  const put = (days: number, ease = was.ease): CardMemory => {
    const every = Math.min(LONGEST, Math.max(1, Math.round(days)));
    return { ...base, every, ease, due: dayStart(now, every) };
  };
  if (was.every === 0) {
    if (grade === 'hard') return { ...base, every: 0, due: now + HOUR };
    return grade === 'good' ? put(1) : put(4, was.ease + 0.15);
  }
  // Still known after more days than planned: that much longer it lasts.
  const lasted = Math.max(was.every, daysUntil(now, was.last));
  if (grade === 'hard') return put(Math.max(was.every + 1, was.every * 1.2), Math.max(1.3, was.ease - 0.15));
  const good = Math.max(was.every + 1, lasted * was.ease);
  return grade === 'good' ? put(good) : put(Math.max(good + 1, good * 1.3), was.ease + 0.15);
};

/** "in 10 min", "in 1 hour", "tomorrow", "in 4 days", "on Mar 12". */
export const whenBack = (due: number, now: number): string => {
  const days = daysUntil(due, now);
  if (due <= now) return 'now';
  // One that is still being learned comes back after minutes, whatever the day.
  if (days <= 0 || (due !== dayStart(due) && due - now < 2 * HOUR)) {
    const min = Math.max(1, Math.round((due - now) / MINUTE));
    return min < 60 ? `in ${min} min` : `in ${Math.round(min / 60)} hour${Math.round(min / 60) === 1 ? '' : 's'}`;
  }
  if (days === 1) return 'tomorrow';
  if (days < 28) return `in ${days} days`;
  return `on ${new Date(due).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(days > 330 ? { year: 'numeric' } : {}) })}`;
};

/** Which side is asked. `both` asks each card from both sides, on two memories. */
export type Side = 'front' | 'back' | 'both';
export interface Ask {
  /** What its memory is kept under. */
  key: string;
  index: number;
  back: boolean;
}
export const asksOf = (count: number, side: Side): Ask[] => {
  const one = (back: boolean) => Array.from({ length: count }, (_, index) => ({ key: `${index}${back ? 'b' : ''}`, index, back }));
  return side === 'both' ? [...one(false), ...one(true)] : one(side === 'back');
};

export interface Plan {
  /** To ask now: the ones due (the longest wait first), then new ones. */
  now: Ask[];
  due: number;
  fresh: number;
  /** New ones that wait for another day. */
  later: number;
  /** When the next one comes back, if any is put away. */
  next: number | null;
}
export const planOf = (asks: readonly Ask[], memory: Readonly<Record<string, CardMemory>>, now: number): Plan => {
  const seen = asks.filter((a) => memory[a.key]);
  const due = seen.filter((a) => memory[a.key].due <= now).sort((a, b) => memory[a.key].due - memory[b.key].due);
  const fresh = asks.filter((a) => !memory[a.key]);
  const today = seen.filter((a) => memory[a.key].first >= dayStart(now)).length;
  const room = Math.max(0, NEW_A_DAY - today);
  const waiting = seen.filter((a) => memory[a.key].due > now).map((a) => memory[a.key].due);
  return { now: [...due, ...fresh.slice(0, room)], due: due.length, fresh: Math.min(fresh.length, room), later: Math.max(0, fresh.length - room), next: waiting.length ? Math.min(...waiting) : null };
};

/** Progress kept before cards had dates: a known one was put away for a day, one to go over is due. */
export const memoryOf = (p: DeckProgress | null): Record<string, CardMemory> => {
  if (!p) return {};
  if (p.cards) return p.cards;
  const at = p.updatedAt || Date.now();
  const from = (every: number, due: number, missed: number): CardMemory => ({ due, every, ease: 2.5, seen: 1, missed, first: at, last: at });
  return Object.fromEntries([...p.known.map((i) => [String(i), from(1, dayStart(at, 1), 0)] as const), ...p.review.map((i) => [String(i), from(0, at, 1)] as const)]);
};

export interface Levels {
  fresh: number;
  learning: number;
  known: number;
  well: number;
}
export const levelsOf = (asks: readonly Ask[], memory: Readonly<Record<string, CardMemory>>): Levels => {
  const out: Levels = { fresh: 0, learning: 0, known: 0, well: 0 };
  for (const a of asks) {
    const m = memory[a.key];
    out[!m ? 'fresh' : m.every === 0 ? 'learning' : m.every >= WELL_KNOWN ? 'well' : 'known'] += 1;
  }
  return out;
};

const strip = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '');
const plain = (s: string): string =>
  s.toLowerCase().replace(/[’‘]/g, "'").replace(/[¿?¡!.,;:"“”]/g, ' ').replace(/\s+/g, ' ').trim();
/** What counts as the answer: the whole side, each part between commas or slashes, all without what is in brackets. */
const accepted = (side: string, also: readonly string[]): string[] => {
  const bare = side.replace(/\([^)]*\)/g, ' ');
  return [...new Set([side, bare, ...bare.split(/[;,/]|\bor\b/), ...also].map(plain).filter(Boolean))];
};
/** Without the small words in front: "to be", "the house", "la casa". */
const noLead = (s: string): string => s.replace(/^(to|the|a|an|el|la|los|las|un|una|le|les|une|der|die|das|ein|eine|il|lo|o|os|as|um|uma) /, '');
const edits = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
};

export type Typed = 'right' | 'accent' | 'close' | 'wrong';
/** How a typed answer stands to a side of a card. Marks and a slip of one letter are told apart from a wrong word. */
export const typedAnswer = (given: string, side: string, also: readonly string[] = []): Typed => {
  const g = plain(given);
  if (!g) return 'wrong';
  const all = accepted(side, also);
  if (all.some((a) => a === g || noLead(a) === noLead(g))) return 'right';
  if (all.some((a) => strip(noLead(a)) === strip(noLead(g)))) return 'accent';
  return all.some((a) => a.length > 4 && edits(noLead(a), noLead(g)) === 1) ? 'close' : 'wrong';
};

const cell = (s: string): string => `"${s.replace(/"/g, '""')}"`;
/** For Anki and other card apps: front, back, note. */
export const deckFile = (cards: readonly Flashcard[]): string => cards.map((c) => [c.front, c.back, ...(c.note ? [c.note] : [])].map(cell).join(',')).join('\n') + '\n';
