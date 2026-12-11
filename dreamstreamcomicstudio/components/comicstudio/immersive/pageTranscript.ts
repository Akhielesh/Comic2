// Screen-reader transcript of a page (reader.md §8). Pure.
//
// The reader renders a localized doc, so the transcript is in the reading language with no extra
// branch. Panels follow the VISUAL reading order (the same order Guided View uses). For lettered-in-art
// comics this is the only accessible text, so it is always present; for overlay comics the lettering
// layer is aria-hidden in the reader to avoid reading every balloon twice.
//
// Languages (fx-readerchrome): the transcript is a list of RUNS, each with the language it is written in, so a
// screen reader reads every part in the right voice. The reader puts the reading language on the transcript and a
// `lang` (and `dir`) on each run in another one: the transcript's own words ("Panel 2.", "says:") are English, a line
// the edition has not translated keeps its source language (localizeDoc marks it), the page summary, panel action and
// chapter title — never localized — are in the source language, and the cover's own description is English (DreamStream
// writes it: readerModel COVER_ALT_LANG). `pageTranscript` joins the runs.

import { castPlateMembers } from '../../../shared/comic/finish';
import { plateLayout } from '../timeline/plates';
import { findCharacter, type ComicDoc, type Line, type Page } from '../../../shared/comic/doc';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { COVER_ALT_LANG, fieldLanguage, type ReaderItem } from '../reader/readerModel';
import { readingOrder } from './guidedModel';

/** One stretch of transcript text and its language (none: the reading language, the transcript's own). */
export interface TranscriptRun {
  text: string;
  lang?: string;
}

/** The transcript's own framing words ("Panel 2.", "Caption:", "says:") are written in English. */
export const TRANSCRIPT_WORDS_LANG = 'en';

const run = (text: string, lang?: string): TranscriptRun => (lang ? { text, lang } : { text });
/** Groups joined by one space (empty groups dropped), the way the plain transcript always read. */
const spaced = (groups: TranscriptRun[][]): TranscriptRun[] =>
  groups.filter((g) => g.length).flatMap((g, i) => (i ? [{ text: ' ' }, ...g] : g));
/** The plain text of a run list. */
export const runsText = (runs: readonly TranscriptRun[]): string => runs.map((r) => r.text).join('');

