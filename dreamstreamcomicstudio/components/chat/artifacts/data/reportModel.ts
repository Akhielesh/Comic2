// What a piece of research says about itself: the answer in a sentence, how long it takes to read, which source stands
// under which part. Pure.
import type { ResearchReportArtifact } from '../../../../apiTypes';
import { numberMarks } from '../../../../shared/citations';
import { listWords, midSentence } from './figures';
import { opening } from './generativeModel';

/** The words without their Markdown and their source marks. */
export const plainWords = (markdown: string): string => {
  let out = '';
  let at = 0;
  for (const mark of numberMarks(markdown)) {
    out += markdown.slice(at, mark.at).replace(/[ \t]+$/, '');
    at = mark.end;
  }
  return (out + markdown.slice(at))
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=[\s.,;:!?)]|$)/g, '$1$2')
    .replace(/[ \t]+/g, ' ')
    .trim();
};

/** Minutes at 220 words a minute; scripts without spaces are counted by their characters. */
export const minutesToRead = (text: string): number => {
  const plain = plainWords(text);
  const dense = (plain.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu) ?? []).length;
  const words = plain.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round((words - Math.min(words, dense)) / 220 + dense / 450));
};

export interface ReportSource {
  n: number;
  title: string;
  url: string;
  /** Null: this card is older than the note on whether a page was opened. */
  read: boolean | null;
  date?: string;
  snippet?: string;
  /** The parts that cite it, by index. */
  citedIn: number[];
}
export interface Report {
  topic: string;
  say: string;
  answer: string;
  sections: { heading: string; text: string; cites: number[]; minutes: number }[];
  questions: { question: string; sources: number[] | null; unasked: boolean }[];
  sources: ReportSource[];
  found: number;
  read: number;
  /** 0 when the text is not part of the card. */
  minutes: number;
}

const upper = (s: string): string => s.charAt(0).toLocaleUpperCase() + s.slice(1);

export const readReport = (data: ResearchReportArtifact): Report => {
  const sections = (data.sections ?? []).filter((s) => s?.text && s.heading).map((s) => ({ heading: s.heading, text: s.text, cites: (s.cites ?? []).filter((n) => data.sources?.[n - 1]), minutes: minutesToRead(s.text) }));
  const sources = (data.sources ?? []).map((s, i) => ({ n: i + 1, title: s.title, url: s.url, read: typeof s.read === 'boolean' ? s.read : null, date: s.date, snippet: s.snippet, citedIn: sections.flatMap((p, at) => (p.cites.includes(i + 1) ? [at] : [])) }));
  const questions = data.findings?.length ? data.findings.map((f) => ({ question: f.question, sources: f.sources ?? [], unasked: f.unasked === true })) : (data.questions ?? []).map((question) => ({ question, sources: null, unasked: false }));
  const answer = data.answer?.trim() ?? '';
  const found = data.sourceCount || sources.length;
  const topic = upper(data.topic?.trim() || 'Research');
  const say = answer
    ? opening(plainWords(answer))
    : found
      ? `${found === 1 ? 'One page' : `${found} pages`} found on this${data.readCount ? `, ${data.readCount >= found ? 'all' : data.readCount} read in full` : ''}. The answer itself is in the words of the chat.`
      : 'No pages were found on this, so there is no answer to give.';
  return { topic, say, answer, sections, questions, sources, found, read: data.readCount ?? 0, minutes: answer || sections.length ? minutesToRead([answer, ...sections.map((s) => s.text)].join('\n')) : 0 };
};

/** "Covers price, weather and what is still open." Without parts, what was asked. */
export const coversWords = (r: Report): string => {
  if (!r.sections.length) {
    const asked = r.questions.slice(0, 2).map((q) => q.question);
    return asked.length ? `${asked.join(' ')}${r.questions.length > 2 ? ` And ${r.questions.length - 2} more.` : ''}` : '';
  }
  const names = r.sections.map((s) => s.heading.replace(/[?.!:]+$/, ''));
  if (names.length < 2) return '';
  const most = names.slice(0, 4);
  if (most.join('').length > 110) most.length = 2;
  const more = names.length - most.length;
  return `Covers ${more ? `${most.map(midSentence).join(', ')} and ${more} more` : listWords(most.map(midSentence))}.`;
};

/** The whole report as Markdown, with its sources numbered, to paste elsewhere. */
export const reportText = (r: Report): string =>
  [`# ${r.topic}`, r.answer, ...r.sections.map((s) => `## ${s.heading}\n\n${s.text}`), r.sources.length ? `## Sources\n\n${r.sources.map((s) => `${s.n}. [${s.title.replace(/[[\]]/g, '')}](${s.url})`).join('\n')}` : ''].filter(Boolean).join('\n\n');
