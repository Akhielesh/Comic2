// Deadlines, cards and time spent. Cards follow SM-2: what you know comes back later, what you miss comes back now.
import { addDays, daysBetween, findDate, findTime, weekOf, without } from './dates.js';
import type { Course, Deadline, Deck, StudyCard, StudyData, StudySession } from './types.js';

export type Grade = 'again' | 'hard' | 'good' | 'easy';
export const GRADES: readonly Grade[] = ['again', 'hard', 'good', 'easy'];
const MIN_EASE = 1.3;

/** "mitosis = cell division". */
export const splitCard = (text: string): [string, string] | null => {
  const m = /^(.+?)\s*(?:=|\t|::|\s-\s)\s*(.+)$/s.exec(text.trim());
  return m ? [m[1].trim(), m[2].trim()] : null;
};
export const newCard = (id: string, front: string, back: string, today: string): StudyCard => ({ id, front, back, ease: 2.5, intervalDays: 0, due: today, reps: 0 });

/** The card after one answer. "Again" keeps it in today's pile and starts its spacing over. */
export const gradeCard = (c: StudyCard, grade: Grade, today: string): StudyCard => {
  const quality = { again: 1, hard: 3, good: 4, easy: 5 }[grade];
  const ease = Math.max(MIN_EASE, Math.round((c.ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))) * 100) / 100);
  if (grade === 'again') return { ...c, ease, reps: 0, intervalDays: 0, due: today, lapses: (c.lapses ?? 0) + 1 };
  const reps = c.reps + 1;
  const base = reps === 1 ? 1 : reps === 2 ? (grade === 'hard' ? 3 : 6) : c.intervalDays * (grade === 'hard' ? 1.2 : ease);
  const interval = Math.min(365, Math.max(reps === 1 ? 1 : c.intervalDays + 1, Math.round(grade === 'easy' ? (reps === 1 ? 4 : base * 1.3) : base)));
  return { ...c, ease, reps, intervalDays: interval, due: addDays(today, interval) };
};
/** What the answer buttons promise: "Again: today", "Good: 6 days". */
export const nextInterval = (c: StudyCard, grade: Grade, today: string): string => {
  const n = gradeCard(c, grade, today).intervalDays;
  return n === 0 ? 'soon' : n === 1 ? '1 day' : n < 30 ? `${n} days` : n < 365 ? `${Math.round(n / 30)} mo` : '1 year';
};

export interface DueCard { deckId: string; card: StudyCard }
/** Cards due today: missed and reviewed ones first, then new ones, at most `fresh` new ones a day. */
export const dueCards = (decks: readonly Deck[], today: string, fresh = 20): DueCard[] => {
  const all = decks.flatMap((d) => d.cards.map((card) => ({ deckId: d.id, card })));
  const due = all.filter((x) => x.card.due <= today && (x.card.reps > 0 || (x.card.lapses ?? 0) > 0)).sort((a, b) => a.card.due.localeCompare(b.card.due));
  const unseen = all.filter((x) => x.card.reps === 0 && !x.card.lapses && x.card.due <= today);
  return [...due, ...unseen.slice(0, fresh)];
};
export const knownCount = (d: Deck): number => d.cards.filter((c) => c.intervalDays >= 21).length;

export const openDeadlines = (s: StudyData): Deadline[] => s.deadlines.filter((d) => !d.done).sort((a, b) => a.due.localeCompare(b.due) || (a.time ?? '99').localeCompare(b.time ?? '99'));
export const courseName = (s: StudyData, id?: string): string | undefined => s.courses.find((c) => c.id === id)?.name;

/** Which course a line belongs to, only when it names one. */
export const matchCourse = (text: string, courses: readonly Course[]): Course | undefined => {
  const t = ` ${text.toLowerCase()} `;
  return [...courses].sort((a, b) => b.name.length - a.name.length).find((c) => {
    const name = c.name.toLowerCase().trim();
    return name.length > 1 && (t.includes(` ${name} `) || t.includes(` ${name}:`) || (name.split(' ')[0].length > 3 && t.includes(` ${name.split(' ')[0]} `)));
  });
};

