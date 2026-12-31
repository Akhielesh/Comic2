import type { QuizArtifact, QuizQuestion } from '../../../../apiTypes';
import type { QuizTry } from '../../../../services/studyProgress';

// How a quiz is marked and what its result says. No screen in here.

export const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "1,200.5 km" is 1200.5, "3,5" is 3.5. NaN when there is no number in it. */
export const readNumber = (raw: string): number => {
  const m = /[-+−]?\d[\d\s.,]*(?:e[-+]?\d+)?/i.exec(raw);
  if (!m) return NaN;
  let t = m[0].replace(/\s/g, '').replace('−', '-').replace(/[.,]+$/, '');
  const [dot, comma] = [t.lastIndexOf('.'), t.lastIndexOf(',')];
  if (dot >= 0 && comma >= 0) t = dot > comma ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  else if (comma >= 0) t = /^[-+]?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, '');
  return Number(t);
};

/** A typed answer: the same words, or an answer that holds the expected term as whole words ("the chloroplast"). */
export const wordsMatch = (given: string, accepted: readonly string[]): boolean => {
  const a = norm(given);
  if (!a) return false;
  return accepted.some((c) => {
    const cc = norm(c);
    if (!cc) return false;
    if (cc === a) return true;
    // Very short terms count only when they are the whole answer: "co2" is not "o2".
    return cc.length >= 3 && new RegExp(`(^|\\s)${escapeRe(cc)}($|\\s)`).test(a);
  });
};

export const isCorrect = (q: QuizQuestion, answer: string[] | string): boolean => {
  const correct = q.correct || [];
  const list = Array.isArray(answer) ? answer : [answer];
  const first = list[0] ?? '';
  switch (q.type) {
    case 'short':
      return wordsMatch(first, correct);
    case 'number': {
      const [given, want] = [readNumber(first), readNumber(correct[0] ?? '')];
      // A rounding error is not a wrong answer.
      return Number.isFinite(given) && Number.isFinite(want) && Math.abs(given - want) <= Math.max(q.tolerance ?? 0, Math.abs(want) * 1e-9);
    }
    case 'order':
      return list.length === correct.length && correct.every((c, i) => list[i] === c);
    case 'multi':
    case 'match': {
      const picked = new Set(list);
      return picked.size === correct.length && correct.every((c) => picked.has(c));
    }
    default:
      return Boolean(first) && correct.includes(first);
  }
};

export const isTyped = (q: QuizQuestion): boolean => q.type === 'short' || q.type === 'number';
/** One press answers it: nothing to put together first. */
export const isOnePress = (q: QuizQuestion): boolean => q.type === 'single' || q.type === 'true_false';

/** There is enough of an answer to mark. */
export const isAnswered = (q: QuizQuestion, answer: string[]): boolean => {
  if (q.type === 'match') return answer.length >= (q.choices?.length ?? 1);
  if (q.type === 'order') return true;
  return Boolean(answer[0]?.trim());
};

const seedOf = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
/** The same mixed order every time for the same question, and never the right one. */
export const mixed = <T extends { id: string }>(items: readonly T[], seed: string, right?: readonly string[]): T[] => {
  const out = items.map((item) => ({ item, at: seedOf(seed + item.id) })).sort((a, b) => a.at - b.at).map((x) => x.item);
  if (right && out.length > 1 && out.every((x, i) => x.id === right[i])) out.push(out.shift()!);
  return out;
};

const textOf = (items: QuizQuestion['choices'], id: string): string => items?.find((c) => c.id === id)?.text ?? id;
const andList = (items: readonly string[]): string =>
  items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** An answer in words: "Water and sunlight", "384,400 km". */
export const answerWords = (q: QuizQuestion, answer: readonly string[]): string => {
  if (!answer.length || !answer[0]?.trim()) return 'No answer';
  if (q.type === 'number') return `${answer[0].trim()}${q.unit && !answer[0].includes(q.unit) ? ` ${q.unit}` : ''}`;
  if (q.type === 'short') return answer[0].trim();
  if (q.type === 'order') return answer.map((id) => textOf(q.choices, id)).join(', then ');
  if (q.type === 'match') return answer.map((pair) => pairOf(pair)).map(([a, b]) => `${textOf(q.choices, a)}: ${textOf(q.matches, b)}`).join('; ');
  return andList(answer.map((id) => textOf(q.choices, id)));
};
export const rightWords = (q: QuizQuestion): string => answerWords(q, isTyped(q) ? q.correct.slice(0, 1) : q.type === 'multi' ? (q.choices ?? []).filter((c) => q.correct.includes(c.id)).map((c) => c.id) : q.correct);

