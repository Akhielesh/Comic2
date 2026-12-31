import type { ComicDoc, Page, QcReport } from './doc.js';
import { hashString } from './hash.js';
import { localizeDoc } from './i18n.js';
import { sameLanguage } from './languages.js';
import { languageName } from '../appLanguage.js';
import { safetyStatusOf, PLATFORM_CEILING } from './safety.js';

// Older checks can contain raw provider text. A review note is plain prose, never a URL, key, storage path or markup.
const LINKS_OR_MARKUP = /\b(?:https?|ftp|file|blob|data|javascript|s3|gs):|www\.|<[^>]*>/iu;
const INTERNAL_PATH = /[\\]|(?:^|[\s(\["'])\.{0,2}\/|\b(?:[\w.-]+\/){2,}|\b(?:pub|q|u|comic-assets|comic-private)\/|\b(?:prev|sheet|photo|anchor|character):[\w-]+|[\w.-]+\.(?:webp|png|jpeg|jpg|gif|avif|svg|json|log)\b/iu;
const ID_OR_KEY = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\bbearer\s+[\w.\/-]{12,}|\b(?:token|signature|api[_ -]?key|password)\s*[:=]|\bsk-[\w-]{12,}|\beyJ[\w-]{9,}\./iu;
const CONTROL = /[\u0000-\u0008\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u;
const SCORE_CLAIM = /\b(?:confidence|score|accuracy|probability)\s*[:=]?\s*(?:\d|\.\d)|\d+(?:\.\d+)?%\s+(?:confidence|confident|accurate)/iu;
const OMIT = [LINKS_OR_MARKUP, INTERNAL_PATH, ID_OR_KEY, CONTROL, SCORE_CLAIM];

function readable(value: unknown, references: ReadonlyMap<string, number>): string | undefined {
  if (typeof value !== 'string' || value.length > 1200) return undefined;
  const text = value.replace(/\bprev:([\w-]+)/g, (key, id: string) => {
    const page = references.get(id);
    return page === undefined ? key : `reference page ${page}`;
  }).replace(/\s+/g, ' ').trim();
  if (!text || OMIT.some(pattern => pattern.test(text))) return undefined;
  return text;
}

export interface DrawingCheck { path: string; checkedAt: number }
export interface ReviewNote { id: string; text: string; dismissed: boolean; issueIndex?: number; readOnly?: boolean }

export function currentDrawingCheck(page: Page): DrawingCheck | undefined {
  const { asset, qc, status, withheld } = page.render;
  if (!asset?.path || !qc || !Number.isFinite(qc.checkedAt) || withheld || (status !== 'ready' && status !== 'stale')) return;
  const safety = safetyStatusOf(asset.safety, PLATFORM_CEILING);
  if (safety !== 'unchecked' && safety !== 'pass') return;
  return { path: asset.path, checkedAt: qc.checkedAt };
}

/** What a check that read nothing stores in place of a finding (server vision.ts). It says nothing about the page. */
export const UNREAD_CHECK = 'Automatic page check returned no usable result';
/** The lines a one-panel redraw stores until its check has read it (panelFix.ts panelCheckMissedLine, panelCheckPendingLine). */
const PANEL_UNREAD = /^\s*Panel \d{1,3} was redrawn(?:; its check could not run| and hasn't been checked yet)\./i;
/** A line that says the drawing was not read. The other notes on the page still count. */
export const isUnreadLine = (text: unknown): boolean =>
  typeof text === 'string' && (text.trimStart().toLowerCase().startsWith(UNREAD_CHECK.toLowerCase()) || PANEL_UNREAD.test(text));
/** The page's check ran and could not read the drawing: no check of it at all, never a fault. */
export const checkReadNothing = (qc: Pick<QcReport, 'issues'> | undefined): boolean => !!qc && Array.isArray(qc.issues) && qc.issues.some(isUnreadLine);

export const sameDrawingCheck = (a?: DrawingCheck, b?: DrawingCheck): boolean =>
  !!a && !!b && a.path === b.path && a.checkedAt === b.checkedAt;

export const legacyIssueId = (issue: string, index: number) => `issue_${index}_${hashString(issue)}`;

export function legacyIssueDismissed(qc: QcReport, path: string | undefined, index: number): boolean {
  const review = qc.legacyReview;
  return !!path && !!review && review.path === path && review.checkedAt === qc.checkedAt &&
    typeof qc.issues?.[index] === 'string' && Array.isArray(review.notes) && review.notes.some(n => n?.index === index && n.text === qc.issues[index]);
}

const protectedNote = /\b(?:quarantin\w*|safety (?:check|verdict|policy)|content (?:moderation|policy|rating)|blocked by (?:the |our |its |an? )?(?:safety|content|moderation|platform|provider|policy|filter)\w*|restricted content)\b/i;

/** The UI and the patch validator use the same bounded, readable original notes. */
export function savedReviewNotes(doc: ComicDoc, page: Page): ReviewNote[] {
  const qc = page.render.qc;
  if (!qc || page.render.withheld || (page.render.asset && !currentDrawingCheck(page))) return [];
  const refs = new Map(doc.pages.filter(p => page.render.anchorKeys?.includes('prev:' + p.id)).map(p => [p.id, p.n]));
  const notes: ReviewNote[] = [];
  const structuredText = new Set<string>();
  for (const finding of Array.isArray(qc.findings) ? qc.findings.slice(0, 32) : []) {
    const note = readable(finding?.note, refs);
    if (!note) continue;
    const panel = Number.isInteger(finding.panel) && finding.panel > 0 && finding.panel <= 99 ? `Panel ${finding.panel} · ` : '';
    structuredText.add(note);
    structuredText.add(`Panel ${finding.panel}: ${note}`);
    notes.push({ id: finding.id, text: panel + note, dismissed: !!finding.dismissed, readOnly: protectedNote.test(note) });
  }
  for (const [index, issue] of (Array.isArray(qc.issues) ? qc.issues.slice(0, 32) : []).entries()) {
    const text = readable(issue, refs);
    if (!text || structuredText.has(text)) continue;
    notes.push({ id: legacyIssueId(issue, index), text, readOnly: protectedNote.test(text), issueIndex: index, dismissed: legacyIssueDismissed(qc, page.render.asset?.path, index) });
  }
  return notes;
}

// ── Table read (fn-readaloud) ─────────────────────────────────────────────────────────────────────────────────────────
// The owner listens to the comic read aloud in the studio and flags the lines that do not sound right. A flag is a free
// note kept on their device (services/tableReadFlags.ts); the flags become one focused message for the Director that the
// studio puts in the message box. Nothing here sends anything.

/** A line the owner flagged during a Table read. */
export interface TableReadFlag {
  lineId: string;
  pageId: string;
  /** When it was flagged (ms). */
  at: number;
  /** The edition it was heard in, when not the comic's own language (the message quotes that edition's words). */
  lang?: string;
  /**
   * The cast Table read (TR-1): the take it was heard in or asked to be done again (its recording's `at`, the server's
   * clock). Once that line is recorded again the flag has done its job and leaves (services/tableReadFlags.ts).
   */
  take?: number;
}

/** At most this many lines go into one message (the rest stay flagged for the next one). */
export const TABLE_READ_MESSAGE_LINES = 20;
const QUOTE_CHARS = 160;

interface FlagPlace {
  flag: TableReadFlag;
  page: Page;
  panel: number;
  order: number;
  text: string;
  kind: string;
  speakerId?: string;
}

/** The flags whose line is still in the comic, in reading order (page, panel, line), one per line. */
export function liveTableReadFlags(doc: Pick<ComicDoc, 'pages'>, flags: readonly TableReadFlag[]): TableReadFlag[] {
  return placesOf(doc, flags).map((p) => p.flag);
}

function placesOf(doc: Pick<ComicDoc, 'pages'>, flags: readonly TableReadFlag[]): FlagPlace[] {
  const byLine = new Map<string, TableReadFlag>();
  for (const f of flags) if (f && typeof f.lineId === 'string' && !byLine.has(f.lineId)) byLine.set(f.lineId, f);
  const out: FlagPlace[] = [];
  let order = 0;
  for (const page of doc.pages) {
    page.panels.forEach((panel, panelIndex) => {
      for (const line of panel.lines) {
        order += 1;
        const flag = byLine.get(line.id);
        if (!flag) continue;
        out.push({ flag: { ...flag, pageId: page.id }, page, panel: panelIndex + 1, order, text: line.text, kind: line.kind, speakerId: line.speakerId });
      }
    });
  }
  return out;
}

const quote = (text: string): string => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > QUOTE_CHARS ? `${t.slice(0, QUOTE_CHARS - 1).trimEnd()}…` : t;
};

/** The message for the Director and the flags it carries (only those are done with once it is in the message box). */
export interface TableReadMessage {
  text: string;
  sent: TableReadFlag[];
}

/**
 * One focused message for the Director from a Table read's flags: each flagged line with its page, panel and speaker,
 * quoted in the words the owner heard (a translated edition's, named, when they listened to one). Empty when no flag's
 * line is left. At most TABLE_READ_MESSAGE_LINES lines, in reading order; `sent` names them, and the rest stay flagged.
 * The studio puts it in the message box; the owner sends it (or not).
 */
export function tableReadMessage(doc: ComicDoc, flags: readonly TableReadFlag[]): TableReadMessage {
  const places = placesOf(doc, flags).slice(0, TABLE_READ_MESSAGE_LINES);
  if (!places.length) return { text: '', sent: [] };
  const source = doc.format.language || 'en';
  // The edition each flag was heard in (null: the comic's own words, or an edition that is gone since).
  const editions = new Map<string, ComicDoc | null>();
  const editionOf = (lang: string | undefined): string | null => {
    if (!lang || sameLanguage(lang, source)) return null;
    if (!editions.has(lang)) {
      const localized = localizeDoc(doc, lang);
      editions.set(lang, localized === doc ? null : localized);
    }
    return editions.get(lang) ? lang : null;
  };
  const heard = (p: FlagPlace, lang: string | null): string => {
    if (!lang) return p.text;
    const page = editions.get(lang)?.pages.find((pg) => pg.id === p.page.id);
    const line = page?.panels[p.panel - 1]?.lines.find((l) => l.id === p.flag.lineId);
    return line?.text ?? p.text;
  };
  const nameOf = (lang: string) => languageName(lang);
  const who = (p: FlagPlace): string => {
    if (p.kind === 'caption') return 'caption';
    if (p.kind === 'sfx') return 'sound effect';
    const name = p.speakerId ? doc.cast.find((c) => c.id === p.speakerId)?.name?.trim() : '';
    return name || 'a line';
  };
  const langs = places.map((p) => editionOf(p.flag.lang));
  const distinct = new Set(langs);
  // One edition for every line: said once, up front. A mix: each line names its edition (or "original").
  const only = distinct.size === 1 ? langs[0] : null;
  const mixed = distinct.size > 1;
  const lines = places.map((p, i) => {
    const lang = langs[i];
    const where = mixed ? ` (${lang ? `${nameOf(lang)} edition` : 'original'})` : '';
    return `- Page ${p.page.n}, panel ${p.panel}, ${who(p)}${where}: “${quote(heard(p, lang))}”`;
  });
  const one = places.length === 1;
  const header = `Table read notes: ${one ? 'this line did' : 'these lines did'} not sound right read aloud${only ? ` in the ${nameOf(only)} edition` : ''}. Please look at ${one ? 'it' : 'them'} and suggest better wording:`;
  return { text: [header, ...lines].join('\n'), sent: places.map((p) => p.flag) };
}