const clean = (t: string | undefined) => (t || '').replace(/\s+/g, ' ').trim();
/** A sentence ends once: its own stop is kept in any script (। ۔ 。 ！ ？ ؟ and closing quotes), never doubled with "." */
const sentence = (t: string) => (/[.!?…"”)\u0964\u06D4\u3002\uFF01\uFF1F\u061F\u300D\u300F]$/u.test(t) ? t : `${t}.`);

const SAYS: Record<Exclude<Line['kind'], 'caption' | 'sfx'>, string> = {
  speech: 'says',
  thought: 'thinks',
  whisper: 'whispers',
  shout: 'shouts'
};

/** One line as runs: who (a cast name is the comic's own), the framing words, and the line in its own language. */
export const lineRuns = (doc: ComicDoc, line: Line): TranscriptRun[] | null => {
  const text = clean(line.text);
  if (!text) return null;
  const words = TRANSCRIPT_WORDS_LANG;
  const name = findCharacter(doc, line.speakerId)?.name;
  const who = name ? run(name) : run('Someone', words);
  if (line.kind === 'caption') return [run('Caption: ', words), run(sentence(text), line.lang)];
  if (line.kind === 'sfx') return [run('Sound effect: ', words), run(sentence(text), line.lang)];
  const verb = SAYS[line.kind as keyof typeof SAYS] ?? SAYS.speech;
  return [who, run(` ${verb}: “`, words), run(text, line.lang), run('”', words)];
};

export const lineTranscript = (doc: ComicDoc, line: Line): string | null => {
  const runs = lineRuns(doc, line);
  return runs ? runsText(runs) : null;
};

/** Panel indexes of a page in visual reading order. */
export const panelOrder = (doc: ComicDoc, page: Page): number[] => {
  const boxes = panelBoxesFor(doc, page).slice(0, page.panels.length);
  const order = readingOrder(boxes, doc.format.readingDirection === 'rtl');
  // Panels without a box (malformed geometry) keep their written order at the end.
  const missing = page.panels.map((_, i) => i).filter((i) => !order.includes(i));
  return [...order, ...missing];
};

/** The languages of a localized doc's untranslated fields (the source doc it came from, when there is one). */
interface FieldLangs {
  /** Page summaries, panel actions, chapter titles, the cover's description: never localized. */
  source?: string;
  title?: string;
  tagline?: string;
}

const fieldLangs = (doc: ComicDoc, source?: ComicDoc): FieldLangs =>
  source && source !== doc
    ? {
        source: source.format.language,
        title: fieldLanguage(source, doc, (d) => clean(d.cover.title) || clean(d.brief.title)),
        tagline: fieldLanguage(source, doc, (d) => clean(d.cover.tagline) || clean(d.brief.logline))
      }
    : {};

const panelRunsWith = (doc: ComicDoc, page: Page, panelIndex: number, ordinal: number | undefined, langs: FieldLangs): TranscriptRun[] => {
  const panel = page.panels[panelIndex];
  if (!panel) return [];
  const groups: TranscriptRun[][] = [[run(`Panel ${ordinal ?? panel.n}.`, TRANSCRIPT_WORDS_LANG)]];
  const action = clean(panel.action);
  if (action) groups.push([run(sentence(action), langs.source)]);
  for (const line of panel.lines) {
    const runs = lineRuns(doc, line);
    if (runs) groups.push(runs);
  }
  return spaced(groups);
};

/** "Panel 2. Maya runs. Maya says: “Wait!”" as runs. */
export const panelRuns = (doc: ComicDoc, page: Page, panelIndex: number, ordinal?: number, source?: ComicDoc): TranscriptRun[] =>
  panelRunsWith(doc, page, panelIndex, ordinal, fieldLangs(doc, source));

/** "Panel 2. Maya runs. Maya says: “Wait!”" */
export const panelTranscript = (doc: ComicDoc, page: Page, panelIndex: number, ordinal?: number): string => runsText(panelRuns(doc, page, panelIndex, ordinal));

/**
 * Paragraphs of runs for one reader item: a heading, then one paragraph per panel. `doc` is the doc on screen (localized);
 * `source`, the doc it was localized from, names the language of the fields the edition did not translate.
 */
export const pageTranscriptRuns = (doc: ComicDoc, item: ReaderItem | undefined, source?: ComicDoc): TranscriptRun[][] => {
  if (!item) return [];
  const langs = fieldLangs(doc, source);
  const words = TRANSCRIPT_WORDS_LANG;
  if (item.kind === 'plate' && item.plate && item.plate !== 'cast') {
    // Previously… and the Extras (PUB-4): the plate's own description, as its alt text says it.
    return [[run(plateLayout(doc, item.plate, item.part ?? 0).alt, words)]];
  }
  if (item.kind === 'plate') {
    // Meet the cast (fn-premiere): the heading, then each name with its role word (English, as the page is lettered).
    const who = castPlateMembers(doc).map((m) => run(sentence(`${m.name}, ${m.role}`), words));
    return [spaced([[run('Meet the cast.', words)], ...who.map((r) => [r])])];
  }
  if (item.kind === 'cover' || !item.page) {
    const title = clean(doc.cover.title) || clean(doc.brief.title);
    const tagline = clean(doc.cover.tagline) || clean(doc.brief.logline);
    // The cover's own description is English whatever the book's language (readerModel COVER_ALT_LANG).
    const alt = clean(doc.cover.readerAlt);
    return [spaced([[run('Cover.', words)], title ? [run(sentence(title), langs.title)] : [], tagline ? [run(sentence(tagline), langs.tagline)] : [], alt ? [run(alt, COVER_ALT_LANG)] : []])];
  }
  const page = item.page;
  const chapter = clean(page.chapterTitle);
  const summary = clean(page.readerAlt) || clean(page.summary);
  const head = spaced([[run(`Page ${page.n}.`, words)], chapter ? [run(sentence(chapter), langs.source)] : [], summary ? [run(sentence(summary), langs.source)] : []]);
  const panels = panelOrder(doc, page).map((idx, i) => panelRunsWith(doc, page, idx, i + 1, langs)).filter((r) => r.length);
  return [head, ...panels];
};

/** Paragraphs for one reader item: a heading line, then one paragraph per panel. */
export const pageTranscript = (doc: ComicDoc, item: ReaderItem | undefined): string[] => pageTranscriptRuns(doc, item).map(runsText);