export const pairOf = (pair: string): [string, string] => {
  const at = pair.indexOf(':');
  return at < 0 ? [pair, ''] : [pair.slice(0, at), pair.slice(at + 1)];
};

export interface Marked {
  q: QuizQuestion;
  /** Its place in the whole quiz, from 0. */
  at: number;
  answer: string[];
  ok: boolean;
}

export interface TopicResult {
  topic: string;
  right: number;
  of: number;
}
/** How each topic went, the weakest first. Empty when the questions have fewer than two topics between them. */
export const byTopic = (marked: readonly Marked[]): TopicResult[] => {
  const all = new Map<string, TopicResult>();
  for (const m of marked) {
    const topic = m.q.topic?.trim();
    if (!topic) continue;
    const t = all.get(norm(topic)) ?? { topic, right: 0, of: 0 };
    all.set(norm(topic), { ...t, right: t.right + (m.ok ? 1 : 0), of: t.of + 1 });
  }
  return all.size < 2 ? [] : [...all.values()].sort((a, b) => a.right / a.of - b.right / b.of || b.of - a.of);
};

/** The topics of some questions, each once, in the words it had first. */
export const topicsOf = (marked: readonly Marked[]): string[] => {
  const out = new Map<string, string>();
  for (const { q } of marked) if (q.topic?.trim() && !out.has(norm(q.topic))) out.set(norm(q.topic), q.topic.trim());
  return [...out.values()];
};

/** What to go over again, in as few words as say it: the topics that were missed, or the numbers of the questions. */
export const lookAgain = (marked: readonly Marked[]): string => {
  const missed = marked.filter((m) => !m.ok);
  if (!missed.length) return '';
  const topics = topicsOf(missed);
  if (topics.length && missed.every((m) => m.q.topic?.trim())) return andList(topics.length > 3 ? [...topics.slice(0, 2), `${topics.length - 2} more`] : topics);
  const numbers = missed.map((m) => String(m.at + 1));
  return `question${numbers.length > 1 ? 's' : ''} ${andList(numbers.length > 4 ? [...numbers.slice(0, 3), `${numbers.length - 3} more`] : numbers)}`;
};

/** "5 of 6 right. Look again at light reactions." */
export const resultSentence = (marked: readonly Marked[], practice = false): string => {
  const right = marked.filter((m) => m.ok).length;
  if (!marked.length) return '';
  const score = right === marked.length ? (marked.length === 1 ? 'Right.' : marked.length === 2 ? 'Both right.' : `All ${marked.length} right.`) : right === 0 ? (marked.length === 1 ? 'Not yet.' : `None of the ${marked.length} right yet.`) : `${right} of ${marked.length} right.`;
  if (right === marked.length) return practice ? `${score} That is everything you had missed.` : score;
  return `${score} Look again at ${lookAgain(marked)}.`;
};

/** "3 of 6, then 5 of 6". The latest tries, the oldest of them first. */
export const triesWords = (tries: readonly QuizTry[]): string => tries.map((t) => `${t.right} of ${t.of}`).join(', then ');

/** The quiz as a page to print: the questions, then the answers. */
export const quizFile = (data: QuizArtifact, questions: readonly QuizQuestion[]): string => {
  const letter = (i: number) => String.fromCharCode(97 + (i % 26));
  const lines = [`# ${data.title || 'Quiz'}`, ...(data.topic ? ['', data.topic] : []), ''];
  questions.forEach((q, i) => {
    lines.push(`${i + 1}. ${q.prompt}`);
    if (q.type === 'match') {
      mixed(q.matches ?? [], q.id).forEach((m, j) => lines.push(`   ${letter(j)}) ${m.text}`));
      (q.choices ?? []).forEach((c) => lines.push(`   - ${c.text}: ____`));
    } else (q.type === 'order' ? mixed(q.choices ?? [], q.id, q.correct) : q.choices ?? []).forEach((c, j) => lines.push(`   ${letter(j)}) ${c.text}`));
    if (isTyped(q)) lines.push('   ____');
    lines.push('');
  });
  lines.push('## Answers', '');
  questions.forEach((q, i) => lines.push(`${i + 1}. ${rightWords(q)}${q.explanation ? `. ${q.explanation}` : ''}${q.source?.url ? ` (${q.source.title}: ${q.source.url})` : ''}`));
  return `${lines.join('\n')}\n`;
};