export interface QuickDeadline { title: string; due: string; time?: string; weight?: number; courseId?: string }
/** "Bio essay due Fri 5pm 40%". Null without a date, so nothing gets a made-up one. */
export const parseQuickDeadline = (text: string, o: { today: string; courses: readonly Course[] }): QuickDeadline | null => {
  const raw = text.trim();
  const date = findDate(raw, { today: o.today, lean: 'future' });
  if (!raw || !date) return null;
  const time = findTime(raw);
  const w = /\(?\b(\d{1,3}(?:\.\d+)?)\s?%\)?/.exec(raw);
  const title = without(raw, [date, time, w && { start: w.index, end: w.index + w[0].length }]).replace(/\s+(?:is\s+)?due$/i, '').replace(/\bdue\s*(?=$|,)/i, '').trim();
  if (!title) return null;
  const weight = w ? Number(w[1]) : undefined;
  const course = matchCourse(raw, o.courses);
  return { title: title[0].toUpperCase() + title.slice(1, 140), due: date.day, ...(time ? { time: time.time } : {}), ...(weight && weight <= 100 ? { weight } : {}), ...(course ? { courseId: course.id } : {}) };
};

/** "45 bio", "1h30 maths reading", "20 min cards". */
export const parseSession = (text: string, courses: readonly Course[]): { minutes: number; label?: string; courseId?: string } | null => {
  const raw = text.trim();
  const m = /(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)(?:\s*(\d{1,2})\s*(?:m|mins?|minutes?)?)?\b|(\d{1,3})\s*(?:m|mins?|minutes?)?\b/i.exec(raw);
  if (!m) return null;
  const minutes = m[1] ? Math.round(Number(m[1]) * 60) + Number(m[2] ?? 0) : Number(m[3]);
  if (!minutes || minutes > 960) return null;
  const label = without(raw, [{ start: m.index, end: m.index + m[0].length }]).replace(/^(?:of|on|for)\s+/i, '');
  const course = matchCourse(label, courses);
  return { minutes, ...(label ? { label: label[0].toUpperCase() + label.slice(1, 80) } : {}), ...(course ? { courseId: course.id } : {}) };
};

export interface StudyWeek { days: { day: string; minutes: number }[]; total: number; streak: number }
export const studyWeek = (sessions: readonly StudySession[], today: string): StudyWeek => {
  const by = new Map<string, number>();
  for (const s of sessions) by.set(s.date, (by.get(s.date) ?? 0) + s.minutes);
  const days = weekOf(today).map((day) => ({ day, minutes: by.get(day) ?? 0 }));
  // A streak is not broken by a day that is not over yet.
  let streak = 0;
  for (let day = by.has(today) ? today : addDays(today, -1); by.has(day); day = addDays(day, -1)) streak++;
  return { days, total: days.reduce((s, d) => s + d.minutes, 0), streak };
};
export const minutesWords = (m: number): string => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

export type NextUp =
  | { kind: 'deadline'; deadline: Deadline; days: number }
  | { kind: 'cards'; count: number }
  | { kind: 'exam'; course: Course; days: number };
/** What to do now, in order: something due within two days, the cards due today, then the next deadline or exam. */
export const nextUp = (s: StudyData, today: string): NextUp[] => {
  const deadlines = openDeadlines(s).map((d): NextUp => ({ kind: 'deadline', deadline: d, days: daysBetween(today, d.due) }));
  const exams = s.courses.filter((c) => c.exam && c.exam >= today).map((c): NextUp => ({ kind: 'exam', course: c, days: daysBetween(today, c.exam!) }));
  const cards = dueCards(s.decks, today).length;
  const dated = [...deadlines, ...exams].sort((a, b) => (a as { days: number }).days - (b as { days: number }).days);
  const urgent = dated.filter((x) => 'days' in x && x.days <= 2);
  const later = dated.filter((x) => 'days' in x && x.days > 2);
  return [...urgent, ...(cards ? [{ kind: 'cards', count: cards } as NextUp] : []), ...later];
};
